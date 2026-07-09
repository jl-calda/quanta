/**
 * Probability distributions — Mathcad Prime's d/p/q/r scheme across 17
 * families, built on the special-function core (gammp/gammq/ibetaReg/qnorm).
 * PURE, SYNCHRONOUS, and — including the r-functions — DETERMINISTIC:
 *
 *   d… density / mass        p… CDF        q… quantile        r… random vector
 *
 * Random numbers come from a module-level seedable mulberry32 PRNG that
 * {@link resetRandom} restores to a fixed seed at the START of every sheet
 * evaluation pass (recalc.ts), so client, worker, and Node export render the
 * same document. `seed(n)` re-seeds mid-sheet, Mathcad-style; every r-function
 * draws via its family's quantile (inverse-CDF sampling — one uniform per
 * draw, so sequences stay reproducible across families). Decision in
 * DECISIONS.md. All arguments are dimensionless.
 *
 * Continuous quantiles invert their CDF by bracketed bisection (deterministic,
 * ~1e-12); discrete quantiles walk the mass function — both exact enough that
 * p(q(p)) round-trips are test-enforced.
 */
import { fail, toNumber } from "./shared";
import { erfcCore, gammp, gammq, ibetaReg, lnGammaCore, qnormCore } from "./special";

type Fn = (...args: unknown[]) => unknown;

/* ------------------------------------------------------------------ *
 * Seedable PRNG (mulberry32) — reset each evaluation pass
 * ------------------------------------------------------------------ */

const DEFAULT_SEED = 0x9e3779b9;
let prngState = DEFAULT_SEED >>> 0;

