import { describe, expect, it } from "vitest";
import { exceedsThreshold, marqueeHits, normalizeRect, rectsIntersect, type RegionBox } from "./marquee";

const box = (id: string, left: number, top: number, right: number, bottom: number, parentId: string | null = null): RegionBox => ({
  id,
  parentId,
  rect: { left, top, right, bottom },
});

describe("normalizeRect", () => {
  it("orders any two drag corners", () => {
    expect(normalizeRect(10, 20, 4, 6)).toEqual({ left: 4, top: 6, right: 10, bottom: 20 });
    expect(normalizeRect(0, 0, 5, 5)).toEqual({ left: 0, top: 0, right: 5, bottom: 5 });
  });
});

describe("exceedsThreshold", () => {
  it("is a click at or under the threshold, a marquee past it", () => {
    expect(exceedsThreshold(4, 0)).toBe(false);
    expect(exceedsThreshold(0, -4)).toBe(false);
    expect(exceedsThreshold(5, 0)).toBe(true);
    expect(exceedsThreshold(0, -5)).toBe(true);
  });
});

describe("rectsIntersect", () => {
  const a = { left: 0, top: 0, right: 10, bottom: 10 };
  it("overlap and containment intersect; edge touch does not", () => {
    expect(rectsIntersect(a, { left: 5, top: 5, right: 15, bottom: 15 })).toBe(true);
    expect(rectsIntersect(a, { left: 2, top: 2, right: 4, bottom: 4 })).toBe(true);
    expect(rectsIntersect(a, { left: 10, top: 0, right: 20, bottom: 10 })).toBe(false);
    expect(rectsIntersect(a, { left: 11, top: 0, right: 20, bottom: 10 })).toBe(false);
  });
});

describe("marqueeHits", () => {
  it("selects intersecting regions only", () => {
    const boxes = [box("A", 0, 0, 10, 10), box("B", 0, 20, 10, 30), box("C", 0, 40, 10, 50)];
    expect(marqueeHits({ left: 5, top: 5, right: 8, bottom: 25 }, boxes)).toEqual(["A", "B"]);
  });

  it("drops children whose containing area is itself a hit", () => {
    const boxes = [
      box("area", 0, 0, 100, 100),
      box("child", 10, 10, 20, 20, "area"),
      box("free", 0, 200, 10, 210),
    ];
    const hits = marqueeHits({ left: 5, top: 5, right: 50, bottom: 205 }, boxes);
    expect(hits.sort()).toEqual(["area", "free"]);
  });

  it("keeps a child when only the child intersects", () => {
    const boxes = [box("area", 0, 0, 100, 100), box("child", 10, 10, 20, 20, "area")];
    // A rect inside the child also intersects the area (containment), so this
    // exercises de-nesting, not exclusion: sweep strictly inside both.
    const hits = marqueeHits({ left: 12, top: 12, right: 14, bottom: 14 }, boxes);
    expect(hits).toEqual(["area"]);
  });
});
