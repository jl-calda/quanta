/**
 * Smoothing — Mathcad Prime's ksmooth / medsmooth / supsmooth. PURE and
 * SYNCHRONOUS; returns a smoothed y-vector aligned with the input.
 *
 * `supsmooth` is a fixed-span (30%) locally weighted LINEAR smoother — a
 * documented approximation of Friedman's variable-span super-smoother (the
 * cross-validated span selection is not worth its complexity here; noted in
 * the catalog).
 */
import type { MathJsInstance, Unit } from "mathjs";
import { fail, isUnitLike, toNumber } from "./shared";

type Fn = (...args: unknown[]) => unknown;

export function makeSmoothingFunctions(math: MathJsInstance): Record<string, Fn> {
  const toArr = (v: unknown): unknown[] => {
    if (math.isMatrix(v)) return (v as { toArray(): unknown[] }).toArray();
    if (Array.isArray(v)) return v;
    return [v];
  };

  const numVector = (v: unknown, fn: string): { values: number[]; unit: Unit | null } => {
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
    return { values, unit };
  };

  const attachAll = (v: number[], unit: Unit | null): unknown =>
    math.matrix((unit ? v.map((n) => math.multiply(n, unit)) : v) as number[]);

  const alignedPair = (vx: unknown, vy: unknown, fn: string) => {
    const x = numVector(vx, fn);
    const y = numVector(vy, fn);
    if (x.values.length !== y.values.length) {
      fail("domain", `${fn}: vx and vy have different lengths.`, "Give one y for each x.");
    }
    if (x.values.length < 3) fail("domain", `${fn} needs at least three points.`, "Provide more data.");
    return { xs: x.values, ys: y.values, unitY: y.unit };
  };

  /** Gaussian-kernel smoother with bandwidth b (in x units). */
  const ksmooth = (vx: unknown, vy: unknown, b: unknown): unknown => {
    const { xs, ys, unitY } = alignedPair(vx, vy, "ksmooth");
    const bw = toNumber(b, "ksmooth", "bandwidth");
    if (!(bw > 0)) fail("domain", "ksmooth: the bandwidth must be positive.", "Use a bandwidth in the x-data's scale.");
    const out = xs.map((x0) => {
      let sw = 0;
      let swy = 0;
      for (let i = 0; i < xs.length; i += 1) {
        const w = Math.exp(-0.5 * ((xs[i] - x0) / bw) ** 2);
        sw += w;
        swy += w * ys[i];
      }
      return swy / sw;
    });
    return attachAll(out, unitY);
  };

  /** Running median of odd window n (ends keep the original values, Mathcad-style). */
  const medsmooth = (vy: unknown, n: unknown): unknown => {
    const { values: ys, unit } = numVector(vy, "medsmooth");
    const w = Math.trunc(toNumber(n, "medsmooth", "window"));
    if (w < 3 || w % 2 === 0) fail("domain", "medsmooth needs an odd window of 3 or more.", "Use a window like 3, 5, or 7.");
    if (ys.length < w) fail("domain", "medsmooth: the window is longer than the data.", "Shorten the window.");
    const half = (w - 1) / 2;
    const out = ys.map((y, i) => {
      if (i < half || i >= ys.length - half) return y;
      const win = ys.slice(i - half, i + half + 1).sort((a, b) => a - b);
      return win[half];
    });
    return attachAll(out, unit);
  };

  /** Fixed-span (30%) locally weighted linear smoother (see module note). */
  const supsmooth = (vx: unknown, vy: unknown): unknown => {
    const { xs, ys, unitY } = alignedPair(vx, vy, "supsmooth");
    const n = xs.length;
    const m = Math.max(3, Math.ceil(0.3 * n));
    const out = xs.map((x0) => {
      const order = xs.map((_, i) => i).sort((p, q) => Math.abs(xs[p] - x0) - Math.abs(xs[q] - x0)).slice(0, m);
      const dmax = Math.max(...order.map((i) => Math.abs(xs[i] - x0))) || 1;
      let sw = 0;
      let swx = 0;
      let swy = 0;
      let swxx = 0;
      let swxy = 0;
      for (const i of order) {
        const w = (1 - (Math.abs(xs[i] - x0) / dmax) ** 3) ** 3 || 1e-9;
        sw += w;
        swx += w * xs[i];
        swy += w * ys[i];
        swxx += w * xs[i] * xs[i];
        swxy += w * xs[i] * ys[i];
      }
      const denom = sw * swxx - swx * swx;
      if (Math.abs(denom) < 1e-300) return swy / sw;
      const b = (sw * swxy - swx * swy) / denom;
      return (swy - b * swx) / sw + b * x0;
    });
    return attachAll(out, unitY);
  };

  return { ksmooth, medsmooth, supsmooth };
}
