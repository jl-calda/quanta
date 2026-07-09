import { describe, expect, it } from "vitest";
import { makeLookupFunctions } from "./lookups";
import { CalcEngineError } from "./errors";
import { evaluate } from "./evaluate";
import { math } from "./math";
import type { Unit } from "./math";

const { Vlookup, Hlookup, INDEX, Match, Interp, linterp } = makeLookupFunctions(math);

/** Assert a call throws a typed CalcError of a given kind. */
function expectKind(fn: () => unknown, kind: string) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(CalcEngineError);
    expect((error as CalcEngineError).calcError.kind).toBe(kind);
    return;
  }
  throw new Error("expected the call to throw");
}

describe("Vlookup", () => {
  const bolts = [
    [12, 84.3, 800],
    [16, 157, 800],
    [20, 245, 800],
  ];

  it("returns the 1-based column of an exact match", () => {
    expect(Vlookup(16, bolts, 2)).toBe(157);
    expect(Vlookup(16, bolts, 3)).toBe(800);
  });

  it("matches strings in the key column", () => {
    const schedule = [
      ["A1", 12],
      ["A2", 18.5],
      ["A3", 41],
    ];
    expect(Vlookup("A3", schedule, 2)).toBe(41);
  });

  it("nearest-below with match=1 on ascending keys", () => {
    expect(Vlookup(18, bolts, 2, 1)).toBe(157); // 16 is the largest key ≤ 18
  });

  it("matches keys dimensionally regardless of unit prefix", () => {
    const table = [
      [math.unit("12 kN"), 100],
      [math.unit("18 kN"), 200],
    ];
    expect(Vlookup(math.unit("12000 N"), table, 2)).toBe(100);
  });

  it("errors no-solution on an exact miss", () => {
    expectKind(() => Vlookup(17, bolts, 2), "no-solution");
  });

  it("errors domain when the return column is out of range", () => {
    expectKind(() => Vlookup(16, bolts, 9), "domain");
  });

  it("errors unit-mismatch when the needle and keys disagree dimensionally", () => {
    const table = [[math.unit("12 kN"), 1]];
    expectKind(() => Vlookup(12, table, 2), "unit-mismatch");
  });
});

describe("Hlookup", () => {
  const grid = [
    ["d", 12, 16, 20],
    ["A", 84.3, 157, 245],
  ];
  it("searches the first row and returns a 1-based row", () => {
    expect(Hlookup(16, grid, 2)).toBe(157);
  });
  it("errors domain when the return row is out of range", () => {
    expectKind(() => Hlookup(16, grid, 9), "domain");
  });
});

describe("INDEX", () => {
  const table = [
    [1, math.unit("84.3 mm^2")],
    [2, math.unit("157 mm^2")],
  ];
  it("returns the 1-based element, preserving units", () => {
    expect(INDEX(table, 2, 1)).toBe(2);
    expect((INDEX(table, 2, 2) as Unit).toNumber("mm^2")).toBeCloseTo(157, 6);
  });
  it("errors domain when out of range", () => {
    expectKind(() => INDEX(table, 5, 1), "domain");
  });
});

describe("Match", () => {
  const vec = [10, 20, 30];
  it("returns the 1-based position of an exact match", () => {
    expect(Match(20, vec)).toBe(2);
  });
  it("finds the largest ≤ with match=1 and smallest ≥ with match=-1", () => {
    expect(Match(25, vec, 1)).toBe(2);
    expect(Match(25, vec, -1)).toBe(3);
  });
  it("errors no-solution on an exact miss", () => {
    expectKind(() => Match(99, vec), "no-solution");
  });
});

describe("Interp", () => {
  const vx = [10, 15, 20, 30];
  const vy = [0.74, 0.86, 0.95, 1.08];

  it("interpolates linearly inside the range", () => {
    expect(Interp(vx, vy, 17)).toBeCloseTo(0.86 + (2 / 5) * (0.95 - 0.86), 6);
  });

  it("returns a node value exactly", () => {
    expect(Interp(vx, vy, 20)).toBeCloseTo(0.95, 6);
  });

  it("propagates the y unit and accepts a unit-compatible x", () => {
    const ux = [math.unit("10 m"), math.unit("20 m")];
    const uy = [math.unit("0.74 kPa"), math.unit("0.86 kPa")];
    const out = Interp(ux, uy, math.unit("15 m"));
    expect(math.isUnit(out)).toBe(true);
    expect((out as Unit).toNumber("kPa")).toBeCloseTo(0.8, 6);
  });

  it("errors domain outside the data range", () => {
    expectKind(() => Interp(vx, vy, 5), "domain");
  });

  it("errors domain when vx is not strictly increasing", () => {
    expectKind(() => Interp([10, 10, 20], [1, 2, 3], 12), "domain");
  });
});

describe("linterp", () => {
  it("matches Interp inside the range", () => {
    expect(linterp([10, 15, 20], [1, 2, 3], 17)).toBeCloseTo(2.4, 9);
  });

  it("extrapolates from the end segments (where Interp errors)", () => {
    expect(linterp([1, 2], [10, 20], 3)).toBeCloseTo(30, 9);
    expect(linterp([1, 2], [10, 20], 0)).toBeCloseTo(0, 9);
    expectKind(() => Interp([1, 2], [10, 20], 3), "domain");
  });

  it("keeps y's unit while extrapolating", () => {
    const out = linterp(
      [math.unit("1 m"), math.unit("2 m")],
      [math.unit("10 kPa"), math.unit("20 kPa")],
      math.unit("3 m"),
    );
    expect((out as Unit).toNumber("kPa")).toBeCloseTo(30, 9);
  });
});

describe("engine-wide registration (worksheet math regions, not just tables)", () => {
  it("Vlookup / Match / Interp / linterp resolve in a plain expression", () => {
    const v = evaluate("Vlookup(16 mm, [[12 mm, 100 kN], [16 mm, 150 kN]], 2)");
    expect(v.ok, v.ok ? "" : v.error.message).toBe(true);
    if (v.ok) expect((v.value as Unit).toNumber("kN")).toBeCloseTo(150, 9);

    const m = evaluate("Match(20, [10, 20, 30])");
    expect(m.ok).toBe(true);
    if (m.ok) expect(m.value).toBe(2);

    const i = evaluate("Interp([10, 20], [1, 2], 15)");
    expect(i.ok).toBe(true);
    if (i.ok) expect(i.value).toBeCloseTo(1.5, 9);

    const l = evaluate("linterp([10, 20], [1, 2], 30)");
    expect(l.ok).toBe(true);
    if (l.ok) expect(l.value).toBeCloseTo(3, 9);
  });
});
