/**
 * Marquee selection — pure geometry for the canvas rubber-band. The pointer
 * layer (`canvas-marquee.tsx`) feeds page-local coordinates through these
 * helpers; keeping them DOM-free makes the hit-testing unit-testable.
 */

export interface MarqueeRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A region's page-local bounding box plus its containing area (if any). */
export interface RegionBox {
  id: string;
  parentId: string | null;
  rect: MarqueeRect;
}

/** Drag distance below which a pointer gesture is a click, not a marquee. */
export const MARQUEE_THRESHOLD = 4;

/** Normalize any two drag corners into an ordered rect. */
export function normalizeRect(x0: number, y0: number, x1: number, y1: number): MarqueeRect {
  return {
    left: Math.min(x0, x1),
    top: Math.min(y0, y1),
    right: Math.max(x0, x1),
    bottom: Math.max(y0, y1),
  };
}

/** True once the drag has moved far enough to count as a marquee. */
export function exceedsThreshold(dx: number, dy: number, threshold = MARQUEE_THRESHOLD): boolean {
  return Math.abs(dx) > threshold || Math.abs(dy) > threshold;
}

/** Strict overlap — rects that merely touch edges do not intersect. */
export function rectsIntersect(a: MarqueeRect, b: MarqueeRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * The region ids a marquee selects: every box the rect overlaps, minus any
 * region whose PARENT (containing area) is itself a hit — sweeping over an
 * area selects the area once, never the area plus its children.
 */
export function marqueeHits(rect: MarqueeRect, boxes: RegionBox[]): string[] {
  const hit = new Set(
    boxes.filter((b) => rectsIntersect(rect, b.rect)).map((b) => b.id),
  );
  const byId = new Map(boxes.map((b) => [b.id, b]));
  return [...hit].filter((id) => {
    for (let p = byId.get(id)?.parentId; p; p = byId.get(p)?.parentId ?? null) {
      if (hit.has(p)) return false;
    }
    return true;
  });
}
