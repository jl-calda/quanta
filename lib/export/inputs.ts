/**
 * Inputs-summary selection (pure). The "Include inputs summary" option lists the
 * worksheet's *named leaf inputs* — definitions whose right-hand side references
 * no other defined name (e.g. `F_t := 14.5 kN`, not `N_Rd := φ · A_s · f_ub`).
 * We reuse the engine's own parser so the notion of "input" matches evaluation.
 */
import type { RegionResult } from "@/lib/calc";
import { parseRegion, splitDefinition } from "@/lib/calc";
import { evaluateVisibleWhen, scopeForVisibility } from "@/lib/worksheet/area-visibility";
import type { Region, WorksheetContent } from "@/lib/worksheet/content";

export interface InputRow {
  id: string;
  /** Defined name in engine plain text (e.g. `F_t`). */
  name: string;
  /** Formatted value carrying its unit, from the evaluated result. */
  value: string;
  /** Optional note — the region's tag, when set. */
  note?: string;
}

/**
 * Select the leaf-input rows for the summary table, in reading order. A region
 * qualifies when it defines a name and none of its dependencies is itself a
 * defined name in the sheet (so derived quantities are excluded).
 */
export function selectInputs(
  content: WorksheetContent,
  results: Map<string, RegionResult>,
): InputRow[] {
  // Reading-order walk that SKIPS what the printed document hides: lock-hidden
  // bodies and visibleWhen-false areas. Their math still computed (definedNames
  // below still sees it, so derived rows stay excluded), but the summary table
  // must not reprint values the document itself withholds.
  function* printedRegions(regions: Region[]): Generator<Region> {
    for (const region of regions) {
      if (region.type === "area") {
        if (region.visibleWhen?.trim()) {
          const verdict = evaluateVisibleWhen(region.visibleWhen, scopeForVisibility(results.values()));
          if (!verdict.visible) continue;
        }
        if (region.locked === true && region.lockHidesContent === true) continue;
        yield* printedRegions(region.regions);
      } else {
        yield region;
      }
    }
  }
  function* walkPrinted(): Generator<Region> {
    for (const row of content.rows) for (const cell of row.cells) yield* printedRegions(cell.regions);
  }
  // The full walk (hidden included) — "leaf input" must match evaluation.
  function* walkAll(regions: Region[]): Generator<Region> {
    for (const region of regions) {
      yield region;
      if (region.type === "area") yield* walkAll(region.regions);
    }
  }

  const definedNames = new Set<string>();
  for (const row of content.rows) {
    for (const cell of row.cells) {
      for (const region of walkAll(cell.regions)) {
        if (region.type !== "math" || region.disabled) continue;
        const { name } = splitDefinition(region.source);
        if (name) definedNames.add(name);
      }
    }
  }

  const rows: InputRow[] = [];
  for (const region of walkPrinted()) {
    if (region.type !== "math" || region.disabled) continue;
    const parsed = parseRegion(region.source);
    if (!parsed.name) continue;
    const referencesDefined = parsed.deps.some((dep) => definedNames.has(dep));
    if (referencesDefined) continue;

    const result = results.get(region.id);
    if (!result || result.error) continue;
    rows.push({
      id: region.id,
      name: parsed.name,
      value: result.formatted,
      note: region.tag,
    });
  }
  return rows;
}
