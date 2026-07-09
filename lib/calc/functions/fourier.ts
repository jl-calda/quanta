/**
 * Fourier transforms — Mathcad Prime's four convention pairs, wrapped over the
 * captured mathjs FFT (an unnormalized complex DFT with the e^(−2πi jk/N)
 * forward kernel). PURE and SYNCHRONOUS; dimensionless data.
 *
 *   fft(v) / ifft(c)    real v, length 2^m ≥ 2, symmetric 1/√N normalization;
 *                       fft returns the N/2+1 non-redundant coefficients.
 *   FFT(v) / IFFT(c)    same shapes, EE normalization (1/N forward, 1 inverse).
 *   cfft(v) / icfft(c)  complex v, any length ≥ 2, 1/√N symmetric.
 *   CFFT(v) / ICFFT(c)  complex v, any length ≥ 2, 1/N forward.
 *
 * The naming-policy "Mathcad name wins" override applies: mathjs's raw
 * `fft`/`ifft` are captured before registration and used as the kernels.
 */
import type { Complex, MathJsInstance } from "mathjs";
import { fail, isUnitLike } from "./shared";

type Fn = (...args: unknown[]) => unknown;

export function makeFourierFunctions(math: MathJsInstance): Record<string, Fn> {
  // Captured BEFORE registerLibraryFunctions overrides the names.
  const rawFft = math.fft.bind(math);
  const rawIfft = math.ifft.bind(math);

  const toArr = (v: unknown, fn: string): unknown[] => {
    const arr = math.isMatrix(v) ? (v as { toArray(): unknown[] }).toArray() : v;
    if (!Array.isArray(arr) || arr.length < 2) {
      fail("domain", `${fn} needs a vector of at least two values.`, "Pass the sampled signal as a vector.");
    }
    if (arr.flat().some((e) => isUnitLike(e))) {
      fail("unit-mismatch", `${fn} works on plain numbers.`, "Divide the signal by its units first.");
    }
    return arr.flat();
  };

  const requirePow2 = (n: number, fn: string): void => {
    if ((n & (n - 1)) !== 0) {
      fail("domain", `${fn} needs 2ⁿ data points (got ${n}).`, "Pad or trim the signal to a power of two, or use cfft.");
    }
  };

  const requireReal = (v: unknown[], fn: string): number[] =>
    v.map((e) => {
      if (typeof e === "number") return e;
      if (math.isComplex(e) && (e as Complex).im === 0) return (e as Complex).re;
      fail("domain", `${fn} needs real data.`, "Use cfft for a complex signal.");
    });

  const scale = (v: unknown[], s: number): unknown[] =>
    v.map((z) => math.multiply(z as Complex, s));

  /** Rebuild the full Hermitian spectrum from the N/2+1 half kept by fft/FFT. */
  const fullFromHalf = (half: unknown[], fn: string): unknown[] => {
    const m = half.length;
    const n = 2 * (m - 1);
    if (m < 2 || (n & (n - 1)) !== 0) {
      fail("domain", `${fn}: the coefficient vector isn't an fft result.`, "Pass the vector fft or FFT returned.");
    }
    const full: unknown[] = [...half];
    // full[j] = conj(full[n − j]) for the redundant upper half, in ascending j.
    for (let j = n / 2 + 1; j < n; j += 1) full.push(math.conj(half[n - j] as Complex));
    return full;
  };

  /* symmetric 1/√N pair (fft / ifft), real 2ⁿ input */
  const fft = (v: unknown): unknown => {
    const data = requireReal(toArr(v, "fft"), "fft");
    requirePow2(data.length, "fft");
    const spec = rawFft(data) as unknown[];
    return math.matrix(scale(spec.slice(0, data.length / 2 + 1), 1 / Math.sqrt(data.length)) as number[]);
  };
  const ifft = (c: unknown): unknown => {
    const full = fullFromHalf(toArr(c, "ifft"), "ifft");
    const out = rawIfft(scale(full, Math.sqrt(full.length)) as number[]) as unknown[];
    return math.matrix(out.map((z) => (math.isComplex(z) ? (z as Complex).re : (z as number))) as number[]);
  };

  /* EE 1/N pair (FFT / IFFT), real 2ⁿ input */
  const FFT = (v: unknown): unknown => {
    const data = requireReal(toArr(v, "FFT"), "FFT");
    requirePow2(data.length, "FFT");
    const spec = rawFft(data) as unknown[];
    return math.matrix(scale(spec.slice(0, data.length / 2 + 1), 1 / data.length) as number[]);
  };
  const IFFT = (c: unknown): unknown => {
    const full = fullFromHalf(toArr(c, "IFFT"), "IFFT");
    const out = rawIfft(scale(full, full.length) as number[]) as unknown[];
    return math.matrix(out.map((z) => (math.isComplex(z) ? (z as Complex).re : (z as number))) as number[]);
  };

  /* complex pairs, any length */
  const cfft = (v: unknown): unknown => {
    const data = toArr(v, "cfft");
    return math.matrix(scale(rawFft(data as number[]) as unknown[], 1 / Math.sqrt(data.length)) as number[]);
  };
  const icfft = (c: unknown): unknown => {
    const data = toArr(c, "icfft");
    return math.matrix(rawIfft(scale(data, Math.sqrt(data.length)) as number[]) as unknown as number[]);
  };
  const CFFT = (v: unknown): unknown => {
    const data = toArr(v, "CFFT");
    return math.matrix(scale(rawFft(data as number[]) as unknown[], 1 / data.length) as number[]);
  };
  const ICFFT = (c: unknown): unknown => {
    const data = toArr(c, "ICFFT");
    return math.matrix(rawIfft(scale(data, data.length) as number[]) as unknown as number[]);
  };

  return { fft, ifft, FFT, IFFT, cfft, icfft, CFFT, ICFFT };
}
