import { describe, expect, it } from "vitest";
import { evaluate } from "../evaluate";
import type { Unit } from "../math";

const val = (src: string): unknown => {
  const r = evaluate(src);
  expect(r.ok, r.ok ? "" : r.error.message).toBe(true);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

const arr = (v: unknown): unknown[] => (v as { toArray(): unknown[] }).toArray();
const numArr = (v: unknown): number[] => arr(v).flat().map(Number);

describe("structure queries", () => {
  it("rows / cols / length / last", () => {
    expect(val("rows([[1, 2], [3, 4], [5, 6]])")).toBe(3);
    expect(val("cols([[1, 2], [3, 4], [5, 6]])")).toBe(2);
    expect(val("length([4, 5, 6, 7])")).toBe(4);
    expect(val("last([4, 5, 6, 7])")).toBe(7);
    expect((val("last([2 kN, 9 kN])") as Unit).toNumber("kN")).toBe(9);
  });
});

describe("assembly", () => {
  it("augment joins side by side; vectors become columns", () => {
    expect(arr(val("augment([[1, 2], [3, 4]], [[5], [6]])"))).toEqual([
      [1, 2, 5],
      [3, 4, 6],
    ]);
    expect(arr(val("augment([1, 2], [3, 4])"))).toEqual([
      [1, 3],
      [2, 4],
    ]);
  });

  it("stack joins on top; two columns stay a column", () => {
    expect(arr(val("stack([[1, 2]], [[3, 4]])"))).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(arr(val("stack([1, 2], [3, 4])"))).toEqual([1, 2, 3, 4]);
  });

  it("submatrix slices 1-based inclusive bounds", () => {
    expect(arr(val("submatrix([[1, 2, 3], [4, 5, 6], [7, 8, 9]], 2, 3, 1, 2)"))).toEqual([
      [4, 5],
      [7, 8],
    ]);
    // A single-column slice collapses to a vector.
    expect(arr(val("submatrix([[1, 2], [3, 4]], 1, 2, 2, 2)"))).toEqual([2, 4]);
  });

  it("mismatched shapes speak in the app's voice", () => {
    const r = evaluate("augment([[1, 2]], [[1], [2]])");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain("row counts");
  });
});

describe("ordering", () => {
  it("sort is unit-aware across prefixes", () => {
    const sorted = arr(val("sort([2 m, 50 cm, 1 m])")) as Unit[];
    expect(sorted.map((u) => u.toNumber("m"))).toEqual([0.5, 1, 2]);
  });

  it("sort still supports the mathjs matrix/comparator forms", () => {
    expect(numArr(val('sort([3, 1, 2], "desc")'))).toEqual([3, 2, 1]);
  });

  it("csort orders rows by a column; rsort orders columns by a row", () => {
    expect(arr(val("csort([[3, 30], [1, 10], [2, 20]], 1)"))).toEqual([
      [1, 10],
      [2, 20],
      [3, 30],
    ]);
    expect(arr(val("rsort([[2, 1, 3], [20, 10, 30]], 1)"))).toEqual([
      [1, 2, 3],
      [10, 20, 30],
    ]);
  });

  it("reverse flips vectors and matrix rows", () => {
    expect(numArr(val("reverse([1, 2, 3])"))).toEqual([3, 2, 1]);
    expect(arr(val("reverse([[1, 2], [3, 4]])"))).toEqual([
      [3, 4],
      [1, 2],
    ]);
  });
});

describe("numeric linear algebra", () => {
  it("svds returns singular values descending (unit-aware)", () => {
    expect(numArr(val("svds([[3, 0], [0, 4]])"))).toEqual([4, 3]);
    const sv = arr(val("svds([[3 kN, 0 kN], [0 kN, 4 kN]])")) as Unit[];
    expect(sv.map((u) => u.toNumber("kN"))[0]).toBeCloseTo(4, 9);
  });

  it("svd reconstructs A = U·diag(s)·Vᵀ (stacked factors)", () => {
    const A = [
      [2, 1],
      [1, 3],
      [0, 1],
    ];
    const UV = arr(val("svd([[2, 1], [1, 3], [0, 1]])")) as number[][];
    const s = numArr(val("svds([[2, 1], [1, 3], [0, 1]])"));
    const U = UV.slice(0, 3);
    const V = UV.slice(3);
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 2; j += 1) {
        const rebuilt = s[0] * U[i][0] * V[j][0] + s[1] * U[i][1] * V[j][1];
        expect(rebuilt).toBeCloseTo(A[i][j], 8);
      }
    }
  });

  it("rank counts independent rows", () => {
    expect(val("rank([[1, 2], [2, 4]])")).toBe(1);
    expect(val("rank([[1, 0], [0, 1]])")).toBe(2);
    expect(val("rank([[1, 2, 3], [4, 5, 6], [7, 8, 9]])")).toBe(2);
  });

  it("tr is the unit-aware trace; geninv inverts the unit", () => {
    expect(val("tr([[1, 9], [9, 5]])")).toBe(6);
    expect((val("tr([[2 m, 0 m], [0 m, 3 m]])") as Unit).toNumber("m")).toBe(5);
    const P = arr(val("geninv([[2 m, 0 m], [0 m, 4 m]])")) as Unit[][];
    expect(P[0][0].toNumber("m^-1")).toBeCloseTo(0.5, 9);
    expect(P[1][1].toNumber("m^-1")).toBeCloseTo(0.25, 9);
  });

  it("matrix norms match hand values", () => {
    expect(val("norm1([[1, -2], [3, 4]])")).toBe(6); // max column sum
    expect(val("normi([[1, -2], [3, 4]])")).toBe(7); // max row sum
    expect(val("norme([[1, -2], [3, 4]])")).toBeCloseTo(Math.sqrt(30), 9);
    expect(val("norm2([[1, -2], [3, 4]])")).toBeCloseTo(5.116672736, 6);
    expect((val("norm2([3 kN, 4 kN])") as Unit).toNumber("kN")).toBeCloseTo(5, 9);
  });

  it("cholesky returns lower-triangular L with L·Lᵀ = A", () => {
    expect(arr(val("cholesky([[4, 2], [2, 3]])"))).toEqual([
      [2, 0],
      [1, Math.sqrt(2)],
    ]);
    const bad = evaluate("cholesky([[1, 2], [2, 1]])");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.message).toContain("positive definite");
  });

  it("genvals solves A·x = λ·B·x", () => {
    const vals = numArr(val("genvals([[2, 0], [0, 6]], [[1, 0], [0, 2]])")).sort((a, b) => a - b);
    expect(vals[0]).toBeCloseTo(2, 9);
    expect(vals[1]).toBeCloseTo(3, 9);
  });
});

