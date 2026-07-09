import { describe, expect, it } from "vitest";
import { evaluate } from "../evaluate";
import { math } from "../math";
import type { Unit } from "../math";

const val = (src: string): unknown => {
  const r = evaluate(src);
  expect(r.ok, r.ok ? "" : r.error.message).toBe(true);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

const nums = (v: unknown): number[] => ((v as { toArray(): unknown[] }).toArray() as unknown[]).flat().map(Number);

describe("linear fits (unit-aware)", () => {
  it("line / slope / intercept recover an exact line, units flowing", () => {
    // y = 2x + 1 in kN over m.
    expect(nums(val("line([1, 2, 3], [3, 5, 7])"))).toEqual([1, 2]);
    const s = val("slope([1 m, 2 m, 3 m], [3 kN, 5 kN, 7 kN])") as Unit;
    expect(s.toNumber("kN/m")).toBeCloseTo(2, 10);
    const i = val("intercept([1 m, 2 m, 3 m], [3 kN, 5 kN, 7 kN])") as Unit;
    expect(i.toNumber("kN")).toBeCloseTo(1, 10);
  });

  it("stderr is zero on an exact fit and positive with noise", () => {
    expect(Number(val("stderr([1, 2, 3], [3, 5, 7])"))).toBeCloseTo(0, 10);
    expect(Number(val("stderr([1, 2, 3, 4], [3, 5.5, 6.5, 9])"))).toBeGreaterThan(0);
  });

  it("medfit resists an outlier that drags the least-squares line", () => {
    // Perfect y = x data with one wild outlier.
    const fit = nums(val("medfit([1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 5, 6, 7, 8, 90])"));
    expect(fit[1]).toBeCloseTo(1, 6); // slope stays 1
  });
});

describe("linfit / genfit", () => {
  it("linfit recovers coefficients over a custom basis", () => {
    const sheet = ["F(t) = [1, t, t^2]", "c = linfit([0, 1, 2, 3], [1, 3, 9, 19], F)"];
    // y = 1 + 0x + 2x²  →  c = [1, 0, 2]
    const scope: Record<string, unknown> = {};
    for (const src of sheet) math.evaluate(src, scope);
    const c = nums(scope.c);
    expect(c[0]).toBeCloseTo(1, 8);
    expect(c[1]).toBeCloseTo(0, 8);
    expect(c[2]).toBeCloseTo(2, 8);
  });

  it("genfit recovers nonlinear parameters from a guess", () => {
    // y = 3·e^(0.5x): sample it, fit F(x, u) = u[1]·e^(u[2]·x).
    const scope: Record<string, unknown> = {};
    math.evaluate("F(x, u) = u[1] * exp(u[2] * x)", scope);
    const xs = [0, 0.5, 1, 1.5, 2];
    const ys = xs.map((x) => 3 * Math.exp(0.5 * x));
    scope.vx = xs;
    scope.vy = ys;
    const c = nums(math.evaluate("genfit(vx, vy, [1, 1], F)", scope));
    expect(c[0]).toBeCloseTo(3, 6);
    expect(c[1]).toBeCloseTo(0.5, 6);
  });

  it("expfit recovers a + b + c exponential model", () => {
    const xs = [0, 0.5, 1, 1.5, 2, 2.5];
    const ys = xs.map((x) => 2 * Math.exp(0.8 * x) + 1);
    const scope: Record<string, unknown> = { vx: xs, vy: ys };
    const c = nums(math.evaluate("expfit(vx, vy, [1, 0.5, 0])", scope));
    expect(c[0]).toBeCloseTo(2, 5);
    expect(c[1]).toBeCloseTo(0.8, 5);
    expect(c[2]).toBeCloseTo(1, 4);
  });
});

describe("regress / splines / loess through 4-arg interp", () => {
  it("regress + interp reproduce a polynomial exactly", () => {
    // y = x² − 2x + 3 sampled at 5 points; degree-2 regression is exact.
    const src = "interp(regress([0, 1, 2, 3, 4], [3, 2, 3, 6, 11], 2), [0, 1, 2, 3, 4], [3, 2, 3, 6, 11], 2.5)";
    expect(Number(val(src))).toBeCloseTo(2.5 ** 2 - 2 * 2.5 + 3, 8);
  });

  it("cspline + interp hit the nodes exactly and stay smooth between", () => {
    const nodes = "([0, 1, 2, 3], [0, 1, 8, 27])"; // y = x³ sampled
    expect(Number(val(`interp(cspline${nodes}, [0, 1, 2, 3], [0, 1, 8, 27], 2)`))).toBeCloseTo(8, 10);
    // Cubic-end (not-a-knot) spline of x³ IS x³ — exact between nodes.
    expect(Number(val(`interp(cspline${nodes}, [0, 1, 2, 3], [0, 1, 8, 27], 1.5)`))).toBeCloseTo(3.375, 9);
  });

  it("lspline of a straight line is exact everywhere (natural ends)", () => {
    const src = (x: number) => `interp(lspline([0, 1, 2, 3], [1, 3, 5, 7]), [0, 1, 2, 3], [1, 3, 5, 7], ${x})`;
    expect(Number(val(src(0.25)))).toBeCloseTo(1.5, 10);
    expect(Number(val(src(2.9)))).toBeCloseTo(6.8, 10);
  });

  it("loess + interp track a noiseless linear trend", () => {
    const src = "interp(loess([0, 1, 2, 3, 4, 5], [0, 2, 4, 6, 8, 10], 0.6), [0,1,2,3,4,5], [0,2,4,6,8,10], 2.5)";
    expect(Number(val(src))).toBeCloseTo(5, 8);
  });

  it("3-arg interp still does piecewise-linear lookup", () => {
    expect(Number(val("interp([10, 20], [1, 2], 15)"))).toBeCloseTo(1.5, 10);
  });
});

describe("smoothing", () => {
  it("ksmooth flattens noise but preserves a constant signal exactly", () => {
    expect(nums(val("ksmooth([1, 2, 3, 4], [5, 5, 5, 5], 1)"))).toEqual([5, 5, 5, 5]);
  });

  it("medsmooth removes a single spike", () => {
    const out = nums(val("medsmooth([1, 1, 9, 1, 1], 3)"));
    expect(out[2]).toBe(1);
  });

  it("supsmooth follows a linear trend", () => {
    const out = nums(val("supsmooth([0, 1, 2, 3, 4, 5], [0, 2, 4, 6, 8, 10])"));
    out.forEach((y, i) => expect(y).toBeCloseTo(2 * i, 6));
  });
});

describe("Fourier family", () => {
  it("fft/ifft round-trip a real 2ⁿ signal (1/√N symmetric)", () => {
    const signal = "[1, 2, 3, 4, 3, 2, 1, 0]";
    const back = nums(val(`ifft(fft(${signal}))`));
    [1, 2, 3, 4, 3, 2, 1, 0].forEach((v, i) => expect(back[i]).toBeCloseTo(v, 9));
  });

  it("FFT/IFFT round-trip with the 1/N convention", () => {
    const back = nums(val("IFFT(FFT([2, 0, -2, 0]))"));
    [2, 0, -2, 0].forEach((v, i) => expect(back[i]).toBeCloseTo(v, 9));
  });

  it("fft's DC term is the scaled mean; Parseval holds", () => {
    // fft([1,1,1,1]) = [4/√4, 0, 0] → DC = 2.
    const spec = val("fft([1, 1, 1, 1])") as { toArray(): unknown[] };
    const dc = spec.toArray()[0] as { re?: number };
    expect(Number(dc.re ?? dc)).toBeCloseTo(2, 10);
    // Parseval (1/√N convention): Σ|v|² = |c₀|² + 2Σ|c_j|² + |c_{N/2}|².
    const energy = Number(val("abs(fft([1, 2, 3, 4])[1])^2 + 2*abs(fft([1, 2, 3, 4])[2])^2 + abs(fft([1, 2, 3, 4])[3])^2"));
    expect(energy).toBeCloseTo(1 + 4 + 9 + 16, 8);
  });

  it("cfft handles arbitrary lengths and icfft inverts it", () => {
    const back = val("icfft(cfft([1, 2, 3]))") as { toArray(): unknown[] };
    const re = back.toArray().map((z) => Number((z as { re?: number }).re ?? z));
    [1, 2, 3].forEach((v, i) => expect(re[i]).toBeCloseTo(v, 9));
  });

  it("rejects non-2ⁿ real input with a fix hint", () => {
    const r = evaluate("fft([1, 2, 3])");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.fixHint).toContain("cfft");
  });
});
