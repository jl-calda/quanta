/**
 * Mathcad-named statistics family. Prime's case-pair convention is preserved
 * exactly: lowercase `var` / `stdev` are POPULATION (÷ n), capital `Var` /
 * `Stdev` are SAMPLE (÷ n−1). `cvar(A, B)` is the covariance (population),
 * `skew` / `kurt` use Prime's sample-corrected formulas, `gmean` / `hmean`
 * alias the Excel-style GEOMEAN / HARMEAN, and `hist` / `histogram` bin data
 * for plotting. Unit flow: var/cvar carry unit², stdev carries the unit,
 * skew/kurt/corr are dimensionless. PURE and SYNCHRONOUS.
 *
 * (mathjs's own `variance`/`std` default to sample and stay untouched; `corr`,
 * `mean`, `median`, `mode` are mathjs builtins already on the instance.)
 */
import type { MathJsInstance, MathType, Unit } from "mathjs";
import { fail, flattenValues, isUnitLike, toNumber } from "./shared";

type Fn = (...args: unknown[]) => unknown;

export function makeStats2Functions(math: MathJsInstance): Record<string, Fn> {
  /** Flat magnitudes in one consistent unit → `{ values, unit }`. */
  const numbersOf = (args: unknown[], fn: string): { values: number[]; unit: Unit | null } => {
    const flat = flattenValues(args);
    let unit: Unit | null = null;
    let sawScalar = false;
    const values = flat.map((v) => {
      if (isUnitLike(v)) {
        const u = v as unknown as Unit;
        if (!unit) unit = math.unit(u.formatUnits());
        else if (!u.equalBase(unit)) fail("unit-mismatch", `${fn}: values must share one unit.`, "Give every value the same dimension.");
        return u.toNumber(unit.formatUnits());
      }
      sawScalar = true;
      return toNumber(v, fn, "value");
    });
    if (unit && sawScalar) fail("unit-mismatch", `${fn}: values mix units and plain numbers.`, "Give every value the same dimension, or none.");
    if (values.length === 0) fail("domain", `${fn} needs at least one value.`, "Pass a vector of data.");
    return { values, unit };
  };

  const mean = (v: number[]): number => v.reduce((s, x) => s + x, 0) / v.length;
  const sqUnit = (unit: Unit | null): MathType | null =>
    unit ? (math.multiply(unit, unit) as MathType) : null;
  const attach = (n: number, u: MathType | Unit | null): unknown => (u ? math.multiply(n, u) : n);

  const popVar = (v: number[]): number => {
    const m = mean(v);
    return v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length;
  };
  const sampleVar = (v: number[], fn: string): number => {
    if (v.length < 2) fail("domain", `${fn} needs at least two values.`, "Pass two or more data points.");
    const m = mean(v);
    return v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1);
  };

  /** Population variance (÷ n) — Prime's lowercase `var`. Carries unit². */
  const varPop = (...args: unknown[]): unknown => {
    const { values, unit } = numbersOf(args, "var");
    return attach(popVar(values), sqUnit(unit));
  };
  /** Sample variance (÷ n−1) — Prime's capital `Var`. */
  const VarSample = (...args: unknown[]): unknown => {
    const { values, unit } = numbersOf(args, "Var");
    return attach(sampleVar(values, "Var"), sqUnit(unit));
  };
  /** Population standard deviation — Prime's lowercase `stdev`. Carries the unit. */
  const stdevPop = (...args: unknown[]): unknown => {
    const { values, unit } = numbersOf(args, "stdev");
    return attach(Math.sqrt(popVar(values)), unit);
  };
  /** Sample standard deviation — Prime's capital `Stdev`. */
  const StdevSample = (...args: unknown[]): unknown => {
    const { values, unit } = numbersOf(args, "Stdev");
    return attach(Math.sqrt(sampleVar(values, "Stdev")), unit);
  };

  /** Population covariance of paired vectors; carries unit(A)·unit(B). */
  const cvar = (A: unknown, B: unknown): unknown => {
    const a = numbersOf([A], "cvar");
    const b = numbersOf([B], "cvar");
    if (a.values.length !== b.values.length) {
      fail("domain", "cvar: the vectors have different lengths.", "Give one B value for each A value.");
    }
    const ma = mean(a.values);
    const mb = mean(b.values);
    const cov = a.values.reduce((s, x, i) => s + (x - ma) * (b.values[i] - mb), 0) / a.values.length;
    const u = a.unit && b.unit ? (math.multiply(a.unit, b.unit) as MathType) : (a.unit ?? b.unit);
    return attach(cov, u ?? null);
  };

  /** Sample skewness, Prime's n/((n−1)(n−2)) · Σz³ correction. Dimensionless. */
  const skew = (...args: unknown[]): unknown => {
    const { values } = numbersOf(args, "skew");
    const n = values.length;
    if (n < 3) fail("domain", "skew needs at least three values.", "Pass three or more data points.");
    const s = Math.sqrt(sampleVar(values, "skew"));
    if (s === 0) fail("domain", "skew: the data has no spread.", "The values are all equal.");
    const m = mean(values);
    const sum3 = values.reduce((acc, x) => acc + ((x - m) / s) ** 3, 0);
    return (n / ((n - 1) * (n - 2))) * sum3;
  };

  /** Sample excess kurtosis with Prime's small-sample correction. Dimensionless. */
  const kurt = (...args: unknown[]): unknown => {
    const { values } = numbersOf(args, "kurt");
    const n = values.length;
    if (n < 4) fail("domain", "kurt needs at least four values.", "Pass four or more data points.");
    const s = Math.sqrt(sampleVar(values, "kurt"));
    if (s === 0) fail("domain", "kurt: the data has no spread.", "The values are all equal.");
    const m = mean(values);
    const sum4 = values.reduce((acc, x) => acc + ((x - m) / s) ** 4, 0);
    return ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * sum4 - (3 * (n - 1) ** 2) / ((n - 2) * (n - 3));
  };

  /** Bin edges + data → count of data points in each of the length(intervals)−1 bins. */
  const hist = (intervals: unknown, data: unknown): unknown => {
    const edges = numbersOf([intervals], "hist").values;
    const values = numbersOf([data], "hist").values;
    if (edges.length < 2) fail("domain", "hist needs at least two bin edges.", "Pass ascending interval boundaries.");
    for (let i = 1; i < edges.length; i += 1) {
      if (edges[i] <= edges[i - 1]) fail("domain", "hist: the bin edges must ascend.", "Sort the interval boundaries ascending.");
    }
    const counts = Array(edges.length - 1).fill(0);
    for (const x of values) {
      if (x < edges[0] || x > edges[edges.length - 1]) continue;
      let b = edges.findIndex((e, i) => i > 0 && x <= e) - 1;
      if (b < 0) b = 0;
      counts[b] += 1;
    }
    return math.matrix(counts);
  };

  /** n equal bins over the data range → 2-column matrix [bin midpoint, count]. */
  const histogram = (n: unknown, data: unknown): unknown => {
    const bins = Math.trunc(toNumber(n, "histogram", "bin count"));
    if (bins < 1) fail("domain", "histogram needs at least one bin.", "Use a positive bin count.");
    const { values, unit } = numbersOf([data], "histogram");
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const width = hi === lo ? 1 : (hi - lo) / bins;
    const counts = Array(bins).fill(0);
    for (const x of values) {
      const b = Math.min(bins - 1, Math.max(0, Math.floor((x - lo) / width)));
      counts[b] += 1;
    }
    const rows = counts.map((c, i) => [attach(lo + (i + 0.5) * width, unit), c]);
    return math.matrix(rows as number[][]);
  };

  /** `gmean` / `hmean` — Prime's names for the geometric / harmonic mean. */
  const gmean = (...args: unknown[]): unknown => {
    const { values, unit } = numbersOf(args, "gmean");
    if (values.some((x) => x <= 0)) fail("domain", "gmean needs positive values.", "Remove zero or negative data points.");
    const g = Math.exp(values.reduce((s, x) => s + Math.log(x), 0) / values.length);
    return attach(g, unit);
  };
  const hmean = (...args: unknown[]): unknown => {
    const { values, unit } = numbersOf(args, "hmean");
    if (values.some((x) => x <= 0)) fail("domain", "hmean needs positive values.", "Remove zero or negative data points.");
    return attach(values.length / values.reduce((s, x) => s + 1 / x, 0), unit);
  };

  return {
    var: varPop,
    Var: VarSample,
    stdev: stdevPop,
    Stdev: StdevSample,
    cvar,
    skew,
    kurt,
    hist,
    histogram,
    gmean,
    hmean,
  };
}
