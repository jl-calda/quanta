/**
 * Editor reducer — the pure document + UI state machine behind the worksheet
 * editor. It owns the content tree and the chrome state; the calc engine lives
 * beside it (in the provider, behind a ref) and is reconciled from `content`.
 * Every structural op preserves the `cells.length === columns` invariant and
 * never drops a region. Kept pure and exhaustively tested.
 */
import type { RegionResult, SheetResult } from "@/lib/calc";
import type { RefGroup } from "@/lib/calc/reference";
import {
  emptyCell,
  newId,
  newRegion,
  reidRegion,
  reidRegions,
  singleColumnRow,
  type AreaRegion,
  type Cell,
  type CellAlign,
  type CondRule,
  type ControlKind,
  type ControlOption,
  type ControlValueType,
  type DisplayFlags,
  type OdeConfig,
  type LegendPos,
  type PlotAnnotation,
  type PlotAxis,
  type PlotGrid,
  type PlotHistogram,
  type PlotKind,
  type PlotParam,
  type PlotReference,
  type PlotTrace,
  type PlotVector,
  type PlotZ,
  type ProgramStatement,
  type Region,
  type RegionType,
  type ResultFormat,
  type Row,
  type SolveAlgorithm,
  type SolveGuess,
  type SolveSolutionCache,
  type SweepOutput,
  type SurfaceOptions,
  type SymbolicCache,
  type ColumnValidation,
  type TableFilter,
  type TableFreeze,
  type TableGroup,
  type TableSort,
  type WorksheetContent,
} from "@/lib/worksheet/content";
import { colToLetter } from "@/lib/calc";
import { findRegion, readingOrderIds, visibleReadingOrderIds, walkRegions } from "@/lib/worksheet/flatten";
import { lockedAncestorId, lockedAreas } from "@/lib/worksheet/area-lock";
import { evaluateVisibleWhen, scopeForVisibility } from "@/lib/worksheet/area-visibility";
import { buildChartFromRange, type CellRect } from "@/lib/worksheet/chart-from-range";

export type CalcMode = "auto" | "manual";
export type CalcStatus = "current" | "stale" | "error";
export type SaveState = "saved" | "saving" | "unsaved" | "error";
export type UnitsSystem = "si" | "uscs" | "cgs" | "custom";
export type LeftTab = "outline" | "variables" | "files";
/** The auxiliary right-edge drawer opened from the app bar (mutually exclusive). */
export type RightPanel = "none" | "comments" | "ai";

/** Every centrally-hosted editor dialog (rendered by `<DialogHost />`). */
export type EditorDialogKind =
  | "insertSymbol"
  | "resultFormat"
  | "conditionalFormat"
  | "pageSetup"
  | "headersFooters"
  | "textStyles"
  | "findReplace"
  | "goToPage"
  | "shortcuts"
  | "commandPalette"
  | "worksheetSettings"
  | "tableImport"
  | "lockArea";

/** The open dialog + its optional target region (result/conditional format). */
export interface EditorDialog {
  kind: EditorDialogKind;
  regionId?: string | null;
}

export interface EditorUiState {
  leftOpen: boolean;
  leftTab: LeftTab;
  rightOpen: boolean;
  ribbonTab: string;
  ribbonCollapsed: boolean;
  /** Whether the Reference library overlay is open. */
  referenceOpen: boolean;
  /** Which group the Reference library opened to (Functions / Units / …). */
  referenceKind: RefGroup;
  /** Whether the Print / export preview overlay is open. */
  exportOpen: boolean;
  /** Which app-bar drawer is docked on the right (comments / AI / none). */
  rightPanel: RightPanel;
  /** Whether the floating Quanta math keypad is showing (summonable from a field). */
  keypadOpen: boolean;
  /** Whether the bottom Problems toolbar is expanded (opened on demand). */
  problemsOpen: boolean;
  /** The centrally-hosted dialog that is open, or null. */
  activeDialog: EditorDialog | null;
}

/**
 * The Mathcad crosshair — a remembered flow position (never a free XY spot)
 * where the next insert lands. Set by clicking dead canvas space; cleared by
 * any action that changes content, selection, or editing (see the auto-clear
 * wrapper in {@link editorReducer}).
 */
export interface InsertionPoint {
  anchorId: string | null;
  where: "above" | "below";
}

export interface EditorState {
  content: WorksheetContent;
  results: Map<string, RegionResult>;
  /** The crosshair insertion marker, or null (inserts then anchor to selection). */
  insertionPoint: InsertionPoint | null;
  /** The primary/active selection — drives the inspector, ribbon, comment anchor. */
  selectedId: string | null;
  /**
   * The full multi-selection set (cmd/shift-click). Always contains `selectedId`
   * when it is non-null; an empty array means nothing is selected. Group ops
   * (delete/indent/duplicate) act on this set; everything else reads `selectedId`.
   */
  selectedIds: string[];
  editingId: string | null;
  /**
   * Session clipboard for region copy/cut/paste — a reading-order snapshot of
   * copied regions (deep-cloned). UI/session state only: it is NOT part of
   * `WorksheetContent`, so it never persists and the autosave Zod gate never
   * sees it. The keyboard handler additionally mirrors it to the system
   * clipboard so paste works across worksheet tabs.
   */
  clipboard: Region[] | null;
  calcMode: CalcMode;
  calcStatus: CalcStatus;
  errorCount: number;
  saveState: SaveState;
  unitsSystem: UnitsSystem;
  zoom: number;
  ui: EditorUiState;
}

/** Inspector-editable region properties (Object.assigned onto the region). */
export interface RegionPatch {
  unit?: string;
  format?: ResultFormat;
  conditional?: CondRule[];
  display?: Partial<DisplayFlags>;
  /** Worker-computed symbolic result, written by the symbolic producer. */
  cache?: SymbolicCache;
  border?: boolean;
  tag?: string;
  heading?: 1 | 2 | 3;
  eyebrow?: string;
  title?: string;
  collapsed?: boolean;
  disabled?: boolean;
  /** Table named range (the chip + worksheet export). */
  name?: string;
  /** Plot/control scalar fields (structured axis/trace edits use dedicated actions). */
  kind?: PlotKind | ControlKind;
  xVar?: string;
  yVar?: string;
  xData?: string;
  samples?: number;
  legend?: boolean;
  legendPos?: LegendPos;
  theme?: string;
  frame?: boolean;
  z?: PlotZ;
  grid?: PlotGrid;
  surface?: SurfaceOptions;
  histogram?: PlotHistogram;
  vector?: PlotVector;
  /** Plot parametric config (object) OR a sweep's parameter name (string). */
  param?: PlotParam | string;
  /** Input-control fields (Mockup §6.7). `kind`/`unit`/`label` shared above. */
  bind?: string;
  label?: string;
  value?: string | number | boolean;
  valueType?: ControlValueType;
  min?: number;
  max?: number;
  step?: number;
  invert?: boolean;
  options?: ControlOption[];
  /** Solve-block fields (Functional Brief §6.5) — whole-array commits, like plot `z`. */
  algorithm?: SolveAlgorithm;
  guesses?: SolveGuess[];
  constraints?: string[];
  objective?: string;
  ctol?: number;
  scaling?: number;
  maxIter?: number;
  onNonConverge?: "error" | "last";
  /** Find up to N distinct solution sets via deterministic multi-start. */
  maxSolutions?: number;
  ode?: OdeConfig;
  /** Worker-computed ODE solution, written by the solve producer (use-solve-eval). */
  solution?: SolveSolutionCache;
  /** Program-block fields (Functional Brief §2) — `name`/`unit` shared above. */
  params?: string[];
  body?: ProgramStatement[];
  /** Parametric-sweep fields (§2) — `name`/`param` shared above. */
  from?: string;
  to?: string;
  steps?: number;
  stepSize?: string;
  scale?: "linear" | "log";
  outputs?: SweepOutput[];
  targetSolve?: string;
  reSolvePerStep?: boolean;
}

