/**
 * Finance family — Mathcad Prime's time-value-of-money set. PURE, SYNCHRONOUS,
 * DETERMINISTIC. Sign convention is the standard spreadsheet one: money you
 * pay out is negative, money you receive is positive; `rate` is per period.
 * Closed forms where they exist; `rate` and `irr` solve by bisection on the
 * NPV polynomial (deterministic, no seed sensitivity).
 */
import { fail, toNumber } from "./shared";

type Fn = (...args: unknown[]) => unknown;

export function makeFinanceFunctions(): Record<string, Fn> {
  const num = (v: unknown, fn: string, what = "argument"): number => toNumber(v, fn, what);

  const cashflows = (v: unknown, fn: string): number[] => {
    const arr = Array.isArray(v)
      ? v
      : v && typeof (v as { toArray?: unknown }).toArray === "function"
        ? (v as { toArray(): unknown[] }).toArray()
        : null;
    if (!arr || arr.length < 2) {
      fail("domain", `${fn} needs a vector of at least two cash flows.`, "Pass [c0, c1, …] with the initial outlay first.");
    }
    return arr.flat().map((c) => num(c, fn, "cash flow"));
  };

  /** (1+r)^n with the r→0 limit handled. */
  const fvFactor = (r: number, n: number): number => (1 + r) ** n;
  /** Annuity factor Σ (1+r)^k — n when r = 0. */
  const annuity = (r: number, n: number): number => (r === 0 ? n : (fvFactor(r, n) - 1) / r);

  /** Future value of a present amount and a per-period payment. */
  const fv = (rate: unknown, nper: unknown, pmt: unknown, pv: unknown = 0): number => {
    const r = num(rate, "fv", "rate");
    const n = num(nper, "fv", "number of periods");
    return -(num(pv, "fv", "present value") * fvFactor(r, n) + num(pmt, "fv", "payment") * annuity(r, n));
  };

  /** Present value of a future amount and a per-period payment. */
  const pv = (rate: unknown, nper: unknown, pmt: unknown, fvAmt: unknown = 0): number => {
    const r = num(rate, "pv", "rate");
    const n = num(nper, "pv", "number of periods");
    return -(num(fvAmt, "pv", "future value") + num(pmt, "pv", "payment") * annuity(r, n)) / fvFactor(r, n);
  };

  /** Per-period payment that amortizes pv to fv over nper periods. */
  const pmt = (rate: unknown, nper: unknown, pvAmt: unknown, fvAmt: unknown = 0): number => {
    const r = num(rate, "pmt", "rate");
    const n = num(nper, "pmt", "number of periods");
    const a = annuity(r, n);
    if (a === 0) fail("domain", "pmt: zero periods.", "Use a positive number of periods.");
    return -(num(fvAmt, "pmt", "future value") + num(pvAmt, "pmt", "present value") * fvFactor(r, n)) / a;
  };

  /** Number of periods to reach fv from pv at rate with payment pmt. */
  const nper = (rate: unknown, pmtAmt: unknown, pvAmt: unknown, fvAmt: unknown = 0): number => {
    const r = num(rate, "nper", "rate");
    const p = num(pmtAmt, "nper", "payment");
    const v0 = num(pvAmt, "nper", "present value");
    const vN = num(fvAmt, "nper", "future value");
    if (r === 0) {
      if (p === 0) fail("domain", "nper: no payment and no interest — the balance never changes.", "Give a non-zero payment or rate.");
      return -(vN + v0) / p;
    }
    const numer = p - vN * r;
    const denom = p + v0 * r;
    if (numer / denom <= 0) {
      fail("no-solution", "nper: these amounts never meet at this rate.", "Check the signs — outflows are negative.");
    }
    return Math.log(numer / denom) / Math.log(1 + r);
  };

  /** Bisection on f over an expanding positive-rate bracket. */
  const solveRate = (f: (r: number) => number, fn: string): number => {
    let lo = -0.9999;
    let hi = 1;
    let flo = f(lo);
    for (let i = 0; i < 60 && f(hi) * flo > 0; i += 1) hi *= 1.5;
    if (f(hi) * flo > 0) {
      fail("no-solution", `${fn}: no rate balances these amounts.`, "Check the signs — outflows are negative, inflows positive.");
    }
    for (let i = 0; i < 200; i += 1) {
      const mid = (lo + hi) / 2;
      const fm = f(mid);
      if (Math.abs(fm) < 1e-12 || hi - lo < 1e-14) return mid;
      if (fm * flo <= 0) hi = mid;
      else {
        lo = mid;
        flo = fm;
      }
    }
    return (lo + hi) / 2;
  };

  /** Per-period interest rate that amortizes pv to fv with payment pmt. */
  const rate = (nperV: unknown, pmtAmt: unknown, pvAmt: unknown, fvAmt: unknown = 0): number => {
    const n = num(nperV, "rate", "number of periods");
    const p = num(pmtAmt, "rate", "payment");
    const v0 = num(pvAmt, "rate", "present value");
    const vN = num(fvAmt, "rate", "future value");
    return solveRate((r) => v0 * fvFactor(r, n) + p * annuity(r, n) + vN, "rate");
  };

  /** Net present value of future cash flows (first flow one period out, Excel-style). */
  const npv = (rateV: unknown, flows: unknown): number => {
    const r = num(rateV, "npv", "rate");
    if (r <= -1) fail("domain", "npv: the rate must exceed −100%.", "Check the discount rate.");
    return cashflows(flows, "npv").reduce((s, c, i) => s + c / (1 + r) ** (i + 1), 0);
  };

  /** Internal rate of return of [c0, c1, …] (c0 at time zero). */
  const irr = (flows: unknown): number => {
    const cf = cashflows(flows, "irr");
    if (!cf.some((c) => c > 0) || !cf.some((c) => c < 0)) {
      fail("no-solution", "irr needs at least one inflow and one outflow.", "Check the signs of the cash flows.");
    }
    return solveRate((r) => cf.reduce((s, c, i) => s + c / (1 + r) ** i, 0), "irr");
  };

  /** Modified IRR with separate finance and reinvestment rates. */
  const mirr = (flows: unknown, financeRate: unknown, reinvestRate: unknown): number => {
    const cf = cashflows(flows, "mirr");
    const rf = num(financeRate, "mirr", "finance rate");
    const rr = num(reinvestRate, "mirr", "reinvest rate");
    const n = cf.length - 1;
    const pvOut = cf.reduce((s, c, i) => (c < 0 ? s + c / (1 + rf) ** i : s), 0);
    const fvIn = cf.reduce((s, c, i) => (c > 0 ? s + c * (1 + rr) ** (n - i) : s), 0);
    if (pvOut === 0 || fvIn === 0) {
      fail("no-solution", "mirr needs at least one inflow and one outflow.", "Check the signs of the cash flows.");
    }
    return (fvIn / -pvOut) ** (1 / n) - 1;
  };

  /** Interest / principal portion of payment number per (1-based). */
  const ipmt = (rateV: unknown, per: unknown, nperV: unknown, pvAmt: unknown, fvAmt: unknown = 0): number => {
    const r = num(rateV, "ipmt", "rate");
    const k = Math.trunc(num(per, "ipmt", "period"));
    const n = num(nperV, "ipmt", "number of periods");
    if (k < 1 || k > n) fail("domain", "ipmt: the period is outside the loan.", `Use a period between 1 and ${n}.`);
    const payment = pmt(r, n, pvAmt, fvAmt) as number;
    // Balance after k−1 payments.
    const balance = num(pvAmt, "ipmt", "present value") * fvFactor(r, k - 1) + payment * annuity(r, k - 1);
    return -balance * r;
  };
  const ppmt = (rateV: unknown, per: unknown, nperV: unknown, pvAmt: unknown, fvAmt: unknown = 0): number => {
    const payment = pmt(num(rateV, "ppmt", "rate"), num(nperV, "ppmt", "number of periods"), pvAmt, fvAmt) as number;
    return payment - (ipmt(rateV, per, nperV, pvAmt, fvAmt) as number);
  };

  return { fv, pv, pmt, nper, rate, npv, irr, mirr, ipmt, ppmt };
}
