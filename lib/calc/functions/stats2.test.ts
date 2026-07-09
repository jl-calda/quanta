import { describe, expect, it } from "vitest";
import { evaluate } from "../evaluate";
import type { Unit } from "../math";

const val = (src: string): unknown => {
  const r = evaluate(src);
  expect(r.ok, r.ok ? "" : r.error.message).toBe(true);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

const DATA = "[2, 4, 4, 4, 5, 5, 7, 9]";

describe("Mathcad case-pair variance/stdev", () => {
  it("lowercase var/stdev are population (÷ n)", () => {
    expect(val(`var(${DATA})`)).toBeCloseTo(4, 12);
    expect(val(`stdev(${DATA})`)).toBeCloseTo(2, 12);
  });

  it("capital Var/Stdev are sample (÷ n−1)", () => {
    expect(val(`Var(${DATA})`)).toBeCloseTo(32 / 7, 12);
    expect(val(`Stdev(${DATA})`)).toBeCloseTo(Math.sqrt(32 / 7), 12);
  });

  it("units flow: stdev carries the unit, var carries unit²", () => {
    expect((val("stdev([2 m, 4 m])") as Unit).toNumber("m")).toBeCloseTo(1, 12);
    expect((val("var([2 m, 4 m])") as Unit).toNumber("m^2")).toBeCloseTo(1, 12);
  });
});

describe("cvar / skew / kurt", () => {
  it("cvar is the population covariance", () => {
    expect(val("cvar([1, 2, 3], [1, 2, 3])")).toBeCloseTo(2 / 3, 12);
    expect(val("cvar([1, 2, 3], [3, 2, 1])")).toBeCloseTo(-2 / 3, 12);
    expect((val("cvar([1 m, 3 m], [10 kN, 30 kN])") as Unit).toNumber("kN m")).toBeCloseTo(10, 9);
  });

  it("skew is 0 for symmetric data and positive for a right tail", () => {
    expect(val("skew([1, 2, 3, 4, 5])")).toBeCloseTo(0, 12);
    expect(Number(val("skew([1, 1, 1, 1, 10])"))).toBeGreaterThan(0);
  });

  it("kurt matches the spreadsheet value for a uniform ramp", () => {
    expect(val("kurt([1, 2, 3, 4, 5])")).toBeCloseTo(-1.2, 9);
  });
});

describe("gmean / hmean / hist / histogram", () => {
  it("gmean and hmean (positive data, unit kept)", () => {
    expect(val("gmean([1, 4, 16])")).toBeCloseTo(4, 12);
    expect(val("hmean([1, 2, 4])")).toBeCloseTo(12 / 7, 12);
    expect((val("gmean([1 m, 4 m])") as Unit).toNumber("m")).toBeCloseTo(2, 12);
  });

  it("hist counts per interval; out-of-range data is ignored", () => {
    const counts = (val("hist([0, 1, 2], [0.5, 1.5, 1.7, 2.5])") as { toArray(): number[] }).toArray();
    expect(counts).toEqual([1, 2]);
  });

  it("histogram returns [midpoint, count] rows", () => {
    const rows = (val("histogram(2, [0, 1, 2, 3])") as { toArray(): number[][] }).toArray();
    expect(rows[0][0]).toBeCloseTo(0.75, 12);
    expect(rows[1][0]).toBeCloseTo(2.25, 12);
    expect(rows[0][1] + rows[1][1]).toBe(4);
  });
});

describe("type checks & unit helpers", () => {
  it("IsArray / IsScalar / IsString / IsNaN", () => {
    expect(val("IsArray([1, 2])")).toBe(true);
    expect(val("IsArray(3)")).toBe(false);
    expect(val("IsScalar(3 kN)")).toBe(true);
    expect(val("IsScalar([1, 2])")).toBe(false);
    expect(val('IsString("x")')).toBe(true);
    expect(val("IsNaN(0 / 0)")).toBe(true);
    expect(val("IsNaN(1)")).toBe(false);
  });

  it("UnitsOf strips the magnitude; SIUnitsOf reduces to base units", () => {
    expect((val("UnitsOf(12 kN)") as Unit).toNumber("kN")).toBeCloseTo(1, 12);
    expect(val("UnitsOf(7)")).toBe(1);
    expect((val("SIUnitsOf(12 kN)") as Unit).toNumber("N")).toBeCloseTo(1, 12);
    // The idiom Mathcad users reach for: strip units to feed a dimensionless fn.
    expect(val("12 kN / UnitsOf(12 kN)")).toBeCloseTo(12, 12);
  });
});
