/**
 * Inline numeric solving — Mathcad's `root` and `polyroots` as expression-level
 * functions (solve BLOCKS stay region-level; these are the light, call-anywhere
 * forms). PURE, SYNCHRONOUS, DETERMINISTIC.
 *
 *   root(f(x), x)        — from a guess: x must hold a guess value in scope.
 *   root(f(x), x, a, b)  — bracketed: f must change sign over [a, b].
 *   polyroots(v)         — all roots of v[1] + v[2]·x + … (ascending coeffs),
 *                          real and complex, via the companion matrix + eigs.
 *
 * `root` is LAZY (`rawArgs`) — mathjs hands it the unevaluated `f(x)` node and
 * the call scope, so the expression is re-evaluated as the solver walks x.
 * Units: the guess/bracket unit becomes the answer's unit; f's own unit only
 * scales the residual, so any consistent dimension works.
 */
import type { MathJsInstance, MathNode } from "mathjs";
import { fail, isUnitLike, magnitude } from "./shared";

type Fn = (...args: unknown[]) => unknown;
type RawFn = Fn & { rawArgs?: boolean };

/** Convergence tolerance (Mathcad's TOL default) and iteration ceiling. */
const TOL = 1e-10;
const MAX_ITER = 200;

export function makeSolvingFunctions(math: MathJsInstance): Record<string, Fn> {
  const evalNode = (node: MathNode, scope: unknown): unknown =>
    node.evaluate(scope as Parameters<MathNode["evaluate"]>[0]);

  /** The plain variable name of the second argument, e.g. `x`. */
  const symbolName = (node: MathNode): string => {
    if (node.type === "SymbolNode") return (node as unknown as { name: string }).name;
    return fail(
      "parse",
      "root's second argument must be the unknown's name.",
      "Write root(f(x), x) or root(f(x), x, a, b).",
    );
  };

  // mathjs hands rawArgs functions a Map-like scope (PartitionedMap /
  // ObjectWrappingMap) or nothing at all — cover Maps and plain objects.
  type Scope = Record<string, unknown> | Map<string, unknown>;
  const isMapLike = (s: unknown): s is Map<string, unknown> =>
    !!s && typeof (s as Map<string, unknown>).get === "function" && typeof (s as Map<string, unknown>).has === "function";
  const scopeHas = (s: Scope, k: string): boolean =>
    isMapLike(s) ? s.has(k) : Object.prototype.hasOwnProperty.call(s, k);
  const scopeGet = (s: Scope, k: string): unknown => (isMapLike(s) ? s.get(k) : (s as Record<string, unknown>)[k]);
  const scopeSet = (s: Scope, k: string, v: unknown): void => {
    if (isMapLike(s)) s.set(k, v);
    else (s as Record<string, unknown>)[k] = v;
  };
  const scopeDelete = (s: Scope, k: string): void => {
    if (isMapLike(s)) s.delete(k);
    else delete (s as Record<string, unknown>)[k];
  };

  const root: RawFn = (...a) => {
    const args = a[0] as MathNode[];
    const scope = (a[2] ?? {}) as Scope;
    if (args.length !== 2 && args.length !== 4) {
      fail("domain", "root takes 2 or 4 arguments.", "Write root(f(x), x) with a guess defined, or root(f(x), x, a, b).");
    }
    const name = symbolName(args[1]);

    // The unknown's unit comes from the guess/bracket; solve on magnitudes.
    let unit: unknown = null;
    const asMagnitude = (v: unknown, what: string): number => {
      if (isUnitLike(v)) {
        if (unit == null) unit = math.unit((v as { formatUnits(): string }).formatUnits());
        return (v as { toNumber(u: string): number }).toNumber(
          (unit as { formatUnits(): string }).formatUnits(),
        );
      }
      const n = magnitude(v);
      if (!Number.isFinite(n)) fail("domain", `root: ${what} must be a number.`, "Give a numeric guess or bracket.");
      return n;
    };

    // Evaluate f at t by binding the unknown in the LIVE scope and restoring it
    // afterwards (a Map-like scope can't be cloned cheaply).
    const f = (t: number): number => {
      const had = scopeHas(scope, name);
      const prev = had ? scopeGet(scope, name) : undefined;
      scopeSet(scope, name, unit == null ? t : math.multiply(t, unit as Parameters<typeof math.multiply>[1]));
      try {
        const y = evalNode(args[0], scope);
        const m = magnitude(y);
        if (!Number.isFinite(m)) {
          fail("domain", `root: f(${name}) is not a number at ${name} = ${t}.`, "Check the expression's domain.");
        }
        return m;
      } finally {
        if (had) scopeSet(scope, name, prev);
        else scopeDelete(scope, name);
      }
    };

    let x: number;
    if (args.length === 4) {
      const lo = asMagnitude(evalNode(args[2], scope), "the bracket start");
      const hi = asMagnitude(evalNode(args[3], scope), "the bracket end");
      x = brent(f, Math.min(lo, hi), Math.max(lo, hi));
    } else {
      if (!scopeHas(scope, name)) {
        fail(
          "undefined",
          `root needs a guess: define ${name} above, or pass a bracket.`,
          `Set ${name} := a starting value, or call root(f(${name}), ${name}, a, b).`,
        );
      }
      x = secant(f, asMagnitude(scopeGet(scope, name), "the guess"));
    }
    return unit == null ? x : math.multiply(x, unit as Parameters<typeof math.multiply>[1]);
  };
  root.rawArgs = true;

  /**
   * Brent-style bracketed root: bisection with a secant acceleration step.
   * Requires a sign change over [lo, hi].
   */
  function brent(f: (t: number) => number, lo: number, hi: number): number {
    let fa = f(lo);
    let fb = f(hi);
    if (fa === 0) return lo;
    if (fb === 0) return hi;
    if (fa * fb > 0) {
      fail(
        "no-solution",
        "root: f has the same sign at both bracket ends.",
        "Pick a and b so f(a) and f(b) have opposite signs.",
      );
    }
    let a = lo;
    let b = hi;
    for (let i = 0; i < MAX_ITER; i += 1) {
      // Secant candidate, falling back to bisection when it leaves the bracket.
      let m = b - (fb * (b - a)) / (fb - fa);
      if (!Number.isFinite(m) || m <= Math.min(a, b) || m >= Math.max(a, b)) m = (a + b) / 2;
      const fm = f(m);
      const scale = Math.max(1, Math.abs(m));
      if (Math.abs(fm) < TOL || Math.abs(b - a) < TOL * scale) return m;
      if (fa * fm < 0) {
        b = m;
        fb = fm;
      } else {
        a = m;
        fa = fm;
      }
    }
    fail("no-solution", "root didn't converge.", "Tighten the bracket, or check that f crosses zero smoothly.");
  }

  /** Secant iteration from a guess (Mathcad's 2-argument root). */
  function secant(f: (t: number) => number, guess: number): number {
    let x0 = guess;
    let x1 = guess === 0 ? 1e-4 : guess * (1 + 1e-4);
    let f0 = f(x0);
    let f1 = f(x1);
    for (let i = 0; i < MAX_ITER; i += 1) {
      if (Math.abs(f1) < TOL) return x1;
      const denom = f1 - f0;
      const step = denom === 0 ? (x1 - x0) * 0.5 : (f1 * (x1 - x0)) / denom;
      x0 = x1;
      f0 = f1;
      x1 = x1 - step;
      if (!Number.isFinite(x1)) break;
      f1 = f(x1);
      if (Math.abs(x1 - x0) < TOL * Math.max(1, Math.abs(x1))) return x1;
    }
    fail(
      "no-solution",
      "root didn't converge from this guess.",
      "Start from a guess nearer the crossing, or use root(f(x), x, a, b) with a bracket.",
    );
  }

  /**
   * All roots of the polynomial v[1] + v[2]·x + v[3]·x² + … (Mathcad's ascending
   * coefficient order) via the companion matrix. Coefficients must be unitless.
   */
  const polyroots = (v: unknown): unknown => {
    const arr = (math.isMatrix(v) ? (v as { toArray(): unknown[] }).toArray() : v) as unknown[];
    if (!Array.isArray(arr) || arr.length < 2) {
      fail("domain", "polyroots needs a vector of at least two coefficients.", "Pass [a0, a1, …] in ascending powers of x.");
    }
    if (arr.some((c) => isUnitLike(c))) {
      fail("unit-mismatch", "polyroots coefficients must be unitless.", "Divide the polynomial through by its units first.");
    }
    const coeffs = arr.map((c) => {
      const n = magnitude(c);
      if (!Number.isFinite(n)) fail("domain", "polyroots: every coefficient must be a number.", "Check the coefficient vector.");
      return n;
    });
    // Trim (near-)zero leading coefficients so the degree is honest.
    let n = coeffs.length - 1;
    const scale = Math.max(...coeffs.map((c) => Math.abs(c)), 1);
    while (n > 0 && Math.abs(coeffs[n]) < 1e-14 * scale) n -= 1;
    if (n === 0) {
      fail("domain", "polyroots: the polynomial is a constant.", "Provide a non-zero higher-order coefficient.");
    }
    if (n === 1) return math.matrix([-coeffs[0] / coeffs[1]]);

    // Companion matrix of the monic polynomial.
    const C: number[][] = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => {
        if (j === n - 1) return -coeffs[i] / coeffs[n];
        return i === j + 1 ? 1 : 0;
      }),
    );
    const raw = math.eigs(C).values;
    const values = (Array.isArray(raw) ? raw : math.flatten(raw).toArray()) as unknown[];
    // Deterministic order: ascending real part, then imaginary part.
    const parts = values.map((z) => ({
      z,
      re: typeof z === "number" ? z : (z as { re: number }).re,
      im: typeof z === "number" ? 0 : (z as { im: number }).im,
    }));
    parts.sort((p, q) => (p.re === q.re ? p.im - q.im : p.re - q.re));
    return math.matrix(parts.map((p) => p.z) as number[]);
  };

  return { root, polyroots };
}
