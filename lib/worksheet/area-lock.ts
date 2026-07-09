/**
 * Area lock — the pure half of Mathcad-style area protection (Func §6.8).
 *
 * Soft protection by design: the hash ships inside the worksheet JSONB, so this
 * deters accidental edits and casual snooping, not a determined API reader (the
 * server-enforced upgrade path is logged in DECISIONS.md). Hashing is WebCrypto
 * SHA-256 (available in the browser and Node ≥18), domain-prefixed so a leaked
 * digest can't be replayed from a generic SHA-256 rainbow table verbatim.
 */
import type { AreaRegion, Region, WorksheetContent } from "./content";

/** Domain prefix folded into every hash — versioned with the lock format. */
const LOCK_DOMAIN = "quanta-area-lock:v1:";

/** SHA-256 hex of a lock password (deterministic — verify re-hashes). */
export async function hashAreaPassword(password: string): Promise<string> {
  const bytes = new TextEncoder().encode(LOCK_DOMAIN + password);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function verifyAreaPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  return (await hashAreaPassword(password)) === hash;
}

/** Type guard: an area region that is currently locked. */
export function isLockedArea(region: Region): region is AreaRegion {
  return region.type === "area" && region.locked === true;
}

/** Every locked area in the tree, reading order (outer before inner). */
export function lockedAreas(content: WorksheetContent): AreaRegion[] {
  const out: AreaRegion[] = [];
  const walk = (regions: Region[]): void => {
    for (const region of regions) {
      if (region.type !== "area") continue;
      if (region.locked) out.push(region);
      walk(region.regions);
    }
  };
  for (const row of content.rows) for (const cell of row.cells) walk(cell.regions);
  return out;
}

/**
 * The nearest LOCKED area enclosing `id`, or null. The area itself counts as
 * "inside" its own lock (a locked area's title/props are frozen too), so this
 * is the single question the reducer guard and the editing gate both ask.
 */
export function lockedAncestorId(
  content: WorksheetContent,
  id: string,
): string | null {
  // `found` distinguishes "id not in this subtree" (undefined) from "found,
  // with this outermost locked enclosure" (string | null).
  const walk = (regions: Region[], enclosing: string | null): string | null | undefined => {
    for (const region of regions) {
      const here =
        region.type === "area" && region.locked ? enclosing ?? region.id : enclosing;
      if (region.id === id) return here;
      if (region.type === "area") {
        const found = walk(region.regions, here);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };
  for (const row of content.rows) {
    for (const cell of row.cells) {
      const found = walk(cell.regions, null);
      if (found !== undefined) return found;
    }
  }
  return null;
}
