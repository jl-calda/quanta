"use client";

import { findAreaOf, findRegion, findRowOf } from "@/lib/worksheet/flatten";
import type { ControlKind, MathRegion, PlotKind, PlotRegion, RegionType } from "@/lib/worksheet/content";
import { useEditor } from "../state/editor-provider";
import type { CalcMode, EditorDialogKind, UnitsSystem } from "../state/editor-reducer"
import { insertTarget } from "../state/editor-reducer";
import { updateLayoutSettings } from "@/server/actions/page";
import { useComments } from "../comments/comments-provider";
import {
  insertIntoActiveField,
  matrixLatex,
  matrixSource,
  MATRIX_TEMPLATES,
  OPERATOR_TEMPLATES,
  type MatrixOpKey,
  type OperatorKey,
} from "../math-entry";

/**
 * Selection state the ribbon reflects — controls read this to render the right
 * active/value/enabled state for the current selection (Func §5.2: "controls
 * reflect the current selection").
 */
export interface RibbonSelection {
  hasSelection: boolean;
  regionType: RegionType | null;
  isMath: boolean;
  isPlot: boolean;
  /** The selected plot's legend is shown (drives the contextual Legend toggle). */
  plotLegend: boolean;
  /** A math region is open for editing (its field is the natural-entry target). */
  isEditingMath: boolean;
  decimals: number;
  showSteps: boolean;
  border: boolean;
  columns: 1 | 2 | 3;
  /** Selection is a top-level cell region, so "span all columns" applies. */
  canSpan: boolean;
  /** The selected region's row carries a hard page break. */
  hasPageBreak: boolean;
  /** A page break can be toggled on the selection's row (editable, not the first row). */
  canPageBreak: boolean;
  calcMode: CalcMode;
  unitsSystem: UnitsSystem;
  /** Worksheet math base size / line-spacing multiplier (layout_settings). */
  mathSize: number;
  lineSpacing: number;
  /** The comments drawer is the active right panel. */
  commentsOpen: boolean;
  /** The area the selection targets (itself or nearest enclosing), for Lock area. */
  areaId: string | null;
  /** That target area is currently locked (the button reads Unlock). */
  areaLocked: boolean;
  /** Something is on the session clipboard, so Paste applies. */
  canPaste: boolean;
  canEdit: boolean;
  canComment: boolean;
}

/** The line-spacing ladder the ribbon stepper walks (multipliers over density). */
export const LINE_SPACINGS = [0.9, 1, 1.15, 1.25, 1.5, 1.75, 2];

/**
 * The ribbon's typed command surface — every control fires one of these. They
 * map onto the editor reducer, the provider's calc helpers, or the shared
 * math-entry bridge; targets are derived from the current selection and mutating
 * commands are gated on role.
 */
export interface RibbonCommands {
  insertRegion: (type: RegionType) => void;
  /** Worksheet-wide math size (px) / line-spacing multiplier — persisted. */
  setMathSize: (n: number) => void;
  setLineSpacing: (x: number) => void;
  /** Insert a plot of a specific kind (Polar / Contour / 3D ribbon buttons). */
  insertPlot: (kind: PlotKind) => void;
  /** Insert an input control of a specific kind (Insert-tab control menu). */
  insertControl: (kind: ControlKind) => void;
  /** Insert a heading text region (outline "+ heading" twin on the Insert tab). */
  insertHeading: () => void;
  /** Add a trace to the selected plot (contextual Plot tab). */
  addPlotTrace: () => void;
  /** Toggle the selected plot's legend (contextual Plot tab). */
  togglePlotLegend: () => void;
  insertOp: (key: OperatorKey) => void;
  insertMatrixOp: (key: MatrixOpKey) => void;
  insertMatrix: (rows: number, cols: number) => void;
  setDecimals: (n: number) => void;
  toggleShowSteps: () => void;
  toggleBorder: () => void;
  setUnitsSystem: (system: UnitsSystem) => void;
  indent: (delta: 1 | -1) => void;
  setColumns: (columns: 1 | 2 | 3) => void;
  toggleSpan: () => void;
  /** Toggle a hard page break before the selection's row (Document tab). */
  togglePageBreak: () => void;
  setMode: (mode: CalcMode) => void;
  recalculate: () => void;
  recalculateToHere: () => void;
  openFunctions: () => void;
  openUnits: () => void;
  openConstants: () => void;
  /** Open a centrally-hosted editor dialog (formatting / insert symbol / utility). */
  openDialog: (kind: EditorDialogKind) => void;
  openComments: () => void;
  toggleComments: () => void;
  newComment: () => void;
  /** Session-clipboard region ops (Home tab; the keyboard handler mirrors ⌘C/X/V). */
  copySelected: () => void;
  cutSelected: () => void;
  paste: () => void;
  /** Open the Lock/Unlock dialog for the selection's target area (Review tab). */
  lockArea: () => void;
  setTab: (tab: string) => void;
}

