/**
 * Curve fitting & interpolation — Mathcad Prime's fitting vocabulary. PURE and
 * SYNCHRONOUS; linear-fit primitives (line/slope/intercept/stderr/medfit) are
 * unit-aware (slope carries unit(y)/unit(x)); everything that feeds a fit
 * VECTOR (regress/loess/splines) or a nonlinear optimizer is numeric-only.
 *
 * Fit vectors follow Mathcad's pattern — an opaque coefficient vector consumed
 * by the 4-argument `interp(s, vx, vy, x)`:
 *
 *   [1, end, n, x…, y…, y″…]   cubic spline (end: 0 linear / 1 parabolic / 2 cubic)
 *   [2, k, c₀…c_k]             regress — degree-k polynomial coefficients
 *   [3, span, n, x…, y…]       loess — locally weighted linear regression
 *
 * Plain number vectors, so fit results survive JSONB round-trips. `predict`
 * (linear time-series prediction) is deliberately NOT implemented — niche, and
 * Burg's method deserves its own pass; catalogued as absent.
 */
import type { MathJsInstance, Unit } from "mathjs";
import { fail, isUnitLike, toNumber } from "./shared";
import { lmFit, solveLinear } from "../nlls";

type Fn = (...args: unknown[]) => unknown;

export const SPLINE_TAG = 1;
export const REGRESS_TAG = 2;
export const LOESS_TAG = 3;

