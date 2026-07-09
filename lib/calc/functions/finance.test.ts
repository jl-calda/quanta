import { describe, expect, it } from "vitest";
import { evaluate } from "../evaluate";
import { evaluateSheet } from "../recalc";
import { setDataTable, clearDataTable, takeOutputTables } from "../data-registry";
import { math } from "../math";

const val = (src: string): number => {
  const r = evaluate(src);
  expect(r.ok, r.ok ? "" : r.error.message).toBe(true);
  if (!r.ok) throw new Error(r.error.message);
  return Number(r.value);
};

describe("time value of money (Excel-verified values)", () => {
  it("pmt / fv / pv / nper on the classic mortgage case", () => {
    // 300k over 360 months at 0.5%/month → −1798.65…
    expect(val("pmt(0.005, 360, 300000)")).toBeCloseTo(-1798.6515754580191, 6);
    // Saving 100/month at 0.5% for 10 years — closed-form annuity.
    expect(val("fv(0.005, 120, -100)")).toBeCloseTo(100 * ((1.005 ** 120 - 1) / 0.005), 8);
    // Present value of receiving 1000/year for 5 years at 8%.
    expect(val("pv(0.08, 5, 1000)")).toBeCloseTo(-3992.7100370780886, 6);
    // Periods to double at 1% with no payments: fv = −2·pv.
    expect(val("nper(0.01, 0, -1000, 2000)")).toBeCloseTo(Math.log(2) / Math.log(1.01), 8);
  });

  it("rate inverts pmt; zero-rate limits hold", () => {
    expect(val("rate(360, -1798.6515754580191, 300000)")).toBeCloseTo(0.005, 8);
    expect(val("pmt(0, 12, 1200)")).toBeCloseTo(-100, 10);
    expect(val("fv(0, 12, -100)")).toBeCloseTo(1200, 10);
  });

  it("ipmt + ppmt sum to pmt, and ipmt(1) is the first period's interest", () => {
    expect(val("ipmt(0.005, 1, 360, 300000)")).toBeCloseTo(-1500, 8); // 300000 × 0.5%
    const total = val("ipmt(0.005, 100, 360, 300000) + ppmt(0.005, 100, 360, 300000)");
    expect(total).toBeCloseTo(-1798.6515754580191, 6);
  });
});

describe("cash-flow analysis", () => {
  it("npv discounts from period 1; irr zeroes the flow", () => {
    expect(val("npv(0.1, [100, 100, 100])")).toBeCloseTo(100 / 1.1 + 100 / 1.21 + 100 / 1.331, 9);
    const r = val("irr([-1000, 500, 500, 500])");
    // NPV at the found rate is ~0.
    const check = -1000 + 500 / (1 + r) + 500 / (1 + r) ** 2 + 500 / (1 + r) ** 3;
    expect(check).toBeCloseTo(0, 6);
    expect(r).toBeCloseTo(0.23375, 4);
  });

  it("mirr matches the closed form", () => {
    // (FV of inflows at 12% / −PV of outflows at 10%)^(1/3) − 1.
    const fvIn = 300 * 1.12 ** 2 + 400 * 1.12 + 500;
    expect(val("mirr([-1000, 300, 400, 500], 0.1, 0.12)")).toBeCloseTo((fvIn / 1000) ** (1 / 3) - 1, 10);
  });

  it("speaks the app's voice on sign errors", () => {
    const r = evaluate("irr([100, 100])");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe("no-solution");
  });
});

describe("file access via the data registry", () => {
  it("READPRN reads a bound table; a single column becomes a vector", () => {
    setDataTable("loads.csv", [[12], [16], [20]]);
    setDataTable("props.xlsx", [
      [12, 84.3],
      [16, 157],
    ]);
    try {
      const v = evaluate('READPRN("loads.csv")');
      expect(v.ok).toBe(true);
      if (v.ok) expect((v.value as { toArray(): number[] }).toArray()).toEqual([12, 16, 20]);
      // Feed a read table straight into a lookup — the composition engineers want.
      expect(val('Vlookup(16, READEXCEL("props.xlsx"), 2)')).toBeCloseTo(157, 9);
    } finally {
      clearDataTable();
    }
  });

  it("an unknown attachment lists what IS available", () => {
    setDataTable("a.csv", [[1]]);
    try {
      const r = evaluate('READPRN("missing.csv")');
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.fixHint).toContain("a.csv");
    } finally {
      clearDataTable();
    }
  });

  it("WRITEPRN queues to the outbox and passes the matrix through", () => {
    takeOutputTables(); // drain any leftovers
    const sheet = evaluateSheet([{ id: "a", source: 'M := WRITEPRN("out.csv", [[1, 2], [3, 4]])' }]);
    expect(sheet.regions[0].error).toBeUndefined();
    const out = takeOutputTables();
    expect(out.get("out.csv")).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(math.isMatrix(sheet.regions[0].value)).toBe(true);
  });
});