/** Evaluation glyphs aren't standalone formulas — start an empty region instead. */
const FRAGMENT_KEYS = new Set<OperatorKey>(["assign", "evaluate", "global"]);

/**
 * `useRibbonCommands` — the ribbon's command dispatcher + reflected selection.
 * Centralizing it here keeps the tab components declarative (they call `cmd.*`
 * and read `sel.*`) and keeps the typed-command contract in one tested place.
 */
export function useRibbonCommands(): { cmd: RibbonCommands; sel: RibbonSelection } {
  const { state, dispatch, canEdit, recalculate, recalculateToHere, setMode, worksheetId, layoutSettings, setLayoutSettings } = useEditor();
  const { canComment } = useComments();

  const selected = state.selectedId ? findRegion(state.content, state.selectedId) : undefined;
  const selectedMath: MathRegion | undefined =
    selected?.type === "math" ? selected : undefined;
  const selectedPlot: PlotRegion | undefined =
    selected?.type === "plot" ? selected : undefined;
  const editing = state.editingId ? findRegion(state.content, state.editingId) : undefined;
  const row = state.selectedId ? findRowOf(state.content, state.selectedId) : null;
  const targetArea = state.selectedId ? findAreaOf(state.content, state.selectedId) : null;
  const isTopLevel =
    !!row && row.cells.some((c) => c.regions.some((r) => r.id === state.selectedId));
  // A break sits before a row; the first row can't carry one (nothing precedes page 1).
  const rowIndex = row ? state.content.rows.indexOf(row) : -1;

  const sel: RibbonSelection = {
    hasSelection: !!selected,
    regionType: selected?.type ?? null,
    isMath: !!selectedMath,
    isPlot: !!selectedPlot,
    plotLegend: selectedPlot?.legend ?? false,
    isEditingMath: editing?.type === "math",
    decimals: selectedMath?.format?.decimals ?? 2,
    showSteps: selectedMath?.display?.substituted ?? false,
    border: selected?.border ?? false,
    columns: row?.columns ?? 1,
    canSpan: canEdit && isTopLevel,
    hasPageBreak: row?.breakBefore === true,
    canPageBreak: canEdit && rowIndex > 0,
    calcMode: state.calcMode,
    unitsSystem: state.unitsSystem,
    mathSize: layoutSettings.mathSize,
    lineSpacing: layoutSettings.lineSpacing,
    commentsOpen: state.ui.rightPanel === "comments",
    areaId: targetArea?.id ?? null,
    areaLocked: targetArea?.locked === true,
    canPaste: !!state.clipboard && state.clipboard.length > 0,
    canEdit,
    canComment,
  };

  const insertRegion = (type: RegionType) => {
    if (!canEdit) return;
    dispatch({ type: "INSERT_REGION", regionType: type, ...insertTarget(state) });
  };

  const insertPlot = (kind: PlotKind) => {
    if (!canEdit) return;
    dispatch({ type: "INSERT_PLOT", kind, ...insertTarget(state) });
  };

  const insertControl = (kind: ControlKind) => {
    if (!canEdit) return;
    dispatch({ type: "INSERT_CONTROL", kind, ...insertTarget(state) });
  };

  const insertHeading = () => {
    if (!canEdit) return;
    dispatch({ type: "INSERT_HEADING", ...insertTarget(state) });
  };

  const addPlotTrace = () => {
    if (!canEdit || !selectedPlot) return;
    dispatch({ type: "ADD_PLOT_TRACE", id: selectedPlot.id });
  };

  const togglePlotLegend = () => {
    if (!canEdit || !selectedPlot) return;
    dispatch({ type: "SET_REGION_PROP", id: selectedPlot.id, patch: { legend: !selectedPlot.legend } });
  };

  const insertOp = (key: OperatorKey) => {
    if (!canEdit) return;
    const tpl = OPERATOR_TEMPLATES[key];
    if (insertIntoActiveField({ latex: tpl.latex, text: tpl.source })) return;
    // Nothing focused: open a fresh region. Seed it for structural operators;
    // evaluation glyphs alone aren't a formula, so just start an empty region.
    if (FRAGMENT_KEYS.has(key)) {
      dispatch({ type: "INSERT_REGION", regionType: "math", ...insertTarget(state) });
    } else {
      dispatch({ type: "INSERT_REGION_WITH_SOURCE", source: tpl.source, ...insertTarget(state) });
    }
  };

  const insertMatrixOp = (key: MatrixOpKey) => {
    if (!canEdit) return;
    const tpl = MATRIX_TEMPLATES[key];
    if (insertIntoActiveField({ latex: tpl.latex, text: tpl.source })) return;
    dispatch({ type: "INSERT_REGION_WITH_SOURCE", source: tpl.source, ...insertTarget(state) });
  };

  const insertMatrix = (rows: number, cols: number) => {
    if (!canEdit) return;
    if (insertIntoActiveField({ latex: matrixLatex(rows, cols), text: matrixSource(rows, cols) })) return;
    dispatch({ type: "INSERT_REGION_WITH_SOURCE", source: matrixSource(rows, cols), ...insertTarget(state) });
  };

  const setDecimals = (n: number) => {
    if (!canEdit || !selectedMath) return;
    const decimals = Math.max(0, Math.min(6, n));
    dispatch({ type: "SET_REGION_PROP", id: selectedMath.id, patch: { format: { ...selectedMath.format, decimals } } });
  };

  // Worksheet-wide typography (layout_settings) — applied live via the canvas
  // CSS variables and persisted through the same Server Action the dialogs use.
  const persistLayout = (patch: Partial<typeof layoutSettings>) => {
    if (!canEdit) return;
    const next = { ...layoutSettings, ...patch };
    setLayoutSettings(next);
    void updateLayoutSettings({ id: worksheetId, layoutSettings: next });
  };
  const setMathSize = (n: number) => persistLayout({ mathSize: Math.max(14, Math.min(28, Math.round(n))) });
  const setLineSpacing = (x: number) => {
    // Snap to the nearest offered step so the stepper walks the ladder.
    const snapped = LINE_SPACINGS.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
    persistLayout({ lineSpacing: snapped });
  };

  const toggleShowSteps = () => {
    if (!canEdit || !selectedMath) return;
    const cur = selectedMath.display?.substituted ?? false;
    dispatch({ type: "SET_REGION_PROP", id: selectedMath.id, patch: { display: { ...selectedMath.display, substituted: !cur } } });
  };

  const toggleBorder = () => {
    if (!canEdit || !selected) return;
    dispatch({ type: "SET_REGION_PROP", id: selected.id, patch: { border: !(selected.border ?? false) } });
  };

  const setUnitsSystem = (system: UnitsSystem) => dispatch({ type: "SET_UNITS", system });

  const indent = (delta: 1 | -1) => {
    if (!canEdit || !state.selectedId) return;
    // A multi-selection indents as a group; a lone selection indents itself.
    if (state.selectedIds.length > 1) dispatch({ type: "INDENT_SELECTED", delta });
    else dispatch({ type: "INDENT", id: state.selectedId, delta });
  };

  const setColumns = (columns: 1 | 2 | 3) => {
    if (!canEdit || !row) return;
    dispatch({ type: "SET_COLUMNS", rowId: row.id, columns });
  };

  const toggleSpan = () => {
    if (!canEdit || !state.selectedId) return;
    dispatch({ type: "TOGGLE_SPAN", id: state.selectedId });
  };

  const togglePageBreak = () => {
    if (!canEdit || !row) return;
    dispatch({ type: "TOGGLE_ROW_BREAK", rowId: row.id });
  };

  const recalcToHere = () => {
    if (state.selectedId) recalculateToHere(state.selectedId);
    else recalculate();
  };

  const openReference = (kind: "FUNCTIONS" | "UNITS" | "CONSTANTS") =>
    dispatch({ type: "OPEN_REFERENCE", kind });

  const openDialog = (kind: EditorDialogKind) =>
    dispatch({ type: "OPEN_DIALOG", dialog: { kind, regionId: state.selectedId } });

  const openComments = () => {
    if (state.ui.rightPanel !== "comments") dispatch({ type: "TOGGLE_RIGHT_PANEL", panel: "comments" });
  };

  const cmd: RibbonCommands = {
    insertRegion,
    insertPlot,
    insertControl,
    insertHeading,
    addPlotTrace,
    togglePlotLegend,
    insertOp,
    insertMatrixOp,
    insertMatrix,
    setDecimals,
    setMathSize,
    setLineSpacing,
    toggleShowSteps,
    toggleBorder,
    setUnitsSystem,
    indent,
    setColumns,
    toggleSpan,
    togglePageBreak,
    setMode,
    recalculate,
    recalculateToHere: recalcToHere,
    openFunctions: () => openReference("FUNCTIONS"),
    openUnits: () => openReference("UNITS"),
    openConstants: () => openReference("CONSTANTS"),
    openDialog,
    openComments,
    toggleComments: () => dispatch({ type: "TOGGLE_RIGHT_PANEL", panel: "comments" }),
    newComment: () => {
      if (canComment) openComments();
    },
    copySelected: () => dispatch({ type: "COPY_SELECTED" }),
    cutSelected: () => {
      if (canEdit) dispatch({ type: "CUT_SELECTED" });
    },
    paste: () => {
      if (canEdit) dispatch({ type: "PASTE" });
    },
    lockArea: () => {
      if (canEdit && targetArea) {
        dispatch({ type: "OPEN_DIALOG", dialog: { kind: "lockArea", regionId: targetArea.id } });
      }
    },
    setTab: (tab: string) => dispatch({ type: "SET_RIBBON_TAB", tab }),
  };

  return { cmd, sel };
}
