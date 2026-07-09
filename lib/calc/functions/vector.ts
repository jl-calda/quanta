/**
 * Vector & matrix family — Mathcad Prime's structural and numeric matrix
 * utilities (Coverage Matrix "Linear algebra"). PURE and SYNCHRONOUS.
 *
 * Structural ops (rows/cols/length/last, augment/stack/submatrix, reverse,
 * csort/rsort) shuffle elements without arithmetic, so Units pass straight
 * through. Numeric ops (rank, norms, geninv, svds/svd, cholesky, genvals)
 * strip one consistent element unit → compute → reattach, like matrix.ts.
 * Coordinate transforms keep the length unit and treat angles as radians.
 *
 * Mathcad-primary names per the naming policy (DECISIONS.md); nothing here
 * overrides a mathjs builtin (`tr` wraps `trace`, `geninv` wraps `pinv`).
 */
import type { MathJsInstance, MathType, Unit } from "mathjs";
import { fail, isUnitLike } from "./shared";

type Fn = (...args: unknown[]) => unknown;

export function makeVectorFunctions(math: MathJsInstance): Record<string, Fn> {
  /* ---------------- shared coercion ---------------- */

  /** Any matrix/array/vector → 2-D rows (a flat vector becomes an n×1 column, Mathcad-style). */
  const asRows = (value: unknown, fn: string): unknown[][] => {
    const arr = math.isMatrix(value) ? (value as { toArray(): unknown[] }).toArray() : value;
    if (!Array.isArray(arr) || arr.length === 0) {
      fail("domain", `${fn} needs a matrix or vector.`, "Pass a vector like [1, 2, 3] or a matrix.");
    }
    if (Array.isArray(arr[0])) {
      const rows = arr as unknown[][];
      const w = rows[0].length;
      if (rows.some((r) => !Array.isArray(r) || r.length !== w)) {
        fail("domain", `${fn}: the matrix rows have different lengths.`, "Make every row the same width.");
      }
      return rows;
    }
    return (arr as unknown[]).map((v) => [v]);
  };

  /** Flat element list of a vector (1-D, n×1, or 1×n). */
  const asVector = (value: unknown, fn: string): unknown[] => {
    const rows = asRows(value, fn);
    if (rows.every((r) => r.length === 1)) return rows.map((r) => r[0]);
    if (rows.length === 1) return rows[0];
    fail("domain", `${fn} needs a vector, not a matrix.`, "Pass a single row or column of values.");
  };

  /** True when the value is a matrix (2-D) rather than a vector. */
  const isTwoD = (value: unknown): boolean => {
    const arr = math.isMatrix(value) ? (value as { toArray(): unknown[] }).toArray() : value;
    return Array.isArray(arr) && Array.isArray(arr[0]);
  };

  /** The one consistent element unit of a flat list (null = all unitless). */
  const commonUnit = (elems: unknown[], fn: string): Unit | null => {
    let ref: Unit | null = null;
    let sawScalar = false;
    for (const e of elems) {
      if (math.isUnit(e)) {
        if (!ref) ref = math.unit((e as Unit).formatUnits());
        else if (!(e as Unit).equalBase(ref)) {
          fail("unit-mismatch", `${fn}: entries must share one unit.`, "Give every entry the same dimension, or none.");
        }
      } else {
        sawScalar = true;
      }
    }
    if (ref && sawScalar) {
      fail("unit-mismatch", `${fn}: entries mix units and plain numbers.`, "Give every entry the same dimension, or none.");
    }
    return ref;
  };

  /** Strip a consistent unit → `{ numeric, unit }`. */
  const numericRows = (value: unknown, fn: string): { numeric: number[][]; unit: Unit | null } => {
    const rows = asRows(value, fn);
    const unit = commonUnit(rows.flat(), fn);
    const numeric = unit
      ? rows.map((r) => r.map((x) => (x as Unit).toNumber(unit.formatUnits())))
      : (rows as number[][]);
    return { numeric, unit };
  };

  /** Magnitude for ordering — Units compare in SI base so mixed prefixes sort right. */
  const orderKey = (v: unknown): number | string => {
    if (typeof v === "string") return v;
    if (isUnitLike(v)) {
      const si = (v as unknown as { toSI(): { toNumber(): number } }).toSI();
      return si.toNumber();
    }
    if (typeof v === "boolean") return v ? 1 : 0;
    return Number(v);
  };

  const cmp = (a: unknown, b: unknown): number => {
    const ka = orderKey(a);
    const kb = orderKey(b);
    if (typeof ka === "string" || typeof kb === "string") {
      const sa = String(ka);
      const sb = String(kb);
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    }
    return ka - kb;
  };

  const requireIndex = (i: unknown, length: number, fn: string, what: string): number => {
    const idx = Math.trunc(Number(i));
    if (!Number.isFinite(idx) || idx < 1 || idx > length) {
      fail("domain", `${fn}: ${what} ${String(i)} is out of range.`, `Use a ${what} between 1 and ${length}.`);
    }
    return idx - 1;
  };

  const toMatrix = (rows: unknown[]): unknown => math.matrix(rows as number[]);

  /* ---------------- structure queries ---------------- */

  const rows = (M: unknown): number => asRows(M, "rows").length;
  const cols = (M: unknown): number => asRows(M, "cols")[0].length;
  const length = (v: unknown): number => asVector(v, "length").length;
  const last = (v: unknown): unknown => {
    const vec = asVector(v, "last");
    return vec[vec.length - 1];
  };

  /* ---------------- assembly ---------------- */

  /** Side-by-side (same row count). Vectors join as columns. */
  const augment = (...Ms: unknown[]): unknown => {
    if (Ms.length < 2) fail("domain", "augment needs at least two matrices.", "Write augment(A, B).");
    const all = Ms.map((M) => asRows(M, "augment"));
    const h = all[0].length;
    if (all.some((m) => m.length !== h)) {
      fail("domain", "augment: the matrices have different row counts.", "Give every argument the same number of rows.");
    }
    return toMatrix(all[0].map((_, r) => all.flatMap((m) => m[r])));
  };

  /** On top of each other (same column count). Vectors stack as columns end-to-end. */
  const stack = (...Ms: unknown[]): unknown => {
    if (Ms.length < 2) fail("domain", "stack needs at least two matrices.", "Write stack(A, B).");
    const all = Ms.map((M) => asRows(M, "stack"));
    const w = all[0][0].length;
    if (all.some((m) => m[0].length !== w)) {
      fail("domain", "stack: the matrices have different column counts.", "Give every argument the same number of columns.");
    }
    const out = all.flat();
    // Two columns stacked stay a column vector.
    return w === 1 ? toMatrix(out.map((r) => r[0])) : toMatrix(out);
  };

  /** Rows ir..jr and columns ic..jc (1-based, inclusive). */
  const submatrix = (M: unknown, ir: unknown, jr: unknown, ic: unknown, jc: unknown): unknown => {
    const m = asRows(M, "submatrix");
    const r0 = requireIndex(ir, m.length, "submatrix", "row");
    const r1 = requireIndex(jr, m.length, "submatrix", "row");
    const c0 = requireIndex(ic, m[0].length, "submatrix", "column");
    const c1 = requireIndex(jc, m[0].length, "submatrix", "column");
    if (r1 < r0 || c1 < c0) {
      fail("domain", "submatrix: the end index is before the start.", "Order the bounds as submatrix(A, top, bottom, left, right).");
    }
    const out = m.slice(r0, r1 + 1).map((r) => r.slice(c0, c1 + 1));
    return out.every((r) => r.length === 1) ? toMatrix(out.map((r) => r[0])) : toMatrix(out);
  };

  /* ---------------- ordering ---------------- */

  // Captured before registration overrides it — the delegate for the builtin's
  // richer forms (custom comparator, matrix + direction).
  const mjsSort = math.sort.bind(math);

  /**
   * Vector ascending, unit-aware (SI-base ordering so 200 cm sorts after 1 m);
   * any extra argument or non-vector input falls through to mathjs's sort.
   */
  const sortVec = (...args: unknown[]): unknown => {
    const [v, ...rest] = args;
    if (rest.length > 0 || isTwoD(v)) {
      return mjsSort(v as Parameters<typeof math.sort>[0], ...(rest as [Parameters<typeof math.sort>[1]]));
    }
    return toMatrix([...asVector(v, "sort")].sort(cmp));
  };

  /** Rows reordered so column j (1-based) ascends. */
  const csort = (M: unknown, j: unknown): unknown => {
    const m = asRows(M, "csort");
    const c = requireIndex(j, m[0].length, "csort", "column");
    return toMatrix([...m].sort((a, b) => cmp(a[c], b[c])));
  };

  /** Columns reordered so row i (1-based) ascends. */
  const rsort = (M: unknown, i: unknown): unknown => {
    const m = asRows(M, "rsort");
    const r = requireIndex(i, m.length, "rsort", "row");
    const order = m[r].map((_, c) => c).sort((a, b) => cmp(m[r][a], m[r][b]));
    return toMatrix(m.map((row) => order.map((c) => row[c])));
  };

  /** Vector elements (or matrix rows) in reverse order. */
  const reverse = (M: unknown): unknown => {
    if (isTwoD(M)) return toMatrix([...asRows(M, "reverse")].reverse());
    return toMatrix([...asVector(M, "reverse")].reverse());
  };

  /* ---------------- numeric linear algebra ---------------- */

  /** Singular values (descending) via one-sided Jacobi — dependency-free. */
  function singularValues(A: number[][]): { sv: number[]; U: number[][]; V: number[][] } {
    // Work on B = Aᵀ if wide, so columns ≥ rows never break the sweep.
    const m = A.length;
    const n = A[0].length;
    const wide = n > m;
    const W = wide ? transpose(A) : A.map((r) => [...r]);
    const rowsW = W.length;
    const colsW = W[0].length;
    const V: number[][] = identity(colsW);

    const colDot = (X: number[][], i: number, j: number): number => {
      let s = 0;
      for (let k = 0; k < X.length; k += 1) s += X[k][i] * X[k][j];
      return s;
    };

    for (let sweep = 0; sweep < 60; sweep += 1) {
      let off = 0;
      for (let p = 0; p < colsW - 1; p += 1) {
        for (let q = p + 1; q < colsW; q += 1) {
          const app = colDot(W, p, p);
          const aqq = colDot(W, q, q);
          const apq = colDot(W, p, q);
          off = Math.max(off, Math.abs(apq) / Math.sqrt(app * aqq + Number.MIN_VALUE));
          if (Math.abs(apq) < 1e-15 * Math.sqrt(app * aqq)) continue;
          const tau = (aqq - app) / (2 * apq);
          const t = Math.sign(tau) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
          const c = 1 / Math.sqrt(1 + t * t);
          const s = c * t;
          for (let k = 0; k < rowsW; k += 1) {
            const wp = W[k][p];
            const wq = W[k][q];
            W[k][p] = c * wp - s * wq;
            W[k][q] = s * wp + c * wq;
          }
          for (let k = 0; k < colsW; k += 1) {
            const vp = V[k][p];
            const vq = V[k][q];
            V[k][p] = c * vp - s * vq;
            V[k][q] = s * vp + c * vq;
          }
        }
      }
      if (off < 1e-14) break;
    }

    const sv = Array.from({ length: colsW }, (_, j) => Math.sqrt(Math.max(0, colDot(W, j, j))));
    // U columns = normalized W columns (zero-safe).
    const U = W.map((r) => r.map((x, j) => (sv[j] > 1e-300 ? x / sv[j] : 0)));
    // Descending order.
    const order = sv.map((_, j) => j).sort((a, b) => sv[b] - sv[a]);
    const svS = order.map((j) => sv[j]);
    const Us = U.map((r) => order.map((j) => r[j]));
    const Vs = V.map((r) => order.map((j) => r[j]));
    return wide ? { sv: svS, U: Vs, V: Us } : { sv: svS, U: Us, V: Vs };
  }

  const transpose = (A: number[][]): number[][] =>
    A[0].map((_, j) => A.map((r) => r[j]));
  const identity = (n: number): number[][] =>
    Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));

  /** Vector of singular values, descending; carries the matrix's unit. */
  const svds = (M: unknown): unknown => {
    const { numeric, unit } = numericRows(M, "svds");
    const { sv } = singularValues(numeric);
    return toMatrix(unit ? sv.map((s) => math.multiply(s, unit)) : sv);
  };

  /**
   * Mathcad's stacked SVD: an (m+n)×r matrix [U; V] with A = U·diag(svds(A))·Vᵀ.
   * Unitless factors — the unit lives entirely in svds(A).
   */
  const svd = (M: unknown): unknown => {
    const { numeric } = numericRows(M, "svd");
    const { U, V } = singularValues(numeric);
    return toMatrix([...U, ...V]);
  };

  /** Rank = singular values above a size-relative tolerance. */
  const rank = (M: unknown): number => {
    const { numeric } = numericRows(M, "rank");
    const { sv } = singularValues(numeric);
    const tol = Math.max(numeric.length, numeric[0].length) * (sv[0] ?? 0) * 1e-12;
    return sv.filter((s) => s > tol).length;
  };

  /** Trace — diagonal sum via math.add, so Units flow (mathjs's trace rejects them). */
  const tr = (M: unknown): unknown => {
    const m = asRows(M, "tr");
    if (m[0].length !== m.length) fail("domain", "tr needs a square matrix.", "Check that rows and columns match.");
    let s = m[0][0];
    for (let i = 1; i < m.length; i += 1) s = math.add(s as MathType, m[i][i] as MathType);
    return s;
  };

  /** Moore–Penrose pseudoinverse; unit inverts (like inv). */
  const geninv = (M: unknown): unknown => {
    const { numeric, unit } = numericRows(M, "geninv");
    const P = math.pinv(numeric) as number[][];
    if (!unit) return toMatrix(P);
    const inv = math.divide(1, unit) as MathType;
    return toMatrix(P.map((r) => r.map((x) => math.multiply(x, inv))));
  };

  const normOf = (M: unknown, p: number | "fro", fn: string): unknown => {
    const { numeric, unit } = numericRows(M, fn);
    const flat = !isTwoD(M);
    let n: number;
    if (flat) {
      const v = numeric.map((r) => r[0]);
      n =
        p === 1
          ? v.reduce((s, x) => s + Math.abs(x), 0)
          : p === Infinity
            ? Math.max(...v.map((x) => Math.abs(x)))
            : Math.hypot(...v);
    } else if (p === 1) {
      n = Math.max(...numeric[0].map((_, j) => numeric.reduce((s, r) => s + Math.abs(r[j]), 0)));
    } else if (p === Infinity) {
      n = Math.max(...numeric.map((r) => r.reduce((s, x) => s + Math.abs(x), 0)));
    } else if (p === "fro") {
      n = Math.hypot(...numeric.flat());
    } else {
      n = singularValues(numeric).sv[0] ?? 0;
    }
    return unit ? math.multiply(n, unit) : n;
  };

  const norm1 = (M: unknown): unknown => normOf(M, 1, "norm1");
  const norm2 = (M: unknown): unknown => normOf(M, 2, "norm2");
  const norme = (M: unknown): unknown => normOf(M, "fro", "norme");
  const normi = (M: unknown): unknown => normOf(M, Infinity, "normi");

  /** Lower-triangular L with L·Lᵀ = A (symmetric positive definite A). */
  const cholesky = (M: unknown): unknown => {
    const { numeric, unit } = numericRows(M, "cholesky");
    const n = numeric.length;
    if (numeric[0].length !== n) fail("domain", "cholesky needs a square matrix.", "Pass a symmetric positive-definite matrix.");
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const scale = Math.max(1, Math.abs(numeric[i][j]), Math.abs(numeric[j][i]));
        if (Math.abs(numeric[i][j] - numeric[j][i]) > 1e-10 * scale) {
          fail("domain", "cholesky needs a symmetric matrix.", "Make A equal to its transpose.");
        }
      }
    }
    const L: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j <= i; j += 1) {
        let s = numeric[i][j];
        for (let k = 0; k < j; k += 1) s -= L[i][k] * L[j][k];
        if (i === j) {
          if (s <= 0) {
            fail("domain", "cholesky: the matrix is not positive definite.", "Check the matrix — every pivot must be positive.");
          }
          L[i][j] = Math.sqrt(s);
        } else {
          L[i][j] = s / L[j][j];
        }
      }
    }
    if (!unit) return toMatrix(L);
    const half = math.sqrt(unit) as MathType;
    return toMatrix(L.map((r) => r.map((x) => math.multiply(x, half))));
  };

  /** Generalized eigenvalues λ of A·x = λ·B·x (unitless matrices). */
  const genvals = (A: unknown, B: unknown): unknown => {
    const a = numericRows(A, "genvals");
    const b = numericRows(B, "genvals");
    if (a.unit || b.unit) fail("unit-mismatch", "genvals needs unitless matrices.", "Strip the units with UnitsOf first.");
    const n = a.numeric.length;
    if (a.numeric[0].length !== n || b.numeric.length !== n || b.numeric[0].length !== n) {
      fail("domain", "genvals needs two square matrices of the same size.", "Check the dimensions of A and B.");
    }
    let inv: unknown;
    try {
      inv = math.inv(b.numeric);
    } catch {
      fail("singular", "genvals: B is singular.", "Use a non-singular B, or rescale the problem.");
    }
    const C = math.multiply(inv as number[][], a.numeric) as number[][];
    const raw = math.eigs(C).values;
    const values = (Array.isArray(raw) ? raw : math.flatten(raw).toArray()) as unknown[];
    return toMatrix(values);
  };

  /* ---------------- coordinate transforms (angles in radians) ---------------- */

  const xyMag = (v: unknown, fn: string): { n: number; unit: Unit | null } => {
    if (math.isUnit(v)) {
      const u = math.unit((v as Unit).formatUnits());
      return { n: (v as Unit).toNumber(u.formatUnits()), unit: u };
    }
    const n = Number(v);
    if (!Number.isFinite(n)) fail("domain", `${fn}: the coordinates must be numbers.`, "Pass numeric coordinates.");
    return { n, unit: null };
  };

  /** Two same-dimension coordinates → magnitudes in a common unit. */
  const pair = (a: unknown, b: unknown, fn: string): { x: number; y: number; unit: Unit | null } => {
    const pa = xyMag(a, fn);
    if (pa.unit) {
      if (!math.isUnit(b) || !(b as Unit).equalBase(pa.unit)) {
        fail("unit-mismatch", `${fn}: the coordinates must share one unit.`, "Give both coordinates the same dimension.");
      }
      return { x: pa.n, y: (b as Unit).toNumber(pa.unit.formatUnits()), unit: pa.unit };
    }
    const pb = xyMag(b, fn);
    if (pb.unit) fail("unit-mismatch", `${fn}: the coordinates must share one unit.`, "Give both coordinates the same dimension.");
    return { x: pa.n, y: pb.n, unit: null };
  };

  const withUnit = (n: number, unit: Unit | null): unknown => (unit ? math.multiply(n, unit) : n);
  const angleOf = (v: unknown, fn: string): number => {
    if (math.isUnit(v)) return (v as Unit).toNumber("rad");
    const n = Number(v);
    if (!Number.isFinite(n)) fail("domain", `${fn}: the angle must be a number (radians).`, "Pass an angle in radians, e.g. pi/4.");
    return n;
  };

  const xy2pol = (x: unknown, y: unknown): unknown => {
    const { x: a, y: b, unit } = pair(x, y, "xy2pol");
    return toMatrix([withUnit(Math.hypot(a, b), unit), Math.atan2(b, a)]);
  };
  const pol2xy = (r: unknown, theta: unknown): unknown => {
    const p = xyMag(r, "pol2xy");
    const t = angleOf(theta, "pol2xy");
    return toMatrix([withUnit(p.n * Math.cos(t), p.unit), withUnit(p.n * Math.sin(t), p.unit)]);
  };
  const cyl2xyz = (r: unknown, theta: unknown, z: unknown): unknown => {
    const p = xyMag(r, "cyl2xyz");
    const t = angleOf(theta, "cyl2xyz");
    const zz = p.unit ? pair(r, z, "cyl2xyz").y : xyMag(z, "cyl2xyz").n;
    return toMatrix([withUnit(p.n * Math.cos(t), p.unit), withUnit(p.n * Math.sin(t), p.unit), withUnit(zz, p.unit)]);
  };
  const xyz2cyl = (x: unknown, y: unknown, z: unknown): unknown => {
    const { x: a, y: b, unit } = pair(x, y, "xyz2cyl");
    const zz = unit ? pair(x, z, "xyz2cyl").y : xyMag(z, "xyz2cyl").n;
    return toMatrix([withUnit(Math.hypot(a, b), unit), Math.atan2(b, a), withUnit(zz, unit)]);
  };
  /** Spherical: θ = azimuth in the x-y plane, φ = polar angle from +z (Mathcad). */
  const sph2xyz = (r: unknown, theta: unknown, phi: unknown): unknown => {
    const p = xyMag(r, "sph2xyz");
    const t = angleOf(theta, "sph2xyz");
    const f = angleOf(phi, "sph2xyz");
    return toMatrix([
      withUnit(p.n * Math.sin(f) * Math.cos(t), p.unit),
      withUnit(p.n * Math.sin(f) * Math.sin(t), p.unit),
      withUnit(p.n * Math.cos(f), p.unit),
    ]);
  };
  const xyz2sph = (x: unknown, y: unknown, z: unknown): unknown => {
    const { x: a, y: b, unit } = pair(x, y, "xyz2sph");
    const c = unit ? pair(x, z, "xyz2sph").y : xyMag(z, "xyz2sph").n;
    const r = Math.hypot(a, b, c);
    return toMatrix([withUnit(r, unit), Math.atan2(b, a), r === 0 ? 0 : Math.acos(c / r)]);
  };

  return {
    rows,
    cols,
    length,
    last,
    augment,
    stack,
    submatrix,
    sort: sortVec,
    csort,
    rsort,
    reverse,
    rank,
    tr,
    geninv,
    svds,
    svd,
    norm1,
    norm2,
    norme,
    normi,
    cholesky,
    genvals,
    xy2pol,
    pol2xy,
    cyl2xyz,
    xyz2cyl,
    sph2xyz,
    xyz2sph,
  };
}