function mulberry32(): number {
  prngState = (prngState + 0x6d2b79f5) >>> 0;
  let t = prngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Restore the PRNG to the fixed default seed (called per evaluation pass). */
export function resetRandom(): void {
  prngState = DEFAULT_SEED >>> 0;
}

/* ------------------------------------------------------------------ *
 * Shared coercion + quantile inversion
 * ------------------------------------------------------------------ */

const num = (v: unknown, fn: string, what = "argument"): number => toNumber(v, fn, what);

const prob = (v: unknown, fn: string): number => {
  const p = num(v, fn, "probability");
  if (!(p > 0 && p < 1)) {
    fail("domain", `${fn}: a probability must lie strictly between 0 and 1.`, "Check the value of p.");
  }
  return p;
};

const positive = (v: unknown, fn: string, what: string): number => {
  const x = num(v, fn, what);
  if (!(x > 0)) fail("domain", `${fn}: ${what} must be positive.`, `Use a ${what} greater than zero.`);
  return x;
};

const count = (v: unknown, fn: string, what = "count"): number => {
  const n = Math.trunc(num(v, fn, what));
  if (n < 0) fail("domain", `${fn}: ${what} can't be negative.`, `Use a non-negative ${what}.`);
  return n;
};

/** Invert a continuous CDF by expanding a bracket then bisecting (~1e-13 rel). */
function invertCDF(p: number, cdf: (x: number) => number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  for (let i = 0; i < 200 && cdf(a) > p; i += 1) a = a - (b - a) * 2;
  for (let i = 0; i < 200 && cdf(b) < p; i += 1) b = b + (b - a) * 2;
  for (let i = 0; i < 200; i += 1) {
    const m = (a + b) / 2;
    if (cdf(m) < p) a = m;
    else b = m;
    if (b - a < 1e-13 * Math.max(1, Math.abs(a) + Math.abs(b))) break;
  }
  return (a + b) / 2;
}

/** Smallest k ≥ 0 with CDF(k) ≥ p, for discrete families. */
function invertDiscrete(p: number, cdf: (k: number) => number, cap = 1e9): number {
  let hi = 1;
  while (cdf(hi) < p && hi < cap) hi *= 2;
  let lo = 0;
  while (lo < hi) {
    const m = Math.floor((lo + hi) / 2);
    if (cdf(m) < p) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** An r-function: m draws via the family's quantile at uniform deviates. */
function draws(m: unknown, fn: string, q: (u: number) => number): number[] {
  const n = count(m, fn, "number of draws");
  if (n === 0) fail("domain", `${fn} needs at least one draw.`, "Ask for m ≥ 1 values.");
  return Array.from({ length: n }, () => q(mulberry32()));
}

/* ------------------------------------------------------------------ *
 * Family cores (standard parameterizations, Mathcad argument order)
 * ------------------------------------------------------------------ */

const SQRT2PI = Math.sqrt(2 * Math.PI);

const normPdf = (x: number, mu: number, sd: number): number =>
  Math.exp(-((x - mu) ** 2) / (2 * sd * sd)) / (sd * SQRT2PI);
const normCdf = (x: number, mu: number, sd: number): number => 0.5 * erfcCore(-(x - mu) / (sd * Math.SQRT2));

const tPdf = (x: number, d: number): number =>
  Math.exp(lnGammaCore((d + 1) / 2) - lnGammaCore(d / 2)) / (Math.sqrt(d * Math.PI) * (1 + (x * x) / d) ** ((d + 1) / 2));
const tCdf = (x: number, d: number): number => {
  // Symmetric form P(|T| ≤ x) = I_{x²/(d+x²)}(1/2, d/2): precise at x ≈ 0,
  // where the classic I_{d/(d+x²)}(d/2, 1/2) form plateaus in double precision.
  const inner = ibetaReg(0.5, d / 2, (x * x) / (d + x * x));
  return x >= 0 ? 0.5 + inner / 2 : 0.5 - inner / 2;
};

const fCdf = (x: number, d1: number, d2: number): number =>
  x <= 0 ? 0 : ibetaReg(d1 / 2, d2 / 2, (d1 * x) / (d1 * x + d2));
const fPdf = (x: number, d1: number, d2: number): number => {
  if (x <= 0) return 0;
  const lnum = (d1 / 2) * Math.log(d1) + (d2 / 2) * Math.log(d2) + (d1 / 2 - 1) * Math.log(x);
  const lden = ((d1 + d2) / 2) * Math.log(d2 + d1 * x);
  const lbeta = lnGammaCore(d1 / 2) + lnGammaCore(d2 / 2) - lnGammaCore((d1 + d2) / 2);
  return Math.exp(lnum - lden - lbeta);
};

const gammaPdf = (x: number, s: number): number =>
  x <= 0 ? 0 : Math.exp((s - 1) * Math.log(x) - x - lnGammaCore(s));
const betaPdf = (x: number, s1: number, s2: number): number => {
  if (x <= 0 || x >= 1) return 0;
  return Math.exp(
    (s1 - 1) * Math.log(x) + (s2 - 1) * Math.log(1 - x) + lnGammaCore(s1 + s2) - lnGammaCore(s1) - lnGammaCore(s2),
  );
};

const lnChoose = (n: number, k: number): number =>
  lnGammaCore(n + 1) - lnGammaCore(k + 1) - lnGammaCore(n - k + 1);

const binomPmf = (k: number, n: number, p: number): number => {
  if (k < 0 || k > n) return 0;
  if (p === 0) return k === 0 ? 1 : 0;
  if (p === 1) return k === n ? 1 : 0;
  return Math.exp(lnChoose(n, k) + k * Math.log(p) + (n - k) * Math.log(1 - p));
};
const binomCdf = (k: number, n: number, p: number): number => {
  if (k < 0) return 0;
  if (k >= n) return 1;
  return ibetaReg(n - k, k + 1, 1 - p);
};

const poisPmf = (k: number, lam: number): number =>
  k < 0 ? 0 : Math.exp(k * Math.log(lam) - lam - lnGammaCore(k + 1));
const poisCdf = (k: number, lam: number): number => (k < 0 ? 0 : gammq(Math.floor(k) + 1, lam));

/** Mathcad geometric: number of FAILURES before the first success (k = 0, 1, …). */
const geomPmf = (k: number, p: number): number => (k < 0 ? 0 : p * (1 - p) ** k);
const geomCdf = (k: number, p: number): number => (k < 0 ? 0 : 1 - (1 - p) ** (Math.floor(k) + 1));

const nbinomPmf = (k: number, n: number, p: number): number =>
  k < 0 ? 0 : Math.exp(lnGammaCore(n + k) - lnGammaCore(k + 1) - lnGammaCore(n) + n * Math.log(p) + k * Math.log(1 - p));
const nbinomCdf = (k: number, n: number, p: number): number => (k < 0 ? 0 : ibetaReg(n, Math.floor(k) + 1, p));

/** Hypergeometric: a successes in the population, b failures, n drawn. */
const hyperPmf = (m: number, a: number, b: number, n: number): number => {
  if (m < Math.max(0, n - b) || m > Math.min(a, n)) return 0;
  return Math.exp(lnChoose(a, m) + lnChoose(b, n - m) - lnChoose(a + b, n));
};
const hyperCdf = (m: number, a: number, b: number, n: number): number => {
  let s = 0;
  for (let i = Math.max(0, n - b); i <= Math.min(m, Math.min(a, n)); i += 1) s += hyperPmf(i, a, b, n);
  return Math.min(1, s);
};

/* ------------------------------------------------------------------ *
 * Registration — Mathcad names and argument orders
 * ------------------------------------------------------------------ */

export function makeDistributionFunctions(): Record<string, Fn> {
  const map: Record<string, Fn> = {};

  /** Register one family's d/p/q/r under its Mathcad suffix. */
  const family = (
    suffix: string,
    fns: {
      d: (x: number, ...params: number[]) => number;
      p: (x: number, ...params: number[]) => number;
      q: (p: number, ...params: number[]) => number;
      /** Coerce raw args → validated params (shared by all four letters). */
      params: (args: unknown[], fn: string) => number[];
    },
  ) => {
    map[`d${suffix}`] = (x, ...a) => fns.d(num(x, `d${suffix}`, "x"), ...fns.params(a, `d${suffix}`));
    map[`p${suffix}`] = (x, ...a) => fns.p(num(x, `p${suffix}`, "x"), ...fns.params(a, `p${suffix}`));
    map[`q${suffix}`] = (p, ...a) => fns.q(prob(p, `q${suffix}`), ...fns.params(a, `q${suffix}`));
    map[`r${suffix}`] = (m, ...a) => {
      const params = fns.params(a, `r${suffix}`);
      return draws(m, `r${suffix}`, (u) => fns.q(u, ...params));
    };
  };

  /* -- normal & friends -- */
  family("norm", {
    params: (a, fn) => [num(a[0] ?? 0, fn, "mean"), positive(a[1] ?? 1, fn, "standard deviation")],
    d: (x, mu, sd) => normPdf(x, mu, sd),
    p: (x, mu, sd) => normCdf(x, mu, sd),
    q: (p, mu, sd) => mu + sd * qnormCore(p),
  });
  family("lnorm", {
    params: (a, fn) => [num(a[0] ?? 0, fn, "log-mean"), positive(a[1] ?? 1, fn, "log-sd")],
    d: (x, mu, sd) => (x <= 0 ? 0 : normPdf(Math.log(x), mu, sd) / x),
    p: (x, mu, sd) => (x <= 0 ? 0 : normCdf(Math.log(x), mu, sd)),
    q: (p, mu, sd) => Math.exp(mu + sd * qnormCore(p)),
  });
  family("unif", {
    params: (a, fn) => {
      const lo = num(a[0] ?? 0, fn, "lower bound");
      const hi = num(a[1] ?? 1, fn, "upper bound");
      if (!(hi > lo)) fail("domain", `${fn}: the upper bound must exceed the lower.`, "Order the bounds as (a, b) with a < b.");
      return [lo, hi];
    },
    d: (x, lo, hi) => (x < lo || x > hi ? 0 : 1 / (hi - lo)),
    p: (x, lo, hi) => (x <= lo ? 0 : x >= hi ? 1 : (x - lo) / (hi - lo)),
    q: (p, lo, hi) => lo + p * (hi - lo),
  });
  family("exp", {
    params: (a, fn) => [positive(a[0] ?? 1, fn, "rate")],
    d: (x, r) => (x < 0 ? 0 : r * Math.exp(-r * x)),
    p: (x, r) => (x <= 0 ? 0 : 1 - Math.exp(-r * x)),
    q: (p, r) => -Math.log(1 - p) / r,
  });
  family("logis", {
    params: (a, fn) => [num(a[0] ?? 0, fn, "location"), positive(a[1] ?? 1, fn, "scale")],
    d: (x, l, s) => {
      const e = Math.exp(-(x - l) / s);
      return e / (s * (1 + e) ** 2);
    },
    p: (x, l, s) => 1 / (1 + Math.exp(-(x - l) / s)),
    q: (p, l, s) => l + s * Math.log(p / (1 - p)),
  });
  family("cauchy", {
    params: (a, fn) => [num(a[0] ?? 0, fn, "location"), positive(a[1] ?? 1, fn, "scale")],
    d: (x, l, s) => 1 / (Math.PI * s * (1 + ((x - l) / s) ** 2)),
    p: (x, l, s) => 0.5 + Math.atan((x - l) / s) / Math.PI,
    q: (p, l, s) => l + s * Math.tan(Math.PI * (p - 0.5)),
  });
  family("weibull", {
    params: (a, fn) => [positive(a[0] ?? 1, fn, "shape"), positive(a[1] ?? 1, fn, "scale")],
    d: (x, k, s) => (x <= 0 ? 0 : (k / s) * (x / s) ** (k - 1) * Math.exp(-((x / s) ** k))),
    p: (x, k, s) => (x <= 0 ? 0 : 1 - Math.exp(-((x / s) ** k))),
    q: (p, k, s) => s * (-Math.log(1 - p)) ** (1 / k),
  });

  /* -- gamma / beta / χ² / t / F -- */
  family("gamma", {
    params: (a, fn) => [positive(a[0], fn, "shape")],
    d: (x, s) => gammaPdf(x, s),
    p: (x, s) => (x <= 0 ? 0 : gammp(s, x)),
    q: (p, s) => invertCDF(p, (x) => (x <= 0 ? 0 : gammp(s, x)), 0, Math.max(4, 3 * s)),
  });
  family("beta", {
    params: (a, fn) => [positive(a[0], fn, "shape s1"), positive(a[1], fn, "shape s2")],
    d: (x, s1, s2) => betaPdf(x, s1, s2),
    p: (x, s1, s2) => (x <= 0 ? 0 : x >= 1 ? 1 : ibetaReg(s1, s2, x)),
    q: (p, s1, s2) => invertCDF(p, (x) => (x <= 0 ? 0 : x >= 1 ? 1 : ibetaReg(s1, s2, x)), 0, 1),
  });
  family("chisq", {
    params: (a, fn) => [positive(a[0], fn, "degrees of freedom")],
    d: (x, d) => (x <= 0 ? 0 : Math.exp((d / 2 - 1) * Math.log(x) - x / 2 - lnGammaCore(d / 2) - (d / 2) * Math.LN2)),
    p: (x, d) => (x <= 0 ? 0 : gammp(d / 2, x / 2)),
    q: (p, d) => invertCDF(p, (x) => (x <= 0 ? 0 : gammp(d / 2, x / 2)), 0, Math.max(4, 3 * d)),
  });
  family("t", {
    params: (a, fn) => [positive(a[0], fn, "degrees of freedom")],
    d: (x, d) => tPdf(x, d),
    p: (x, d) => tCdf(x, d),
    q: (p, d) => invertCDF(p, (x) => tCdf(x, d), -10, 10),
  });
  family("F", {
    params: (a, fn) => [positive(a[0], fn, "degrees of freedom d1"), positive(a[1], fn, "degrees of freedom d2")],
    d: (x, d1, d2) => fPdf(x, d1, d2),
    p: (x, d1, d2) => fCdf(x, d1, d2),
    q: (p, d1, d2) => invertCDF(p, (x) => fCdf(x, d1, d2), 0, 16),
  });

  /* -- discrete -- */
  family("binom", {
    params: (a, fn) => {
      const n = count(a[0], fn, "trial count");
      const p = num(a[1], fn, "success probability");
      if (!(p >= 0 && p <= 1)) fail("domain", `${fn}: the probability must lie in [0, 1].`, "Check the p parameter.");
      return [n, p];
    },
    d: (k, n, p) => binomPmf(Math.round(k), n, p),
    p: (k, n, p) => binomCdf(Math.floor(k), n, p),
    q: (pr, n, p) => invertDiscrete(pr, (k) => binomCdf(k, n, p), n),
  });
  family("pois", {
    params: (a, fn) => [positive(a[0], fn, "rate λ")],
    d: (k, lam) => poisPmf(Math.round(k), lam),
    p: (k, lam) => poisCdf(Math.floor(k), lam),
    q: (pr, lam) => invertDiscrete(pr, (k) => poisCdf(k, lam)),
  });
  family("geom", {
    params: (a, fn) => {
      const p = num(a[0], fn, "success probability");
      if (!(p > 0 && p <= 1)) fail("domain", `${fn}: the probability must lie in (0, 1].`, "Check the p parameter.");
      return [p];
    },
    d: (k, p) => geomPmf(Math.round(k), p),
    p: (k, p) => geomCdf(Math.floor(k), p),
    q: (pr, p) => invertDiscrete(pr, (k) => geomCdf(k, p)),
  });
  family("nbinom", {
    params: (a, fn) => {
      const n = positive(a[0], fn, "success count");
      const p = num(a[1], fn, "success probability");
      if (!(p > 0 && p <= 1)) fail("domain", `${fn}: the probability must lie in (0, 1].`, "Check the p parameter.");
      return [n, p];
    },
    d: (k, n, p) => nbinomPmf(Math.round(k), n, p),
    p: (k, n, p) => nbinomCdf(Math.floor(k), n, p),
    q: (pr, n, p) => invertDiscrete(pr, (k) => nbinomCdf(k, n, p)),
  });
  family("hypergeom", {
    params: (a, fn) => {
      const A = count(a[0], fn, "successes in population");
      const B = count(a[1], fn, "failures in population");
      const n = count(a[2], fn, "sample size");
      if (n > A + B) fail("domain", `${fn}: the sample can't exceed the population.`, "Use n ≤ a + b.");
      return [A, B, n];
    },
    d: (m, A, B, n) => hyperPmf(Math.round(m), A, B, n),
    p: (m, A, B, n) => hyperCdf(Math.floor(m), A, B, n),
    q: (pr, A, B, n) => invertDiscrete(pr, (m) => hyperCdf(m, A, B, n), Math.min(A, n)),
  });

  /* -- Mathcad's rnd / seed / cnorm -- */
  map.rnd = (x) => positive(x, "rnd", "upper bound") * mulberry32();
  map.seed = (n) => {
    prngState = (Math.trunc(num(n, "seed", "seed")) >>> 0) || DEFAULT_SEED;
    return prngState;
  };
  /** Standard-normal CDF, Mathcad's cnorm(x) = pnorm(x, 0, 1). */
  map.cnorm = (x) => normCdf(num(x, "cnorm", "x"), 0, 1);

  return map;
}