describe("coordinate transforms", () => {
  it("xy2pol / pol2xy round-trip with units", () => {
    const pol = arr(val("xy2pol(3 m, 4 m)"));
    expect((pol[0] as Unit).toNumber("m")).toBeCloseTo(5, 9);
    expect(Number(pol[1])).toBeCloseTo(Math.atan2(4, 3), 9);
    const xy = arr(val("pol2xy(2 m, pi / 2)"));
    expect((xy[0] as Unit).toNumber("m")).toBeCloseTo(0, 9);
    expect((xy[1] as Unit).toNumber("m")).toBeCloseTo(2, 9);
  });

  it("cylindrical and spherical transforms round-trip", () => {
    const xyz = numArr(val("cyl2xyz(2, pi / 2, 5)"));
    expect(xyz[0]).toBeCloseTo(0, 9);
    expect(xyz[1]).toBeCloseTo(2, 9);
    expect(xyz[2]).toBeCloseTo(5, 9);
    const cyl = numArr(val("xyz2cyl(0, 2, 5)"));
    expect(cyl[0]).toBeCloseTo(2, 9);
    expect(cyl[1]).toBeCloseTo(Math.PI / 2, 9);
    const s = numArr(val("xyz2sph(0, 0, 3)"));
    expect(s[0]).toBeCloseTo(3, 9);
    expect(s[2]).toBeCloseTo(0, 9); // on the +z axis, φ = 0
    const back = numArr(val("sph2xyz(3, 0, 0)"));
    expect(back[2]).toBeCloseTo(3, 9);
  });

  it("mixed units are a unit-mismatch", () => {
    const r = evaluate("xy2pol(3 m, 4)");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe("unit-mismatch");
  });
});