/** Inspector-editable table-column properties (Object.assigned onto the column). */
export interface TableColumnPatch {
  label?: string;
  unit?: string;
  align?: CellAlign;
  format?: ResultFormat;
  conditional?: CondRule[];
  /** `null` clears the rule; `undefined` leaves it unchanged. */
  validation?: ColumnValidation | null;
}

export type EditorAction =
  | { type: "SELECT"; id: string | null }
  | { type: "TOGGLE_SELECT"; id: string }
  | { type: "SELECT_TO"; id: string }
  | { type: "SELECT_ALL" }
  | { type: "SELECT_IDS"; ids: string[] }
  | { type: "SET_INSERTION_POINT"; point: InsertionPoint | null }
  | { type: "CONVERT_REGION"; id: string; to: "text"; text: string }
  | { type: "SELECT_STEP"; dir: "next" | "prev"; extend?: boolean }
  | { type: "SELECT_EDGE"; edge: "first" | "last"; extend?: boolean }
  | { type: "BEGIN_EDIT"; id: string }
  | { type: "END_EDIT" }
  | { type: "EDIT_SOURCE"; id: string; source: string }
  | { type: "EDIT_AND_ADVANCE"; id: string; source: string }
  | { type: "EDIT_TEXT"; id: string; text: string }
  | { type: "SET_REGION_PROP"; id: string; patch: RegionPatch }
  | { type: "REPLACE_CONTENT"; content: WorksheetContent }
  | { type: "EDIT_TABLE_CELL"; id: string; r: number; c: number; source: string }
  | { type: "ADD_TABLE_ROW"; id: string }
  | { type: "DELETE_TABLE_ROW"; id: string; r: number }
  | { type: "ADD_TABLE_COLUMN"; id: string }
  | { type: "DELETE_TABLE_COLUMN"; id: string; key: string }
  | { type: "SET_TABLE_COLUMN"; id: string; key: string; patch: TableColumnPatch }
  | { type: "SET_TABLE_SORT"; id: string; sort: TableSort | null }
  | { type: "SET_TABLE_FILTER"; id: string; filter: TableFilter | null }
  | {
      type: "IMPORT_TABLE_DATA";
      id: string;
      mode: "replace" | "append";
      /** Inferred columns (label + optional unit) — used by `replace` only. */
      columns?: { label: string; unit?: string }[];
      rows: string[][];
    }
  | { type: "SET_TABLE_FREEZE"; id: string; freeze: TableFreeze | null }
  | { type: "SET_TABLE_GROUP"; id: string; group: TableGroup | null }
  | { type: "SET_PLOT_AXIS"; id: string; axis: "x" | "y" | "y2"; patch: Partial<PlotAxis> }
  | { type: "ADD_PLOT_TRACE"; id: string }
  | { type: "DELETE_PLOT_TRACE"; id: string; traceId: string }
  | { type: "SET_PLOT_TRACE"; id: string; traceId: string; patch: Partial<PlotTrace> }
  | { type: "TOGGLE_PLOT_TRACE"; id: string; traceId: string }
  | { type: "ADD_PLOT_REFERENCE"; id: string }
  | { type: "SET_PLOT_REFERENCE"; id: string; refId: string; patch: Partial<PlotReference> }
  | { type: "DELETE_PLOT_REFERENCE"; id: string; refId: string }
  | { type: "ADD_PLOT_ANNOTATION"; id: string }
  | { type: "SET_PLOT_ANNOTATION"; id: string; annId: string; patch: Partial<PlotAnnotation> }
  | { type: "DELETE_PLOT_ANNOTATION"; id: string; annId: string }
  | { type: "CHART_TABLE_RANGE"; id: string; rect: CellRect }
  | {
      type: "INSERT_REGION";
      regionType: RegionType;
      anchorId: string | null;
      where: "above" | "below";
      /** Insert without moving selection/editing — Word's Enter-at-line-start
       *  (blank line above, caret stays where it is). */
      quiet?: boolean;
    }
  | { type: "INSERT_INTO_CELL"; rowId: string; cellIndex: number; regionType: RegionType }
  | { type: "MOVE_TO_CELL"; id: string; rowId: string; cellIndex: number }
  | {
      type: "INSERT_REGION_WITH_SOURCE";
      source: string;
      anchorId: string | null;
      where: "above" | "below";
    }
  | { type: "INSERT_HEADING"; anchorId: string | null; where: "above" | "below" }
  | { type: "INSERT_PLOT"; kind: PlotKind; anchorId: string | null; where: "above" | "below" }
  | { type: "INSERT_CONTROL"; kind: ControlKind; anchorId: string | null; where: "above" | "below" }
  | { type: "DELETE_REGION"; id: string }
  | { type: "DELETE_SELECTED" }
  | { type: "DUPLICATE_REGION"; id: string }
  | { type: "DUPLICATE_SELECTED" }
  | { type: "COPY_SELECTED" }
  | { type: "CUT_SELECTED" }
  | { type: "PASTE" }
  | { type: "PASTE_REGIONS"; regions: Region[] }
  | { type: "GROUP_SELECTED" }
  | { type: "UNGROUP_AREA"; id: string }
  | { type: "MOVE_REGION"; id: string; dir: "up" | "down" }
  | { type: "MOVE_TO"; id: string; targetId: string; position: "before" | "after" }
  | { type: "INDENT"; id: string; delta: 1 | -1 }
  | { type: "INDENT_SELECTED"; delta: 1 | -1 }
  | { type: "SET_COLUMNS"; rowId: string; columns: 1 | 2 | 3 }
  | { type: "SET_SPLIT"; rowId: string; split: number[] }
  | { type: "TOGGLE_ROW_BREAK"; rowId: string }
  | { type: "TOGGLE_SPAN"; id: string }
  | { type: "TOGGLE_AREA"; id: string }
  | { type: "LOCK_AREA"; id: string; passwordHash?: string; hideContents?: boolean }
  | { type: "UNLOCK_AREA"; id: string }
  | { type: "SET_AREA_VISIBLE_WHEN"; id: string; expr: string }
  | { type: "SET_RESULTS"; sheet: SheetResult }
  | { type: "MARK_STALE" }
  | { type: "SET_CALC_MODE"; mode: CalcMode }
  | { type: "SET_SAVE_STATE"; state: SaveState }
  | { type: "SET_UNITS"; system: UnitsSystem }
  | { type: "SET_ZOOM"; zoom: number }
  | { type: "TOGGLE_LEFT" }
  | { type: "SET_LEFT_TAB"; tab: LeftTab }
  | { type: "TOGGLE_RIGHT" }
  | { type: "TOGGLE_KEYPAD" }
  | { type: "SET_KEYPAD"; open: boolean }
  | { type: "TOGGLE_PROBLEMS" }
  | { type: "SET_RIBBON_TAB"; tab: string }
  | { type: "TOGGLE_RIBBON" }
  | { type: "OPEN_REFERENCE"; kind: RefGroup }
  | { type: "CLOSE_REFERENCE" }
  | { type: "OPEN_EXPORT" }
  | { type: "CLOSE_EXPORT" }
  | { type: "TOGGLE_RIGHT_PANEL"; panel: Exclude<RightPanel, "none"> }
  | { type: "CLOSE_RIGHT_PANEL" }
  | { type: "OPEN_DIALOG"; dialog: EditorDialog }
  | { type: "CLOSE_DIALOG" };

/* ------------------------------------------------------------------ *
 * Tree locators (operate on a structuredClone, mutating in place)
 * ------------------------------------------------------------------ */

