import { describe, expect, it } from "vitest";
import type { Row } from "@/lib/worksheet/content";
import { flowAnchorAt, insertionSlot, type BlockBand } from "./canvas-insert";

const row = (id: string, regionIds: string[][]): Row => ({
  id,
  columns: regionIds.length as 1 | 2 | 3,
  cells: regionIds.map((ids) => ({
    regions: ids.map((rid) => ({ id: rid, type: "math" as const, indent: 0, source: "" })),
  })),
});

const rows: Row[] = [row("r1", [["A", "B"]]), row("r2", [["C"], ["D"]])];
const bands: BlockBand[] = [
  { top: 100, bottom: 150 },
  { top: 160, bottom: 220 },
];

describe("flowAnchorAt", () => {
  it("appends at the end with no rows", () => {
    expect(flowAnchorAt(300, [], [])).toEqual({ anchorId: null, where: "below" });
  });

  it("inserts above the first region when the click is above all content", () => {
    expect(flowAnchorAt(50, bands, rows)).toEqual({ anchorId: "A", where: "above" });
  });

  it("inserts below the row the click lands in", () => {
    expect(flowAnchorAt(120, bands, rows)).toEqual({ anchorId: "B", where: "below" });
  });

  it("inserts below the previous row when clicking the gap between rows", () => {
    expect(flowAnchorAt(155, bands, rows)).toEqual({ anchorId: "B", where: "below" });
  });

  it("anchors to the last region of the last cell in a multi-column row", () => {
    expect(flowAnchorAt(200, bands, rows)).toEqual({ anchorId: "D", where: "below" });
  });

  it("appends below the last row when the click is below everything", () => {
    expect(flowAnchorAt(900, bands, rows)).toEqual({ anchorId: "D", where: "below" });
  });

  it("falls back to appending when the anchor row has no regions", () => {
    const emptyRow: Row = { id: "r0", columns: 1, cells: [{ regions: [] }] };
    expect(flowAnchorAt(120, [{ top: 100, bottom: 150 }], [emptyRow])).toEqual({
      anchorId: null,
      where: "below",
    });
  });
});

describe("insertionSlot", () => {
  it("resolves the anchor's row and edge", () => {
    expect(insertionSlot({ anchorId: "A", where: "above" }, rows)).toEqual({ rowIndex: 0, edge: "above" });
    expect(insertionSlot({ anchorId: "B", where: "below" }, rows)).toEqual({ rowIndex: 0, edge: "below" });
    expect(insertionSlot({ anchorId: "D", where: "below" }, rows)).toEqual({ rowIndex: 1, edge: "below" });
  });

  it("null anchor appends after the last row", () => {
    expect(insertionSlot({ anchorId: null, where: "below" }, rows)).toEqual({
      rowIndex: 1,
      edge: "below",
    });
  });

  it("returns null with no rows or an unknown anchor", () => {
    expect(insertionSlot({ anchorId: null, where: "below" }, [])).toBeNull();
    expect(insertionSlot({ anchorId: "nope", where: "below" }, rows)).toBeNull();
  });
});
