/**
 * Nonlinear least squares — a compact, deterministic Levenberg–Marquardt for
 * CURVE FITTING (genfit/expfit/…, lib/calc/functions/fitting.ts). PURE and
 * SYNCHRONOUS; numeric-only (fits operate on magnitudes).
 *
 * Deliberately separate from solve.ts's solver backend: the solve block's LM
 * carries bounds/units/multistart machinery this doesn't need, and extracting
 * it would churn a battle-tested module — decision in DECISIONS.md.
 */

export interface LMResult {
  params: number[];
  converged: boolean;
  iterations: number;
  /** Root of the summed squared residuals at the solution. */
  residualNorm: number;
}

const MAX_ITER = 200;
const TOL = 1e-12;

/** Minimize ‖residuals(p)‖² from p0 by Levenberg–Marquardt (numeric Jacobian). */
export function lmFit(residuals: (p: number[]) => number[], p0: number[]): LMResult {
  let p = [...p0];
  let F = residuals(p);
  let cost = sumSq(F);
  let lambda = 1e-3;
  let iter = 0;
  for (; iter < MAX_ITER; iter += 1) {
    if (!F.every(Number.isFinite)) break;
    const J = jacobian(residuals, p, F);
    const JT = transpose(J);
    const A = matMul(JT, J);
    const g = matVec(JT, F);
    if (Math.max(...g.map(Math.abs)) < 1e-14) break; // gradient flat — done
    let improved = false;
    for (let tries = 0; tries < 16; tries += 1) {
      const damped = A.map((row, i) => row.map((v, j) => (i === j ? v + lambda * (v || 1) : v)));
      let dp: number[];
      try {
        dp = solveLinear(damped, g.map((v) => -v));
      } catch {
        lambda *= 4;
        continue;
      }
      const pn = p.map((v, i) => v + dp[i]);
      const Fn = residuals(pn);
      const costN = sumSq(Fn);
      if (Fn.every(Number.isFinite) && costN < cost) {
        const rel = (cost - costN) / (cost || 1);
        p = pn;
        F = Fn;
        cost = costN;
        lambda = Math.max(lambda * 0.5, 1e-12);
        improved = true;
        if (rel < TOL) return { params: p, converged: true, iterations: iter, residualNorm: Math.sqrt(cost) };
        break;
      }
      lambda *= 4;
      if (lambda > 1e12) break;
    }
    if (!improved) break;
  }
  return { params: p, converged: cost < Infinity, iterations: iter, residualNorm: Math.sqrt(cost) };
}

/** Forward-difference Jacobian of `residuals` at `p` (F = residuals(p) reused). */
function jacobian(residuals: (p: number[]) => number[], p: number[], F: number[]): number[][] {
  const J: number[][] = F.map(() => Array(p.length).fill(0));
  for (let j = 0; j < p.length; j += 1) {
    const h = 1e-7 * Math.max(1, Math.abs(p[j]));
    const pj = [...p];
    pj[j] += h;
    const Fj = residuals(pj);
    for (let i = 0; i < F.length; i += 1) J[i][j] = (Fj[i] - F[i]) / h;
  }
  return J;
}

/** Gaussian elimination with partial pivoting; throws on a singular system. */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-300) throw new Error("singular");
    [M[col], M[pivot]] = [M[pivot], M[col]];
    for (let r = col + 1; r < n; r += 1) {
      const f = M[r][col] / M[col][col];
      for (let c = col; c <= n; c += 1) M[r][c] -= f * M[col][c];
    }
  }
  const x = Array(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) {
    let s = M[r][n];
    for (let c = r + 1; c < n; c += 1) s -= M[r][c] * x[c];
    x[r] = s / M[r][r];
  }
  return x;
}

const sumSq = (v: number[]): number => v.reduce((s, x) => s + x * x, 0);
const transpose = (A: number[][]): number[][] => A[0].map((_, j) => A.map((r) => r[j]));
const matMul = (A: number[][], B: number[][]): number[][] =>
  A.map((row) => B[0].map((_, j) => row.reduce((s, v, k) => s + v * B[k][j], 0)));
const matVec = (A: number[][], v: number[]): number[] =>
  A.map((row) => row.reduce((s, x, k) => s + x * v[k], 0));
