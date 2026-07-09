/**
 * `visibleWhen` — conditional area visibility (Func §6.8, BlockPad-style
 * sections). An area may carry a boolean expression over the worksheet scope
 * ("show this section only when LoadCase = 2"); false hides the area from the
 * canvas AND from print, but the regions inside still compute — hiding is a
 * display decision, never a calculation one (that is what `disabled` is for).
 *
 * Failure semantics are deliberately visible-by-default: a broken or
 * non-boolean expression keeps the area ON SCREEN and carries an error message
 * in the app's voice, because silently hiding engineering content behind a
 * typo is the one unacceptable outcome.
 */
import { math } from "@/lib/calc/math";
import { normalizeRanges } from "@/lib/calc/parse";
import type { RegionResult } from "@/lib/calc";
import { walkRegions } from "./flatten";
import type { WorksheetContent } from "./content";

export interface AreaVisibility {
  visible: boolean;
  /** Present when the expression could not be trusted (area stays visible). */
  error?: string;
}

const VISIBLE: AreaVisibility = { visible: true };

/**
 * The name→value scope visibility conditions evaluate against. Unlike
 * `worksheetScopeFromResults` (current-only, the engine's strict view), this
 * keeps STALE values too: on every edit the whole sheet goes stale for a beat
 * before results land, and a condition that lost its names would flash its
 * area visible — the one movement the zero-shift rule exists to prevent.
 */
export function scopeForVisibility(
  results: Iterable<RegionResult>,
): Record<string, unknown> {
  const scope: Record<string, unknown> = {};
  for (const r of results) {
    if (r.name && r.value !== undefined && (r.status === "current" || r.status === "stale")) {
      scope[r.name] = r.value;
    }
  }
  return scope;
}

/**
 * Evaluate one `visibleWhen` expression against a settled worksheet scope
 * (`worksheetScopeFromResults`). Pure. Accepts boolean or number results
 * (Mathcad truth: nonzero = true); anything else — units, strings, matrices,
 * definitions — is an error and the area stays visible.
 */
export function evaluateVisibleWhen(
  expr: string,
  scope: Record<string, unknown>,
): AreaVisibility {
  const source = expr.trim();
  if (!source) return VISIBLE;
  let node;
  try {
    node = math.parse(normalizeRanges(source));
  } catch {
    return { visible: true, error: "Couldn't read this condition. Check the expression." };
  }
  // A condition must not define anything — assignments would silently write
  // into the evaluation scope and are almost certainly a typed `:=` mistake.
  let defines = false;
  node.traverse((n) => {
    const t = n.type;
    if (t === "AssignmentNode" || t === "FunctionAssignmentNode") defines = true;
  });
  if (defines) {
    return {
      visible: true,
      error: "Visible-when must be a condition (like x > 2), not a definition.",
    };
  }
  try {
    const value = node.evaluate({ ...scope });
    if (typeof value === "boolean") return value ? VISIBLE : { visible: false };
    if (typeof value === "number" && Number.isFinite(value)) {
      return value !== 0 ? VISIBLE : { visible: false };
    }
    return {
      visible: true,
      error: "Visible-when must come out true or false. Add a comparison like = or >.",
    };
  } catch (err) {
    const undef = /undefined symbol (\w+)/i.exec(err instanceof Error ? err.message : "");
    return {
      visible: true,
      error: undef
        ? `${undef[1]} isn't defined yet, so the area stays visible.`
        : "This condition couldn't be evaluated, so the area stays visible.",
    };
  }
}

/**
 * Visibility for every area carrying a `visibleWhen`, keyed by area id. Areas
 * without a condition are simply absent (treat as visible). Nested areas are
 * each evaluated on their own; a hidden parent hides its children regardless.
 */
export function areaVisibility(
  content: WorksheetContent,
  scope: Record<string, unknown>,
): Map<string, AreaVisibility> {
  const out = new Map<string, AreaVisibility>();
  for (const region of walkRegions(content)) {
    if (region.type === "area" && region.visibleWhen?.trim()) {
      out.set(region.id, evaluateVisibleWhen(region.visibleWhen, scope));
    }
  }
  return out;
}