export function makeFittingFunctions(math: MathJsInstance): Record<string, Fn> {
  /* ---------------- coercion ---------------- */

  const toArr = (v: unknown): unknown[] => {
    if (math.isMatrix(v)) return (v as { toArray(): unknown[] }).toArray();
    if (Array.isArray(v)) return v;
    return [v];
  };

  /** Flat vector of one consistent unit → magnitudes + the reference unit. */
  const unitVector = (v: unknown, fn: string): { values: number[]; unit: Unit | null } => {
    const flat = toArr(v).flat();
    let unit: Unit | null = null;
    const values = flat.map((e) => {
      if (isUnitLike(e)) {
        const u = e as unknown as Unit;
        if (!unit) unit = math.unit(u.formatUnits());
        else if (!u.equalBase(unit)) fail("unit-mismatch", `${fn}: the data must share one unit.`, "Give every value the same dimension.");
        return u.toNumber(unit.formatUnits());
      }
      return toNumber(e, fn, "data value");
    });
    if (unit && values.length !== flat.filter((e) => isUnitLike(e)).length) {
      fail("unit-mismatch", `${fn}: the data mixes units and plain numbers.`, "Give every value the same dimension, or none.");
    }
    return { values, unit };
  };

  /** Paired numeric x/y data with strictly increasing x where required. */
  const pairs = (vx: unknown, vy: unknown, fn: string, increasing = false) => {
    const x = unitVector(vx, fn);
    const y = unitVector(vy, fn);
    if (x.values.length !== y.values.length) {
      fail("domain", `${fn}: vx and vy have different lengths.`, "Give one y for each x.");
    }
    if (x.values.length < 2) fail("domain", `${fn} needs at least two points.`, "Provide more data.");
    if (increasing) {
      for (let i = 1; i < x.values.length; i += 1) {
        if (x.values[i] <= x.values[i - 1]) {
          fail("domain", `${fn}: vx must be strictly increasing.`, "Sort the x-data ascending with no repeats.");
        }
      }
    }
    return { xs: x.values, ys: y.values, unitX: x.unit, unitY: y.unit };
  };

  const numsOnly = (vx: unknown, vy: unknown, fn: string, increasing = false) => {
    const p = pairs(vx, vy, fn, increasing);
    if (p.unitX || p.unitY) {
      fail("unit-mismatch", `${fn} works on plain numbers.`, "Divide the data by its units first (x / UnitsOf(x)).");
    }
    return p;
  };

  const attach = (n: number, u: Unit | null): unknown => (u ? math.multiply(n, u) : n);

  /* ---------------- linear fits (unit-aware) ---------------- */

  const lineCore = (xs: number[], ys: number[]) => {
    const n = xs.length;
    const mx = xs.reduce((s, v) => s + v, 0) / n;
    const my = ys.reduce((s, v) => s + v, 0) / n;
    const sxx = xs.reduce((s, v) => s + (v - mx) ** 2, 0);
    if (sxx === 0) fail("domain", "The x-data has no spread — a line can't be fitted.", "Vary the x values.");
    const sxy = xs.reduce((s, v, i) => s + (v - mx) * (ys[i] - my), 0);
    const b = sxy / sxx;
    return { a: my - b * mx, b };
  };

  const slopeUnit = (unitX: Unit | null, unitY: Unit | null): Unit | null => {
    if (unitY && unitX) return math.divide(unitY, unitX) as Unit;
    if (unitY) return unitY;
    if (unitX) return math.divide(1, unitX) as Unit;
    return null;
  };

  /** line(vx, vy) → [intercept, slope] (Mathcad order). */
  const line = (vx: unknown, vy: unknown): unknown => {
    const { xs, ys, unitX, unitY } = pairs(vx, vy, "line");
    const { a, b } = lineCore(xs, ys);
    return math.matrix([attach(a, unitY), attach(b, slopeUnit(unitX, unitY))] as number[]);
  };
  const slope = (vx: unknown, vy: unknown): unknown => {
    const { xs, ys, unitX, unitY } = pairs(vx, vy, "slope");
    return attach(lineCore(xs, ys).b, slopeUnit(unitX, unitY));
  };
  const intercept = (vx: unknown, vy: unknown): unknown => {
    const { xs, ys, unitY } = pairs(vx, vy, "intercept");
    return attach(lineCore(xs, ys).a, unitY);
  };

  /** Standard error of the y-estimate about the fitted line. */
  const stderr = (vx: unknown, vy: unknown): unknown => {
    const { xs, ys, unitY } = pairs(vx, vy, "stderr");
    if (xs.length < 3) fail("domain", "stderr needs at least three points.", "Provide more data.");
    const { a, b } = lineCore(xs, ys);
    const ss = ys.reduce((s, y, i) => s + (y - (a + b * xs[i])) ** 2, 0);
    return attach(Math.sqrt(ss / (xs.length - 2)), unitY);
  };

  /** Median–median (Tukey resistant) line → [intercept, slope]. */
  const medfit = (vx: unknown, vy: unknown): unknown => {
    const { xs, ys, unitX, unitY } = pairs(vx, vy, "medfit");
    const idx = xs.map((_, i) => i).sort((p, q) => xs[p] - xs[q]);
    const n = idx.length;
    const third = Math.floor(n / 3);
    if (third < 1) fail("domain", "medfit needs at least three points.", "Provide more data.");
    const median = (v: number[]): number => {
      const s = [...v].sort((p, q) => p - q);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    };
    const lo = idx.slice(0, third);
    const hi = idx.slice(n - third);
    const xLo = median(lo.map((i) => xs[i]));
    const yLo = median(lo.map((i) => ys[i]));
    const xHi = median(hi.map((i) => xs[i]));
    const yHi = median(hi.map((i) => ys[i]));
    const b = (yHi - yLo) / (xHi - xLo);
    const a = median(xs.map((x, i) => ys[i] - b * x));
    return math.matrix([attach(a, unitY), attach(b, slopeUnit(unitX, unitY))] as number[]);
  };

  /* ---------------- linfit / genfit (function-valued arguments) ---------------- */

  const asCallable = (F: unknown, fn: string): ((...a: unknown[]) => unknown) => {
    if (typeof F === "function") return F as (...a: unknown[]) => unknown;
    fail("domain", `${fn}: the last argument must be a function.`, "Define it first, e.g. F(x) := [1, x, x^2].");
  };

  /** linfit(vx, vy, F): least-squares coefficients c so Σ cᵢ·Fᵢ(x) fits the data. */
  const linfit = (vx: unknown, vy: unknown, F: unknown): unknown => {
    const { xs, ys } = numsOnly(vx, vy, "linfit");
    const basis = asCallable(F, "linfit");
    const rows = xs.map((x) => toArr(basis(x)).flat().map((v) => toNumber(v, "linfit", "basis value")));
    const k = rows[0].length;
    if (rows.some((r) => r.length !== k) || k === 0) {
      fail("domain", "linfit: F must return the same-length vector for every x.", "Return a fixed list of basis functions.");
    }
    // Normal equations AᵀA c = Aᵀy.
    const AtA = Array.from({ length: k }, (_, i) =>
      Array.from({ length: k }, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)),
    );
    const Aty = Array.from({ length: k }, (_, i) => rows.reduce((s, r, m) => s + r[i] * ys[m], 0));
    try {
      return math.matrix(solveLinear(AtA, Aty));
    } catch {
      fail("singular", "linfit: the basis functions are linearly dependent on this data.", "Remove a redundant basis function.");
    }
  };

  /** genfit(vx, vy, vg, F): nonlinear least squares for y = F(x, params). */
  const genfit = (vx: unknown, vy: unknown, vg: unknown, F: unknown): unknown => {
    const { xs, ys } = numsOnly(vx, vy, "genfit");
    const g = toArr(vg).flat().map((v) => toNumber(v, "genfit", "guess"));
    const model = asCallable(F, "genfit");
    const residuals = (p: number[]): number[] =>
      xs.map((x, i) => {
        const out = model(x, math.matrix(p));
        const v = Array.isArray(out) || math.isMatrix(out) ? toArr(out).flat()[0] : out;
        return toNumber(v, "genfit", "model value") - ys[i];
      });
    const run = lmFit(residuals, g);
    if (!run.params.every(Number.isFinite)) {
      fail("no-solution", "genfit didn't converge.", "Start from a better guess vector.");
    }
    return math.matrix(run.params);
  };

  /** A named 3-parameter model fitted by LM with heuristic default guesses. */
  const model3 = (
    fn: string,
    f: (x: number, a: number, b: number, c: number) => number,
    defaultGuess: (xs: number[], ys: number[]) => number[],
  ): Fn => {
    return (vx: unknown, vy: unknown, vg?: unknown): unknown => {
      const { xs, ys } = numsOnly(vx, vy, fn);
      const g =
        vg == null
          ? defaultGuess(xs, ys)
          : toArr(vg).flat().map((v) => toNumber(v, fn, "guess"));
      if (g.length !== 3) fail("domain", `${fn} needs a 3-element guess vector.`, "Pass [a, b, c] starting values.");
      const run = lmFit(
        (p) => xs.map((x, i) => f(x, p[0], p[1], p[2]) - ys[i]),
        g,
      );
      if (!run.params.every(Number.isFinite)) {
        fail("no-solution", `${fn} didn't converge.`, "Start from a better guess vector.");
      }
      return math.matrix(run.params);
    };
  };

  const spanY = (ys: number[]) => Math.max(...ys) - Math.min(...ys) || 1;
  const expfit = model3("expfit", (x, a, b, c) => a * Math.exp(b * x) + c, (xs, ys) => [spanY(ys), ys[ys.length - 1] > ys[0] ? 0.1 : -0.1, Math.min(...ys)]);
  const lgsfit = model3("lgsfit", (x, a, b, c) => a / (1 + b * Math.exp(-c * x)), (xs, ys) => [Math.max(...ys), 1, 1]);
  const pwrfit = model3("pwrfit", (x, a, b, c) => a * x ** b + c, () => [1, 1, 0]);
  const logfit = model3("logfit", (x, a, b, c) => a * Math.log(x + b) + c, () => [1, 1, 0]);
  const sinfit = model3("sinfit", (x, a, b, c) => a * Math.sin(x + b) + c, (xs, ys) => [spanY(ys) / 2, 0, ys.reduce((s, v) => s + v, 0) / ys.length]);

  /* ---------------- regress / loess / splines → fit vectors ---------------- */

  const regress = (vx: unknown, vy: unknown, k: unknown): unknown => {
    const { xs, ys } = numsOnly(vx, vy, "regress");
    const deg = Math.trunc(toNumber(k, "regress", "degree"));
    if (deg < 1 || deg >= xs.length) {
      fail("domain", "regress: the degree must be ≥ 1 and below the point count.", "Lower the polynomial degree.");
    }
    const AtA = Array.from({ length: deg + 1 }, (_, i) =>
      Array.from({ length: deg + 1 }, (_, j) => xs.reduce((s, x) => s + x ** (i + j), 0)),
    );
    const Aty = Array.from({ length: deg + 1 }, (_, i) => xs.reduce((s, x, m) => s + x ** i * ys[m], 0));
    let coeffs: number[];
    try {
      coeffs = solveLinear(AtA, Aty);
    } catch {
      fail("singular", "regress: the polynomial degree is too high for this data.", "Lower the degree.");
    }
    return math.matrix([REGRESS_TAG, deg, ...coeffs]);
  };

  const loess = (vx: unknown, vy: unknown, span: unknown): unknown => {
    const { xs, ys } = numsOnly(vx, vy, "loess", true);
    const s = toNumber(span, "loess", "span");
    if (!(s > 0)) fail("domain", "loess: the span must be positive.", "Use a span like 0.75.");
    return math.matrix([LOESS_TAG, s, xs.length, ...xs, ...ys]);
  };

  /**
   * Cubic-spline second derivatives with the requested end condition
   * (0 = linear ends y″ = 0, 1 = parabolic ends y″₀ = y″₁, 2 = cubic ends —
   * y″ linear across the first/last knot, so a single cubic reproduces
   * exactly). The condition is part of the linear system, not a patch: the
   * interior equations and the end rows are solved together.
   */
  const splineSecondDerivs = (xs: number[], ys: number[], end: 0 | 1 | 2): number[] => {
    const n = xs.length;
    const A: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
    const b = Array(n).fill(0);
    for (let i = 1; i < n - 1; i += 1) {
      const hm = xs[i] - xs[i - 1];
      const hp = xs[i + 1] - xs[i];
      A[i][i - 1] = hm / 6;
      A[i][i] = (hm + hp) / 3;
      A[i][i + 1] = hp / 6;
      b[i] = (ys[i + 1] - ys[i]) / hp - (ys[i] - ys[i - 1]) / hm;
    }
    if (end === 0) {
      A[0][0] = 1;
      A[n - 1][n - 1] = 1;
    } else if (end === 1) {
      A[0][0] = 1;
      A[0][1] = -1;
      A[n - 1][n - 1] = 1;
      A[n - 1][n - 2] = -1;
    } else {
      // y″₀ − y″₁ = (h₀/h₁)(y″₁ − y″₂), mirrored at the right end.
      const r0 = (xs[1] - xs[0]) / (xs[2] - xs[1]);
      A[0][0] = 1;
      A[0][1] = -(1 + r0);
      A[0][2] = r0;
      const r1 = (xs[n - 1] - xs[n - 2]) / (xs[n - 2] - xs[n - 3]);
      A[n - 1][n - 1] = 1;
      A[n - 1][n - 2] = -(1 + r1);
      A[n - 1][n - 3] = r1;
    }
    try {
      return solveLinear(A, b);
    } catch {
      fail("singular", "The spline system is singular.", "Check the data for repeated x values.");
    }
  };

  const splineFit = (end: 0 | 1 | 2, fn: string): Fn => {
    return (vx: unknown, vy: unknown): unknown => {
      const { xs, ys } = numsOnly(vx, vy, fn, true);
      if (xs.length < 3) fail("domain", `${fn} needs at least three points.`, "Provide more data.");
      const y2 = splineSecondDerivs(xs, ys, end);
      return math.matrix([SPLINE_TAG, end, xs.length, ...xs, ...ys, ...y2]);
    };
  };

  const lspline = splineFit(0, "lspline");
  const pspline = splineFit(1, "pspline");
  const cspline = splineFit(2, "cspline");

  /* ---------------- interp — 3-arg linear stays in lookups; 4-arg here ---------------- */

  const evalSpline = (s: number[], x: number): number => {
    const n = s[2];
    const xs = s.slice(3, 3 + n);
    const ys = s.slice(3 + n, 3 + 2 * n);
    const y2 = s.slice(3 + 2 * n, 3 + 3 * n);
    let k = 1;
    if (x <= xs[0]) k = 1;
    else if (x >= xs[n - 1]) k = n - 1;
    else while (k < n - 1 && xs[k] < x) k += 1;
    const h = xs[k] - xs[k - 1];
    const a = (xs[k] - x) / h;
    const b = (x - xs[k - 1]) / h;
    return a * ys[k - 1] + b * ys[k] + ((a ** 3 - a) * y2[k - 1] + (b ** 3 - b) * y2[k]) * (h * h) / 6;
  };

  const evalRegress = (s: number[], x: number): number => {
    const deg = s[1];
    let y = 0;
    for (let i = deg; i >= 0; i -= 1) y = y * x + s[2 + i];
    return y;
  };

  const evalLoess = (s: number[], x: number): number => {
    const span = s[1];
    const n = s[2];
    const xs = s.slice(3, 3 + n);
    const ys = s.slice(3 + n, 3 + 2 * n);
    const m = Math.max(2, Math.min(n, Math.ceil(span * n)));
    // The m nearest points, tricube-weighted local linear regression.
    const order = xs.map((xv, i) => i).sort((p, q) => Math.abs(xs[p] - x) - Math.abs(xs[q] - x)).slice(0, m);
    const dmax = Math.max(...order.map((i) => Math.abs(xs[i] - x))) || 1;
    let sw = 0;
    let swx = 0;
    let swy = 0;
    let swxx = 0;
    let swxy = 0;
    for (const i of order) {
      const w = (1 - (Math.abs(xs[i] - x) / dmax) ** 3) ** 3 || 1e-9;
      sw += w;
      swx += w * xs[i];
      swy += w * ys[i];
      swxx += w * xs[i] * xs[i];
      swxy += w * xs[i] * ys[i];
    }
    const denom = sw * swxx - swx * swx;
    if (Math.abs(denom) < 1e-300) return swy / sw;
    const b = (sw * swxy - swx * swy) / denom;
    const a = (swy - b * swx) / sw;
    return a + b * x;
  };

  /** 4-arg Mathcad `interp(s, vx, vy, x)` — dispatches on the fit vector's tag. */
  const interp4 = (s: unknown, vx: unknown, vy: unknown, x: unknown): number => {
    const vec = toArr(s).flat().map((v) => toNumber(v, "interp", "fit-vector entry"));
    const xv = toNumber(x, "interp", "x");
    if (vec[0] === SPLINE_TAG) return evalSpline(vec, xv);
    if (vec[0] === REGRESS_TAG) return evalRegress(vec, xv);
    if (vec[0] === LOESS_TAG) return evalLoess(vec, xv);
    fail("domain", "interp: this isn't a fit vector.", "Build it with cspline, lspline, pspline, regress, or loess.");
  };

  return {
    line,
    slope,
    intercept,
    stderr,
    medfit,
    linfit,
    genfit,
    expfit,
    lgsfit,
    pwrfit,
    logfit,
    sinfit,
    regress,
    loess,
    lspline,
    pspline,
    cspline,
    __quantaInterp4: interp4,
  };
}