interface Loc {
  /** The array directly holding the region (a cell's or an area's). */
  container: Region[];
  index: number;
  row: Row;
  /** The owning cell when the region is top-level; null inside an area. */
  cell: Cell | null;
}

function locate(content: WorksheetContent, id: string): Loc | null {
  for (const row of content.rows) {
    for (const cell of row.cells) {
      const found = locateIn(cell.regions, id, row, cell);
      if (found) return found;
    }
  }
  return null;
}

function locateIn(
  container: Region[],
  id: string,
  row: Row,
  cell: Cell | null,
): Loc | null {
  for (let i = 0; i < container.length; i += 1) {
    const region = container[i];
    if (region.id === id) return { container, index: i, row, cell };
    if (region.type === "area") {
      const inner = locateIn(region.regions, id, row, null);
      if (inner) return inner;
    }
  }
  return null;
}

/** Drop rows whose every cell is empty (after a delete), so no blank gaps linger. */
function pruneEmptyRows(content: WorksheetContent): void {
  content.rows = content.rows.filter((row) =>
    row.cells.some((cell) => cell.regions.length > 0),
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Smallest fraction a single column may shrink to when dragging the split. */
const MIN_COL_FRACTION = 0.14;

/**
 * Normalize a column-split into exactly `length` positive ratios that sum to 1,
 * with no column thinner than `MIN_COL_FRACTION`. Drag handlers can hand us raw
 * pointer fractions; this keeps every cell usable and the grid well-formed.
 */
function clampSplit(split: number[]): number[] {
  const clamped = split.map((v) => Math.max(MIN_COL_FRACTION, Number.isFinite(v) ? v : 0));
  const sum = clamped.reduce((a, b) => a + b, 0) || 1;
  return clamped.map((v) => v / sum);
}

/** The selection patch for a single primary id (or a cleared selection). */
function selectOne(id: string | null): Pick<EditorState, "selectedId" | "selectedIds"> {
  return { selectedId: id, selectedIds: id ? [id] : [] };
}

/**
 * The reading order keyboard navigation steps through: the visible order minus
 * the CHILDREN of areas whose body doesn't render — lock-hidden ones and those
 * hidden by a false `visibleWhen`. (The area itself stays navigable: its header
 * / ghost chip has a DOM node.) Collapsed-area children are already excluded by
 * `visibleReadingOrderIds`.
 */
function navReadingOrder(state: EditorState): string[] {
  const order = visibleReadingOrderIds(state.content);
  let hidden: Set<string> | null = null;
  for (const region of walkRegions(state.content)) {
    if (region.type !== "area") continue;
    const lockHidden = region.locked === true && region.lockHidesContent === true;
    const condHidden =
      !!region.visibleWhen?.trim() &&
      !evaluateVisibleWhen(region.visibleWhen, scopeForVisibility(state.results.values())).visible;
    if (lockHidden || condHidden) {
      hidden ??= new Set();
      for (const id of descendantIds(region)) hidden.add(id);
    }
  }
  return hidden ? order.filter((id) => !hidden.has(id)) : order;
}

/**
 * Resolve a keyboard-navigation move (arrow / Home / End) to a new selection.
 * `order` is the VISIBLE reading order and `target` the destination index within
 * it. Without `extend` it single-selects the target; with `extend` it keeps the
 * far end of the current contiguous selection as a stable anchor and selects the
 * inclusive reading-order range, so Shift+Arrow / Shift+Home·End both grow and
 * shrink the selection the way a list/spreadsheet does. Always leaves edit mode.
 */
function navSelect(
  state: EditorState,
  order: string[],
  target: number,
  extend: boolean,
): EditorState {
  const id = order[target];
  if (!extend) {
    return { ...state, selectedId: id, selectedIds: [id], editingId: null };
  }
  const cur = state.selectedId ? order.indexOf(state.selectedId) : -1;
  const sel = state.selectedIds.map((s) => order.indexOf(s)).filter((i) => i >= 0);
  // Anchor = the end of the current contiguous selection opposite the primary;
  // with no usable primary the new id anchors a fresh single selection.
  const anchor =
    cur < 0 ? target : cur === Math.max(...sel) ? Math.min(...sel) : Math.max(...sel);
  const [lo, hi] = anchor <= target ? [anchor, target] : [target, anchor];
  return { ...state, selectedId: id, selectedIds: order.slice(lo, hi + 1), editingId: null };
}

/**
 * After a structural delete, drop any selected ids that no longer exist (e.g. an
 * area's children when the area was removed) and repair the primary so it stays a
 * member of the set — keeping the inspector/ribbon in sync with what's visible.
 */
function reconcileSelection(
  content: WorksheetContent,
  selectedId: string | null,
  selectedIds: string[],
): Pick<EditorState, "selectedId" | "selectedIds"> {
  const alive = new Set(readingOrderIds(content));
  const ids = selectedIds.filter((id) => alive.has(id));
  const primary =
    selectedId && alive.has(selectedId) ? selectedId : ids[ids.length - 1] ?? null;
  return { selectedId: primary, selectedIds: ids };
}

/** Every id nested inside a region (an area's children, recursively). */
function descendantIds(region: Region): string[] {
  if (region.type !== "area") return [];
  const ids: string[] = [];
  for (const child of region.regions) {
    ids.push(child.id);
    ids.push(...descendantIds(child));
  }
  return ids;
}

/**
 * The current multi-selection as a reading-order, deep-cloned snapshot — the
 * source for copy/cut (and, with the live regions, group). When a selected area
 * also has a selected descendant, the descendant is dropped from the top level
 * (the area clone already carries it), so a paste never duplicates it. Exported
 * so the keyboard handler can mirror the same snapshot to the system clipboard.
 */
export function selectedRegionsInReadingOrder(state: EditorState): Region[] {
  if (state.selectedIds.length === 0) return [];
  const order = readingOrderIds(state.content);
  const ids = [...state.selectedIds].sort(
    (a, b) => order.indexOf(a) - order.indexOf(b),
  );
  const nested = new Set<string>();
  const out: Region[] = [];
  for (const id of ids) {
    if (nested.has(id)) continue;
    const region = findRegion(state.content, id);
    if (!region) continue;
    out.push(structuredClone(region));
    for (const d of descendantIds(region)) nested.add(d);
  }
  return out;
}

/** Clone the tree, run a mutator over it, return the new tree. */
function mutate(
  content: WorksheetContent,
  fn: (next: WorksheetContent) => void,
): WorksheetContent {
  const next: WorksheetContent = structuredClone(content);
  fn(next);
  return next;
}

/**
 * Insert `regions` after the primary selection (in its container, so a paste
 * lands inside an area when an area child is selected); when nothing is
 * selectable, append a fresh single-column row. Re-ids the block and selects it.
 */
function pasteInto(state: EditorState, source: Region[]): EditorState {
  if (source.length === 0) return state;
  const fresh = reidRegions(source);
  const newIds = fresh.map((r) => r.id);
  const content = mutate(state.content, (next) => {
    const loc = state.selectedId ? locate(next, state.selectedId) : null;
    if (loc) loc.container.splice(loc.index + 1, 0, ...fresh);
    else next.rows.push(singleColumnRow(fresh));
  });
  return touched(state, content, {
    selectedId: newIds[newIds.length - 1],
    selectedIds: newIds,
    editingId: null,
  });
}

/** Trim/pad a row to exactly `width` cells (imported rows align to the grid). */
function fitRow(row: string[], width: number): string[] {
  const out = row.slice(0, width);
  while (out.length < width) out.push("");
  return out;
}

/* ------------------------------------------------------------------ *
 * Result bookkeeping
 * ------------------------------------------------------------------ */

function applyResults(state: EditorState, sheet: SheetResult): EditorState {
  const results = new Map<string, RegionResult>();
  for (const r of sheet.regions) results.set(r.id, r);
  return {
    ...state,
    results,
    calcStatus: sheet.status,
    errorCount: sheet.errorCount,
  };
}

function markStale(state: EditorState): EditorState {
  const results = new Map(state.results);
  for (const [id, r] of results) {
    if (r.status === "current") results.set(id, { ...r, status: "stale" });
  }
  return {
    ...state,
    results,
    calcStatus: state.errorCount > 0 ? "error" : "stale",
  };
}

/* ------------------------------------------------------------------ *
 * Reducer
 * ------------------------------------------------------------------ */

/** Mark the document dirty whenever content changes (drives autosave). */
function touched(
  state: EditorState,
  content: WorksheetContent,
  extra: Partial<EditorState> = {},
): EditorState {
  return { ...state, content, saveState: "unsaved", ...extra };
}

/*
 * Lock guard — locked areas are enforced HERE, at one choke point, instead of
 * inside each of the dozens of mutating actions. `mutate` deep-clones the tree,
 * so identity can't tell "untouched" from "unchanged"; the guard instead
 * value-compares every locked area's subtree before/after and rejects the whole
 * action when one changed or disappeared. The area's own `indent` is exempt
 * (indent/move reposition the block without touching protected content —
 * Mathcad also lets a locked area sit anywhere). Lock/unlock themselves and the
 * collapse toggle are the deliberate exceptions.
 */
const LOCK_EXEMPT_ACTIONS = new Set<EditorAction["type"]>([
  "LOCK_AREA",
  "UNLOCK_AREA",
  "TOGGLE_AREA",
]);

function enforceAreaLocks(
  prev: EditorState,
  next: EditorState,
  action: EditorAction,
): EditorState {
  if (next === prev) return next;
  // Never open an edit field inside a locked subtree — blocking the commit
  // alone would still let the field open and then swallow the keystrokes.
  if (
    next.editingId &&
    next.editingId !== prev.editingId &&
    lockedAncestorId(next.content, next.editingId)
  ) {
    return prev;
  }
  if (next.content === prev.content || LOCK_EXEMPT_ACTIONS.has(action.type)) return next;
  for (const area of lockedAreas(prev.content)) {
    const after = findRegion(next.content, area.id);
    if (!after) return prev;
    const strip = (r: Region): unknown => ({ ...r, indent: 0 });
    if (JSON.stringify(strip(after)) !== JSON.stringify(strip(area))) return prev;
  }
  return next;
}

export function editorReducer(
  state: EditorState,
  action: EditorAction,
): EditorState {
  const next = enforceAreaLocks(state, reduce(state, action), action);
  if (next === state || action.type === "SET_INSERTION_POINT") return next;
  // The crosshair is one-shot and positional: ANY change to content, selection,
  // or editing invalidates it (the insert that consumed it included). Cleared
  // here once, so no individual action has to remember to.
  if (
    next.insertionPoint &&
    (next.content !== state.content ||
      next.selectedId !== state.selectedId ||
      next.selectedIds !== state.selectedIds ||
      next.editingId !== state.editingId)
  ) {
    return { ...next, insertionPoint: null };
  }
  return next;
}

/**
 * The flow position the next insert should use: the crosshair when one is set,
 * else below the primary selection (append at the end with neither).
 */
export function insertTarget(state: EditorState): InsertionPoint {
  return state.insertionPoint ?? { anchorId: state.selectedId, where: "below" };
}

function reduce(
  state: EditorState,
  action: EditorAction,
): EditorState {
  switch (action.type) {
    /* ---- selection / editing ---- */
    case "SELECT":
      return { ...state, ...selectOne(action.id), editingId: null };
    case "TOGGLE_SELECT": {
      // Cmd/Ctrl-click: add to or remove from the multi-selection. Removing the
      // primary promotes the last remaining id (in click order) to primary.
      if (state.selectedIds.includes(action.id)) {
        const selectedIds = state.selectedIds.filter((id) => id !== action.id);
        const selectedId =
          state.selectedId === action.id
            ? selectedIds[selectedIds.length - 1] ?? null
            : state.selectedId;
        return { ...state, selectedId, selectedIds, editingId: null };
      }
      return {
        ...state,
        selectedId: action.id,
        selectedIds: [...state.selectedIds, action.id],
        editingId: null,
      };
    }
    case "SELECT_TO": {
      // Shift-click: select the contiguous reading-order range from the current
      // primary (the anchor) to the clicked id. Falls back to a single select
      // when there's no anchor or an id isn't found.
      const order = readingOrderIds(state.content);
      const a = state.selectedId ? order.indexOf(state.selectedId) : -1;
      const b = order.indexOf(action.id);
      if (a === -1 || b === -1) {
        return { ...state, ...selectOne(action.id), editingId: null };
      }
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      return {
        ...state,
        selectedId: action.id,
        selectedIds: order.slice(lo, hi + 1),
        editingId: null,
      };
    }
    case "SELECT_ALL": {
      const order = readingOrderIds(state.content);
      if (order.length === 0) return state;
      return {
        ...state,
        selectedId: order[order.length - 1],
        selectedIds: order,
        editingId: null,
      };
    }
    case "SELECT_IDS": {
      // Marquee selection — replace the whole set. Reading-order sorted, unknown
      // ids dropped, primary = last in reading order. Content-neutral (no
      // touched()): autosave and undo history never see a marquee drag.
      const order = readingOrderIds(state.content);
      const alive = new Set(order);
      const ids = [...new Set(action.ids)]
        .filter((id) => alive.has(id))
        .sort((a, b) => order.indexOf(a) - order.indexOf(b));
      if (ids.length === 0) return { ...state, ...selectOne(null), editingId: null };
      return {
        ...state,
        selectedId: ids[ids.length - 1],
        selectedIds: ids,
        editingId: null,
      };
    }
    case "SET_INSERTION_POINT":
      // Placing a crosshair replaces the selection (Mathcad); clearing it (null)
      // touches nothing else.
      return action.point
        ? { ...state, insertionPoint: action.point, ...selectOne(null), editingId: null }
        : { ...state, insertionPoint: null };
    case "CONVERT_REGION": {
      // Math → text in place (the Space text-detection gesture). Same id and
      // indent, so comments/selection anchors survive; stays in edit mode.
      const existing = findRegion(state.content, action.id);
      if (!existing || existing.type !== "math") return state;
      const content = mutate(state.content, (next) => {
        const loc = locate(next, action.id);
        if (!loc) return;
        const current = loc.container[loc.index];
        if (current.type !== "math") return;
        loc.container[loc.index] = {
          id: current.id,
          indent: current.indent,
          type: "text",
          text: action.text,
        };
      });
      return touched(state, content, {
        selectedId: action.id,
        selectedIds: [action.id],
        editingId: action.id,
      });
    }
    case "SELECT_STEP": {
      // Move the primary one step in visible reading order (skipping the hidden
      // children of a collapsed area). With no/lost primary, enter the list from
      // the matching end. Indices clamp at the ends (no wrap).
      const order = navReadingOrder(state);
      if (order.length === 0) return state;
      const cur = state.selectedId ? order.indexOf(state.selectedId) : -1;
      const target =
        cur < 0
          ? action.dir === "next" ? 0 : order.length - 1
          : action.dir === "next"
            ? Math.min(cur + 1, order.length - 1)
            : Math.max(cur - 1, 0);
      return navSelect(state, order, target, action.extend ?? false);
    }
    case "SELECT_EDGE": {
      const order = navReadingOrder(state);
      if (order.length === 0) return state;
      const target = action.edge === "first" ? 0 : order.length - 1;
      return navSelect(state, order, target, action.extend ?? false);
    }
    case "BEGIN_EDIT":
      // Editing is inherently single-target — collapse any multi-selection.
      return { ...state, selectedId: action.id, selectedIds: [action.id], editingId: action.id };
    case "END_EDIT":
      return { ...state, editingId: null };

    /* ---- content edits ---- */
    case "EDIT_SOURCE": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (region && region.type === "math") region.source = action.source;
      });
      return touched(state, content);
    }
    case "EDIT_AND_ADVANCE": {
      // Enter: commit the current source, then open a fresh math region on the
      // next line and edit it (Mathcad-style). Enter on a blank region just exits
      // editing — no runaway empties.
      const advance = action.source.trim() !== "";
      const region = advance ? newRegion("math") : null;
      const content = mutate(state.content, (next) => {
        const current = findRegion(next, action.id);
        if (current && current.type === "math") current.source = action.source;
        if (region) {
          const loc = locate(next, action.id);
          if (loc) loc.container.splice(loc.index + 1, 0, region);
          else next.rows.push(singleColumnRow([region]));
        }
      });
      return touched(
        state,
        content,
        region
          ? { selectedId: region.id, selectedIds: [region.id], editingId: region.id }
          : { editingId: null },
      );
    }
    case "EDIT_TEXT": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (region && region.type === "text") region.text = action.text;
      });
      return touched(state, content);
    }
    case "SET_REGION_PROP": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region) return;
        // The patch is keyed to the region's own props; assign the defined keys.
        const target = region as Record<string, unknown>;
        for (const [key, value] of Object.entries(action.patch)) {
          if (value !== undefined) target[key] = value;
        }
      });
      return touched(state, content);
    }
    case "REPLACE_CONTENT": {
      // Apply a wholesale new tree (formatting at worksheet scope, replace-all).
      // Selection is reconciled so any ids that vanished are dropped.
      return touched(state, action.content, {
        ...reconcileSelection(action.content, state.selectedId, state.selectedIds),
      });
    }

    /* ---- table edits ---- */
    case "EDIT_TABLE_CELL": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        const width = Math.max(region.columns.length, 1);
        while (region.rows.length <= action.r) region.rows.push(Array(width).fill(""));
        const row = region.rows[action.r];
        while (row.length <= action.c) row.push("");
        row[action.c] = action.source;
      });
      return touched(state, content);
    }
    case "ADD_TABLE_ROW": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        region.rows.push(Array(Math.max(region.columns.length, 1)).fill(""));
      });
      return touched(state, content);
    }
    case "DELETE_TABLE_ROW": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        if (action.r >= 0 && action.r < region.rows.length) region.rows.splice(action.r, 1);
      });
      return touched(state, content);
    }
    case "ADD_TABLE_COLUMN": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        region.columns.push({ key: newId(), label: `Column ${colToLetter(region.columns.length)}` });
        for (const row of region.rows) row.push("");
      });
      return touched(state, content);
    }
    case "DELETE_TABLE_COLUMN": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        const ci = region.columns.findIndex((col) => col.key === action.key);
        if (ci === -1) return;
        region.columns.splice(ci, 1);
        for (const row of region.rows) if (ci < row.length) row.splice(ci, 1);
      });
      return touched(state, content);
    }
    case "SET_TABLE_COLUMN": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        const column = region.columns.find((col) => col.key === action.key);
        if (!column) return;
        const target = column as Record<string, unknown>;
        for (const [key, value] of Object.entries(action.patch)) {
          // `null` clears a key (e.g. validation); `undefined` leaves it alone.
          if (value === null) delete target[key];
          else if (value !== undefined) target[key] = value;
        }
      });
      return touched(state, content);
    }
    case "SET_TABLE_SORT": {
      // Display-only view state (sort/filter never reorder `rows`, so lookups and
      // A1 references stay stable). `delete` on clear keeps JSONB free of nulls.
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        if (action.sort) region.sort = action.sort;
        else delete region.sort;
      });
      return touched(state, content);
    }
    case "SET_TABLE_FILTER": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        if (action.filter) region.filter = action.filter;
        else delete region.filter;
      });
      return touched(state, content);
    }
    case "IMPORT_TABLE_DATA": {
      // Imported Excel/CSV data (parsed + unit-inferred by the dialog) lands as
      // normal table-region content; autosave persists it via the Zod Server Action.
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        if (action.mode === "replace") {
          // New columns get fresh keys; sort/filter/ranges and the key-/count-bound
          // freeze/group keyed off the old columns no longer apply, so clear them.
          region.columns = (action.columns ?? []).map((col) => ({
            key: newId(),
            label: col.label,
            ...(col.unit ? { unit: col.unit } : {}),
          }));
          const width = Math.max(region.columns.length, 1);
          region.rows = action.rows.map((row) => fitRow(row, width));
          delete region.sort;
          delete region.filter;
          delete region.ranges;
          delete region.freeze;
          delete region.group;
        } else {
          // Append: keep existing columns/units; align each new row to the grid.
          const width = Math.max(region.columns.length, 1);
          for (const row of action.rows) region.rows.push(fitRow(row, width));
        }
      });
      return touched(state, content);
    }
    case "SET_TABLE_FREEZE": {
      // Display-only pane freeze. Clamp below the row/col count so the whole grid
      // can never be frozen (nothing would be left to scroll). Drop a zero/empty
      // freeze to keep the JSONB clean.
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        if (!action.freeze) {
          delete region.freeze;
          return;
        }
        const maxRows = Math.max(0, region.rows.length - 1);
        const maxCols = Math.max(0, region.columns.length - 1);
        const frozenRows = Math.max(0, Math.min(action.freeze.frozenRows, maxRows));
        const frozenCols = Math.max(0, Math.min(action.freeze.frozenCols, maxCols));
        if (frozenRows === 0 && frozenCols === 0) delete region.freeze;
        else region.freeze = { frozenRows, frozenCols };
      });
      return touched(state, content);
    }
    case "SET_TABLE_GROUP": {
      // Display-only grouping summary (renders below the grid from the live grid).
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "table") return;
        if (action.group) region.group = action.group;
        else delete region.group;
      });
      return touched(state, content);
    }

    /* ---- plot edits ---- */
    case "SET_PLOT_AXIS": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        // Spread the patch (which may carry `min: undefined` to clear a pin to auto).
        region[action.axis] = { ...region[action.axis], ...action.patch };
      });
      return touched(state, content);
    }
    case "ADD_PLOT_TRACE": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        region.traces.push({ id: newId(), expr: "", style: "line" });
      });
      return touched(state, content);
    }
    case "DELETE_PLOT_TRACE": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        region.traces = region.traces.filter((t) => t.id !== action.traceId);
      });
      return touched(state, content);
    }
    case "SET_PLOT_TRACE": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        const trace = region.traces.find((t) => t.id === action.traceId);
        if (trace) Object.assign(trace, action.patch);
      });
      return touched(state, content);
    }
    case "TOGGLE_PLOT_TRACE": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        const trace = region.traces.find((t) => t.id === action.traceId);
        if (trace) trace.hidden = !trace.hidden;
      });
      return touched(state, content);
    }
    case "ADD_PLOT_REFERENCE": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        (region.references ??= []).push({ id: newId(), axis: "y", value: 0 });
      });
      return touched(state, content);
    }
    case "SET_PLOT_REFERENCE": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        const ref = region.references?.find((r) => r.id === action.refId);
        if (ref) Object.assign(ref, action.patch);
      });
      return touched(state, content);
    }
    case "DELETE_PLOT_REFERENCE": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        region.references = (region.references ?? []).filter((r) => r.id !== action.refId);
      });
      return touched(state, content);
    }
    case "ADD_PLOT_ANNOTATION": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        (region.annotations ??= []).push({ id: newId(), x: 0, y: 0, text: "Note" });
      });
      return touched(state, content);
    }
    case "SET_PLOT_ANNOTATION": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        const ann = region.annotations?.find((a) => a.id === action.annId);
        if (ann) Object.assign(ann, action.patch);
      });
      return touched(state, content);
    }
    case "DELETE_PLOT_ANNOTATION": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (!region || region.type !== "plot") return;
        region.annotations = (region.annotations ?? []).filter((a) => a.id !== action.annId);
      });
      return touched(state, content);
    }

    /* ---- structural ops ---- */
    case "INSERT_REGION": {
      const region = newRegion(action.regionType);
      const content = mutate(state.content, (next) => {
        if (!action.anchorId) {
          next.rows.push(singleColumnRow([region]));
          return;
        }
        const loc = locate(next, action.anchorId);
        if (!loc) {
          next.rows.push(singleColumnRow([region]));
          return;
        }
        const at = loc.index + (action.where === "below" ? 1 : 0);
        loc.container.splice(at, 0, region);
      });
      if (action.quiet) return touched(state, content);
      const editable = region.type === "math" || region.type === "text";
      return touched(state, content, {
        selectedId: region.id,
        selectedIds: [region.id],
        editingId: editable ? region.id : null,
      });
    }
    case "INSERT_REGION_WITH_SOURCE": {
      // Like INSERT_REGION (math) but the source is set in the same mutation, so
      // the new region's id is returned synchronously in `selectedId` — no need
      // to chain an EDIT_SOURCE on an id we don't yet have. Used by the
      // Reference library's "Insert into worksheet".
      const region = newRegion("math");
      if (region.type === "math") region.source = action.source;
      const content = mutate(state.content, (next) => {
        if (!action.anchorId) {
          next.rows.push(singleColumnRow([region]));
          return;
        }
        const loc = locate(next, action.anchorId);
        if (!loc) {
          next.rows.push(singleColumnRow([region]));
          return;
        }
        const at = loc.index + (action.where === "below" ? 1 : 0);
        loc.container.splice(at, 0, region);
      });
      return touched(state, content, {
        selectedId: region.id,
        selectedIds: [region.id],
        editingId: region.id,
      });
    }
    case "INSERT_HEADING": {
      // A heading is a text region with `heading` set in the same mutation, so
      // the "+ heading" button can be a single dispatch and open it for editing
      // immediately (the new id isn't returned to the caller otherwise).
      const region = newRegion("text");
      if (region.type === "text") region.heading = 1;
      const content = mutate(state.content, (next) => {
        if (!action.anchorId) {
          next.rows.push(singleColumnRow([region]));
          return;
        }
        const loc = locate(next, action.anchorId);
        if (!loc) {
          next.rows.push(singleColumnRow([region]));
          return;
        }
        const at = loc.index + (action.where === "below" ? 1 : 0);
        loc.container.splice(at, 0, region);
      });
      return touched(state, content, {
        selectedId: region.id,
        selectedIds: [region.id],
        editingId: region.id,
      });
    }
    case "INSERT_PLOT": {
      // Like INSERT_REGION but with the chart kind set in the same mutation, so a
      // Polar / Contour / 3D ribbon button is a single dispatch (the new id isn't
      // returned to the caller otherwise).
      const region = newRegion("plot");
      if (region.type === "plot") region.kind = action.kind;
      const content = mutate(state.content, (next) => {
        if (!action.anchorId) {
          next.rows.push(singleColumnRow([region]));
          return;
        }
        const loc = locate(next, action.anchorId);
        if (!loc) {
          next.rows.push(singleColumnRow([region]));
          return;
        }
        const at = loc.index + (action.where === "below" ? 1 : 0);
        loc.container.splice(at, 0, region);
      });
      return touched(state, content, {
        selectedId: region.id,
        selectedIds: [region.id],
        editingId: null,
      });
    }
    case "INSERT_CONTROL": {
      // Like INSERT_PLOT: the ribbon's control-kind menu is a single dispatch.
      // Kind-appropriate seeds so the region renders sensibly before the
      // inspector configures it (a checkbox is boolean, a choice control needs
      // options to show); binding stays empty and out of engine scope.
      const region = newRegion("control");
      const content = mutate(state.content, (next) => {
        if (region.type === "control") {
          region.kind = action.kind;
          if (action.kind === "checkbox") {
            region.valueType = "boolean";
            region.value = false;
          } else if (action.kind === "textbox" || action.kind === "button") {
            region.valueType = "text";
            region.value = "";
          } else if (action.kind !== "slider") {
            // dropdown / combo / radio / listbox — choice controls.
            region.valueType = "text";
            region.value = "";
            region.options = [{ value: "Option 1" }, { value: "Option 2" }];
          }
        }
        if (!action.anchorId) {
          next.rows.push(singleColumnRow([region]));
          return;
        }
        const loc = locate(next, action.anchorId);
        if (!loc) {
          next.rows.push(singleColumnRow([region]));
          return;
        }
        const at = loc.index + (action.where === "below" ? 1 : 0);
        loc.container.splice(at, 0, region);
      });
      return touched(state, content, {
        selectedId: region.id,
        selectedIds: [region.id],
        editingId: null,
      });
    }
    case "CHART_TABLE_RANGE": {
      // Bridge a selected table range to a bound plot: add a named range per column
      // to the source table (each exported to scope as a vector) and insert a
      // data-mode plot referencing those names directly after the table — one undo
      // step, one autosave. A no-op for a non-table id or a degenerate selection.
      const table = findRegion(state.content, action.id);
      if (!table || table.type !== "table") return state;
      const built = buildChartFromRange(table, action.rect);
      if (!built) return state;
      const content = mutate(state.content, (next) => {
        const target = findRegion(next, action.id);
        if (target?.type === "table") {
          target.ranges = { ...(target.ranges ?? {}), ...built.ranges };
        }
        const loc = locate(next, action.id);
        if (loc) loc.container.splice(loc.index + 1, 0, built.plot);
        else next.rows.push(singleColumnRow([built.plot]));
      });
      return touched(state, content, {
        selectedId: built.plot.id,
        selectedIds: [built.plot.id],
        editingId: null,
      });
    }
    case "INSERT_INTO_CELL": {
      const region = newRegion(action.regionType);
      const content = mutate(state.content, (next) => {
        const row = next.rows.find((r) => r.id === action.rowId);
        const cell = row?.cells[action.cellIndex];
        if (cell) cell.regions.push(region);
      });
      const editable = region.type === "math" || region.type === "text";
      return touched(state, content, {
        selectedId: region.id,
        selectedIds: [region.id],
        editingId: editable ? region.id : null,
      });
    }
    case "MOVE_TO_CELL": {
      // Drag a region into a (top-level) cell, appending it — the structural
      // move that drops a region into an empty column. Mirrors MOVE_TO's
      // splice-out → relocate → prune so reading order recomputes cleanly.
      // Precondition-check on the original tree so genuine no-ops stay clean.
      const destCell = state.content.rows.find((r) => r.id === action.rowId)
        ?.cells[action.cellIndex];
      const source = locate(state.content, action.id);
      if (!destCell || !source || source.cell === destCell) return state;
      const content = mutate(state.content, (next) => {
        const cell = next.rows.find((r) => r.id === action.rowId)!.cells[action.cellIndex];
        const src = locate(next, action.id)!;
        const [moved] = src.container.splice(src.index, 1);
        cell.regions.push(moved);
        pruneEmptyRows(next);
      });
      return touched(state, content, { selectedId: action.id, selectedIds: [action.id] });
    }
    case "DELETE_REGION": {
      const content = mutate(state.content, (next) => {
        const loc = locate(next, action.id);
        if (loc) loc.container.splice(loc.index, 1);
        pruneEmptyRows(next);
      });
      return touched(state, content, {
        ...reconcileSelection(content, state.selectedId, state.selectedIds),
        editingId: state.editingId === action.id ? null : state.editingId,
      });
    }
    case "DELETE_SELECTED": {
      if (state.selectedIds.length === 0) return state;
      const ids = state.selectedIds;
      const content = mutate(state.content, (next) => {
        // Re-locate per id (indices shift as we splice); descendants of a deleted
        // area go with it, then reconcileSelection drops their ids below.
        for (const id of ids) {
          const loc = locate(next, id);
          if (loc) loc.container.splice(loc.index, 1);
        }
        pruneEmptyRows(next);
      });
      return touched(state, content, {
        selectedId: null,
        selectedIds: [],
        editingId: state.editingId && ids.includes(state.editingId) ? null : state.editingId,
      });
    }
    case "DUPLICATE_REGION": {
      const newRegionId = { current: "" };
      const content = mutate(state.content, (next) => {
        const loc = locate(next, action.id);
        if (!loc) return;
        const copy = reidRegion(structuredClone(loc.container[loc.index]));
        newRegionId.current = copy.id;
        loc.container.splice(loc.index + 1, 0, copy);
      });
      return touched(state, content, {
        ...selectOne(newRegionId.current || state.selectedId),
      });
    }
    case "DUPLICATE_SELECTED": {
      if (state.selectedIds.length === 0) return state;
      const newIds: string[] = [];
      const content = mutate(state.content, (next) => {
        for (const id of state.selectedIds) {
          const loc = locate(next, id);
          if (!loc) continue;
          const copy = reidRegion(structuredClone(loc.container[loc.index]));
          newIds.push(copy.id);
          loc.container.splice(loc.index + 1, 0, copy);
        }
      });
      if (newIds.length === 0) return state;
      return touched(state, content, { selectedId: newIds[newIds.length - 1], selectedIds: newIds });
    }
    case "COPY_SELECTED": {
      // Copy is not a content change — it must never mark the doc unsaved, so we
      // return the state directly with only the clipboard set.
      const regions = selectedRegionsInReadingOrder(state);
      if (regions.length === 0) return state;
      return { ...state, clipboard: regions };
    }
    case "CUT_SELECTED": {
      // Snapshot before deleting, then DELETE_SELECTED semantics in one step.
      const regions = selectedRegionsInReadingOrder(state);
      if (regions.length === 0) return state;
      const ids = state.selectedIds;
      const content = mutate(state.content, (next) => {
        for (const id of ids) {
          const loc = locate(next, id);
          if (loc) loc.container.splice(loc.index, 1);
        }
        pruneEmptyRows(next);
      });
      return touched(state, content, {
        clipboard: regions,
        selectedId: null,
        selectedIds: [],
        editingId: state.editingId && ids.includes(state.editingId) ? null : state.editingId,
      });
    }
    case "PASTE":
      return state.clipboard ? pasteInto(state, state.clipboard) : state;
    case "PASTE_REGIONS":
      return pasteInto(state, action.regions);
    case "GROUP_SELECTED": {
      if (state.selectedIds.length === 0) return state;
      const order = readingOrderIds(state.content);
      const ids = [...state.selectedIds].sort((a, b) => order.indexOf(a) - order.indexOf(b));
      const primary = state.selectedId ?? ids[0];
      const areaId = newId();
      let grouped = false;
      const content = mutate(state.content, (next) => {
        const anchor = locate(next, primary);
        if (!anchor) return;
        // Locate every selected region in the (clone, not-yet-mutated) tree so
        // container references and indices are stable. De-nest: skip ids inside
        // an already-collected area (the area clone carries them).
        const picks: { container: Region[]; region: Region }[] = [];
        const taken = new Set<string>();
        for (const id of ids) {
          if (taken.has(id)) continue;
          const loc = locate(next, id);
          if (!loc) continue;
          const region = loc.container[loc.index];
          picks.push({ container: loc.container, region });
          for (const d of descendantIds(region)) taken.add(d);
        }
        if (picks.length === 0) return;
        const collectedIds = new Set(picks.map((p) => p.region.id));
        // The area lands after the survivors that preceded the primary in its
        // container — a count over the original order, so the later removals
        // (which we do by reference) can't disturb it.
        const insertIndex = anchor.container
          .slice(0, anchor.index)
          .filter((r) => !collectedIds.has(r.id)).length;
        const collected = picks.map((p) => p.region); // reading order preserved
        for (const { container, region } of picks) {
          const i = container.indexOf(region);
          if (i >= 0) container.splice(i, 1);
        }
        const area: AreaRegion = {
          id: areaId,
          type: "area",
          indent: 0,
          title: "Area",
          collapsed: false,
          regions: collected,
        };
        anchor.container.splice(insertIndex, 0, area);
        pruneEmptyRows(next);
        grouped = true;
      });
      if (!grouped) return state;
      return touched(state, content, { ...selectOne(areaId), editingId: null });
    }
    case "UNGROUP_AREA": {
      const target = findRegion(state.content, action.id);
      if (!target || target.type !== "area") return state;
      const childIds = target.regions.map((r) => r.id);
      const content = mutate(state.content, (next) => {
        const loc = locate(next, action.id);
        if (!loc) return;
        const region = loc.container[loc.index];
        if (region.type !== "area") return;
        // Replace the area with its children at the same slot — children keep
        // their ids (already unique in the tree); no re-id needed.
        loc.container.splice(loc.index, 1, ...region.regions);
      });
      return touched(state, content, {
        selectedId: childIds[childIds.length - 1] ?? null,
        selectedIds: childIds,
        editingId: null,
      });
    }
    case "MOVE_REGION": {
      const content = mutate(state.content, (next) => {
        const loc = locate(next, action.id);
        if (!loc) return;
        const j = loc.index + (action.dir === "up" ? -1 : 1);
        if (j < 0 || j >= loc.container.length) return;
        const tmp = loc.container[loc.index];
        loc.container[loc.index] = loc.container[j];
        loc.container[j] = tmp;
      });
      return touched(state, content);
    }
    case "MOVE_TO": {
      if (action.id === action.targetId) return state;
      const content = mutate(state.content, (next) => {
        const src = locate(next, action.id);
        if (!src) return;
        const [moved] = src.container.splice(src.index, 1);
        const tgt = locate(next, action.targetId);
        if (!tgt) {
          // Target vanished (shouldn't happen) — put it back where it was.
          src.container.splice(src.index, 0, moved);
          return;
        }
        const at = tgt.index + (action.position === "after" ? 1 : 0);
        tgt.container.splice(at, 0, moved);
        pruneEmptyRows(next);
      });
      return touched(state, content);
    }
    case "INDENT": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (region) region.indent = clamp(region.indent + action.delta, 0, 8);
      });
      return touched(state, content);
    }
    case "INDENT_SELECTED": {
      if (state.selectedIds.length === 0) return state;
      const ids = new Set(state.selectedIds);
      const content = mutate(state.content, (next) => {
        for (const id of ids) {
          const region = findRegion(next, id);
          if (region) region.indent = clamp(region.indent + action.delta, 0, 8);
        }
      });
      return touched(state, content);
    }
    case "SET_COLUMNS": {
      const content = mutate(state.content, (next) => {
        const row = next.rows.find((r) => r.id === action.rowId);
        if (!row) return;
        const columns = action.columns;
        if (columns > row.columns) {
          while (row.cells.length < columns) row.cells.push(emptyCell());
        } else if (columns < row.columns) {
          // Merge all regions into the first cell, then pad — never lose content.
          const merged = row.cells.flatMap((c) => c.regions);
          row.cells = [{ regions: merged }];
          while (row.cells.length < columns) row.cells.push(emptyCell());
        }
        row.columns = columns;
        row.split = undefined;
      });
      return touched(state, content);
    }
    case "SET_SPLIT": {
      const target = state.content.rows.find((r) => r.id === action.rowId);
      // Single-column rows have no split; a mismatched length is ignored.
      if (!target || target.columns < 2 || action.split.length !== target.columns) {
        return state;
      }
      const content = mutate(state.content, (next) => {
        const row = next.rows.find((r) => r.id === action.rowId)!;
        row.split = clampSplit(action.split);
      });
      return touched(state, content);
    }
    case "TOGGLE_ROW_BREAK": {
      // A hard page break falls *before* a row. The first row can't carry one
      // (nothing precedes page 1), so toggling it there is a no-op. Clearing
      // deletes the flag to keep the JSONB free of `false`.
      const idx = state.content.rows.findIndex((r) => r.id === action.rowId);
      if (idx <= 0) return state;
      const content = mutate(state.content, (next) => {
        const row = next.rows[idx];
        if (row.breakBefore) delete row.breakBefore;
        else row.breakBefore = true;
      });
      return touched(state, content);
    }
    case "TOGGLE_SPAN": {
      const content = mutate(state.content, (next) => {
        const loc = locate(next, action.id);
        if (!loc || !loc.cell) return; // areas: span not supported this pass
        const alreadySpans =
          loc.row.columns === 1 && loc.container.length === 1;
        if (alreadySpans) return;
        const rowIndex = next.rows.indexOf(loc.row);
        const [region] = loc.container.splice(loc.index, 1);
        next.rows.splice(rowIndex + 1, 0, singleColumnRow([region]));
        pruneEmptyRows(next);
      });
      return touched(state, content, { ...selectOne(action.id) });
    }
    case "TOGGLE_AREA": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (region && region.type === "area") region.collapsed = !region.collapsed;
      });
      return touched(state, content);
    }
    /*
     * Lock / unlock an area (Mathcad "Protect", soft — see area-lock.ts). These
     * two are the only actions allowed to write inside a locked subtree (the
     * lock guard in `editorReducer` exempts them); unlocking clears the hash so
     * re-locking always sets a fresh password. Locking also drops any selection
     * or editing that sits inside the newly frozen subtree.
     */
    case "LOCK_AREA": {
      const target = findRegion(state.content, action.id);
      if (!target || target.type !== "area" || target.locked) return state;
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (region && region.type === "area") {
          region.locked = true;
          // Absent, not false — the JSONB stays free of dead flags.
          if (action.hideContents === true) region.lockHidesContent = true;
          else delete region.lockHidesContent;
          if (action.passwordHash) region.passwordHash = action.passwordHash;
          else delete region.passwordHash;
        }
      });
      const inside = new Set([action.id, ...descendantIds(target)]);
      const selectedIds = state.selectedIds.filter((id) => !inside.has(id) || id === action.id);
      return touched(state, content, {
        selectedIds,
        selectedId:
          state.selectedId && inside.has(state.selectedId) && state.selectedId !== action.id
            ? action.id
            : state.selectedId,
        editingId: state.editingId && inside.has(state.editingId) ? null : state.editingId,
      });
    }
    case "UNLOCK_AREA": {
      const target = findRegion(state.content, action.id);
      if (!target || target.type !== "area" || !target.locked) return state;
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (region && region.type === "area") {
          delete region.locked;
          delete region.lockHidesContent;
          delete region.passwordHash;
        }
      });
      return touched(state, content);
    }
    case "SET_AREA_VISIBLE_WHEN": {
      const content = mutate(state.content, (next) => {
        const region = findRegion(next, action.id);
        if (region && region.type === "area") {
          const expr = action.expr.trim();
          if (expr) region.visibleWhen = expr;
          else delete region.visibleWhen;
        }
      });
      return touched(state, content);
    }

    /* ---- engine + status ---- */
    case "SET_RESULTS":
      return applyResults(state, action.sheet);
    case "MARK_STALE":
      return markStale(state);
    case "SET_CALC_MODE":
      return { ...state, calcMode: action.mode };
    case "SET_SAVE_STATE":
      return { ...state, saveState: action.state };
    case "SET_UNITS":
      return { ...state, unitsSystem: action.system };
    case "SET_ZOOM":
      return { ...state, zoom: clamp(action.zoom, 0.5, 2) };

    /* ---- ui chrome ---- */
    case "TOGGLE_LEFT":
      return { ...state, ui: { ...state.ui, leftOpen: !state.ui.leftOpen } };
    case "SET_LEFT_TAB":
      return { ...state, ui: { ...state.ui, leftTab: action.tab, leftOpen: true } };
    case "TOGGLE_RIGHT":
      return { ...state, ui: { ...state.ui, rightOpen: !state.ui.rightOpen } };
    case "TOGGLE_KEYPAD":
      return { ...state, ui: { ...state.ui, keypadOpen: !state.ui.keypadOpen } };
    case "SET_KEYPAD":
      return { ...state, ui: { ...state.ui, keypadOpen: action.open } };
    case "TOGGLE_PROBLEMS":
      return { ...state, ui: { ...state.ui, problemsOpen: !state.ui.problemsOpen } };
    case "SET_RIBBON_TAB":
      return { ...state, ui: { ...state.ui, ribbonTab: action.tab } };
    case "TOGGLE_RIBBON":
      return {
        ...state,
        ui: { ...state.ui, ribbonCollapsed: !state.ui.ribbonCollapsed },
      };
    case "OPEN_REFERENCE":
      return {
        ...state,
        ui: { ...state.ui, referenceOpen: true, referenceKind: action.kind },
      };
    case "CLOSE_REFERENCE":
      return { ...state, ui: { ...state.ui, referenceOpen: false } };
    case "OPEN_EXPORT":
      return { ...state, ui: { ...state.ui, exportOpen: true } };
    case "CLOSE_EXPORT":
      return { ...state, ui: { ...state.ui, exportOpen: false } };
    case "TOGGLE_RIGHT_PANEL":
      return {
        ...state,
        ui: {
          ...state.ui,
          // Re-clicking the active drawer's button closes it; otherwise switch.
          rightPanel: state.ui.rightPanel === action.panel ? "none" : action.panel,
        },
      };
    case "CLOSE_RIGHT_PANEL":
      return { ...state, ui: { ...state.ui, rightPanel: "none" } };
    case "OPEN_DIALOG":
      return { ...state, ui: { ...state.ui, activeDialog: action.dialog } };
    case "CLOSE_DIALOG":
      return { ...state, ui: { ...state.ui, activeDialog: null } };

    default:
      return state;
  }
}

/* ------------------------------------------------------------------ *
 * Initial state
 * ------------------------------------------------------------------ */

export function initEditorState(args: {
  content: WorksheetContent;
  calcMode: CalcMode;
  unitsSystem: UnitsSystem;
}): EditorState {
  return {
    content: args.content,
    results: new Map(),
    insertionPoint: null,
    selectedId: null,
    selectedIds: [],
    editingId: null,
    clipboard: null,
    calcMode: args.calcMode,
    calcStatus: "current",
    errorCount: 0,
    saveState: "saved",
    unitsSystem: args.unitsSystem,
    zoom: 1,
    ui: {
      leftOpen: true,
      leftTab: "outline",
      rightOpen: true,
      ribbonTab: "Home",
      ribbonCollapsed: false,
      referenceOpen: false,
      referenceKind: "FUNCTIONS",
      exportOpen: false,
      rightPanel: "none",
      keypadOpen: true, // docked math toolbar starts expanded (persistent lower toolbar)
      problemsOpen: false, // Problems toolbar starts collapsed; opened from the status bar
      activeDialog: null,
    },
  };
}
