import { describe, expect, it } from "vitest";
import { areaVisibility, evaluateVisibleWhen } from "./area-visibility";
import type { Region, WorksheetContent } from "./content";

function doc(regions: Region[]): WorksheetContent {
  return { version: 1, rows: [{ id: "r1", columns: 1, cells: [{ regions }] }] };
}

describe("evaluateVisibleWhen", () => {
  it("empty / whitespace condition means visible", () => {
    expect(evaluateVisibleWhen("", {})).toEqual({ visible: true });
    expect(evaluateVisibleWhen("   ", {})).toEqual({ visible: true });
  });

  it("boolean results pass through", () => {
    expect(evaluateVisibleWhen("2 > 1", {})).toEqual({ visible: true });
    expect(evaluateVisibleWhen("1 > 2", {}).visible).toBe(false);
  });

  it("reads worksheet scope (comparisons over defined names)", () => {
    expect(evaluateVisibleWhen("LoadCase == 2", { LoadCase: 2 }).visible).toBe(true);
    expect(evaluateVisibleWhen("LoadCase == 2", { LoadCase: 3 }).visible).toBe(false);
  });

  it("numbers use Mathcad truth: nonzero shows, zero hides", () => {
    expect(evaluateVisibleWhen("1", {}).visible).toBe(true);
    expect(evaluateVisibleWhen("0", {}).visible).toBe(false);
    expect(evaluateVisibleWhen("flag", { flag: 0 }).visible).toBe(false);
  });

  it("an undefined name keeps the area visible and says which name", () => {
    const v = evaluateVisibleWhen("missing > 2", {});
    expect(v.visible).toBe(true);
    expect(v.error).toContain("missing");
  });

  it("a parse error keeps the area visible with a fixable message", () => {
    const v = evaluateVisibleWhen("((", {});
    expect(v.visible).toBe(true);
    expect(v.error).toMatch(/condition/i);
  });

  it("a definition is rejected as a condition (and stays visible)", () => {
    const v = evaluateVisibleWhen("x = 5", { x: 1 });
    // mathjs parses `x = 5` as an assignment — the classic typo for `x == 5`.
    expect(v.visible).toBe(true);
    expect(v.error).toMatch(/condition/i);
  });

  it("a non-boolean, non-number result keeps the area visible with guidance", () => {
    const v = evaluateVisibleWhen('"text"', {});
    expect(v.visible).toBe(true);
    expect(v.error).toMatch(/true or false/i);
  });

  it("does not let the condition write into the caller's scope", () => {
    const scope: Record<string, unknown> = { a: 1 };
    evaluateVisibleWhen("a + 1", scope);
    expect(scope).toEqual({ a: 1 });
  });
});

describe("areaVisibility", () => {
  it("maps only areas that carry a condition, at any depth", () => {
    const content = doc([
      { id: "m1", type: "math", indent: 0, source: "a := 1" },
      {
        id: "outer",
        type: "area",
        indent: 0,
        title: "Outer",
        collapsed: false,
        visibleWhen: "show == 1",
        regions: [
          {
            id: "inner",
            type: "area",
            indent: 0,
            title: "Inner",
            collapsed: false,
            visibleWhen: "1 > 2",
            regions: [],
          },
        ],
      },
      { id: "plain", type: "area", indent: 0, title: "Plain", collapsed: false, regions: [] },
    ]);
    const map = areaVisibility(content, { show: 1 });
    expect(map.get("outer")).toEqual({ visible: true });
    expect(map.get("inner")?.visible).toBe(false);
    expect(map.has("plain")).toBe(false);
  });
});
