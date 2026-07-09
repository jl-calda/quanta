/**
 * Flow-anchored insertion — resolve where a click on the empty page body
 * should insert a region. Placement stays in reading-order document flow
 * (the locked hybrid-flow decision): the click's Y picks a position *between*
 * rows, never a free XY spot.
 */
import type { Row } from "@/lib/worksheet/content";

/** A top-level row's rendered vertical band (viewport px, same space as clientY). */
export interface BlockBand {
  top: number;
  bottom: number;
}

const firstRegionId = (row: Row | undefined): string | null =>
  row?.cells.flatMap((c) => c.regions)[0]?.id ?? null;
const lastRegionId = (row: Row | undefined): string | null =>
  row?.cells.flatMap((c) => c.regions).at(-1)?.id ?? null;

/**
 * Where a click at `clientY` should insert: above the first row when the click
 * is above all content, otherwise below the last row whose band starts above
 * the click. `bands` is 1:1 with `rows` in order. Falls back to appending at
 * the end (`anchorId: null`) with no rows or when the anchor row is empty.
 */
export function flowAnchorAt(
  clientY: number,
  bands: BlockBand[],
  rows: Row[],
): { anchorId: string | null; where: "above" | "below" } {
  if (rows.length === 0 || bands.length === 0) return { anchorId: null, where: "below" };

  if (clientY < bands[0].top) {
    const anchorId = firstRegionId(rows[0]);
    return anchorId ? { anchorId, where: "above" } : { anchorId: null, where: "below" };
  }

  let anchor = 0;
  for (let i = 0; i < Math.min(bands.length, rows.length); i++) {
    if (bands[i].top <= clientY) anchor = i;
  }
  return { anchorId: lastRegionId(rows[anchor]), where: "below" };
}

/**
 * Where the crosshair insertion marker renders: the top-level row its anchor
 * region lives in, and which edge of that row. Null anchor means append —
 * after the last row. Null when there is nothing to attach to (no rows, or an
 * anchor that is no longer in any row).
 */
export function insertionSlot(
  point: { anchorId: string | null; where: "above" | "below" },
  rows: Row[],
): { rowIndex: number; edge: "above" | "below" } | null {
  if (rows.length === 0) return null;
  if (!point.anchorId) return { rowIndex: rows.length - 1, edge: "below" };
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].cells.some((c) => c.regions.some((r) => r.id === point.anchorId))) {
      return { rowIndex: i, edge: point.where };
    }
  }
  return null;
}
