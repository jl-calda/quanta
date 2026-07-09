"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Dispatch } from "react";
import type { AreaRegion, Region } from "@/lib/worksheet/content";
import {
  evaluateVisibleWhen,
  scopeForVisibility,
  type AreaVisibility,
} from "@/lib/worksheet/area-visibility";
import { useEditor } from "../state/editor-provider";
import type { EditorAction } from "../state/editor-reducer";
import { Icon, type IconName } from "../icons";
import { regionDomId } from "../scroll-to-region";
import { MathRegionView } from "./math-region";
import { TextRegionView } from "./text-region";
import { TableRegionView } from "./table-region";
import { PlotRegionView } from "./plot-region";
import { ControlRegionView } from "./control-region";
import { SolveRegionView } from "./solve-region";
import { ProgramRegionView } from "./program-region";
import { SweepRegionView } from "./sweep-region";
import { GenericRegionView, ImageRegionView } from "./render-only";
import { applyModifierSelect } from "./region-select";
import { RegionCommentMarker } from "../comments/region-comment-marker";
import type { RegionRenderProps } from "./types";

/**
 * RegionItem — a single region with its full chrome: selection + editing
 * states, indent guide, reorder (drag handle), the selection toolbar
 * (outdent/indent/span/border/⋮), and the inter-region "insert below" affordance.
 * Recursion lives here (an area renders its children through RegionItem), so the
 * type-specific views stay presentational and import-cycle-free.
 */
/**
 * The area's `visibleWhen` verdict, or null when it has no condition. Evaluated
 * against the current results (stale values included, so nothing flashes during
 * a recalc); a broken condition keeps the area visible and carries the message.
 */
function useAreaVisibility(region: Region): AreaVisibility | null {
  const { state } = useEditor();
  const expr = region.type === "area" ? region.visibleWhen?.trim() : undefined;
  return useMemo(() => {
    if (!expr) return null;
    return evaluateVisibleWhen(expr, scopeForVisibility(state.results.values()));
  }, [expr, state.results]);
}

export function RegionItem({ region }: { region: Region }) {
  const { state, dispatch, canEdit } = useEditor();
  const visibility = useAreaVisibility(region);
  const inSelection = state.selectedIds.includes(region.id);
  const isPrimary = state.selectedId === region.id;
  const multiActive = state.selectedIds.length > 1;
  const editing = state.editingId === region.id;
  const result = state.results.get(region.id);
  const isError = result?.status === "error";

  const [dropPos, setDropPos] = useState<null | "before" | "after">(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Zero-shift editing: KaTeX (committed) and MathLive (editing) wrap the same
  // content in slightly different struts, so the edit box can be a few px
  // shorter. Remember the committed height and pin it as min-height while
  // editing — entering/leaving edit mode then never moves any other line.
  // Content that genuinely grows mid-edit (a new fraction) may still expand.
  const committedHeight = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!editing && wrapRef.current) committedHeight.current = wrapRef.current.offsetHeight;
  });

  // Roving-tabindex focus: keep DOM focus on the lone primary selection (and not
  // while editing — the field owns focus then) so arrow-key navigation and the
  // design-system focus ring follow the selection. Guarded to the canvas so it
  // never steals focus from the inspector, a dialog, the outline search, or a math
  // field. `el.focus()`'s default block:nearest scroll is a no-op when already
  // visible (mouse selects) and brings an off-screen keyboard target into view.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !isPrimary || editing || multiActive) return;
    const active = document.activeElement;
    const inCanvas =
      !active || active === document.body || (active instanceof HTMLElement && !!active.closest(".region"));
    if (inCanvas && active !== el) el.focus();
  }, [isPrimary, editing, multiActive]);

  // The single click decider for a region (the type views no longer intercept):
  // a plain click on an inline-editable region begins editing anywhere in its
  // box — padding and error state included (Mathcad's click-and-edit) — while
  // modifier clicks keep multi-select and everything else selects for the
  // inspector/toolbar. The grip is a reorder affordance: a stray click on it
  // selects, never edits.
  const inlineEditable = canEdit && (region.type === "math" || region.type === "text");
  const onClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if ((e.target as HTMLElement).closest(".reorder")) {
      if (!editing) dispatch({ type: "SELECT", id: region.id });
      return;
    }
    if (applyModifierSelect(e, region.id, dispatch, multiActive)) return;
    if (editing) return;
    if (inlineEditable) dispatch({ type: "BEGIN_EDIT", id: region.id });
    else dispatch({ type: "SELECT", id: region.id });
  };

  const onDragOver = (e: React.DragEvent) => {
    if (!canEdit) return;
    if (!e.dataTransfer.types.includes("text/region-id")) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    setDropPos(e.clientY < rect.top + rect.height / 2 ? "before" : "after");
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    // Stop the drop bubbling to the owning cell — a region-relative move and a
    // cell append must never both fire for one drop.
    e.stopPropagation();
    const dragged = e.dataTransfer.getData("text/region-id");
    const pos = dropPos;
    setDropPos(null);
    if (dragged && dragged !== region.id && pos) {
      dispatch({ type: "MOVE_TO", id: dragged, targetId: region.id, position: pos });
    }
  };

  const className =
    "region" +
    (inlineEditable ? " region--inline" : "") +
    (inSelection ? " is-selected" : "") +
    (editing ? " is-editing" : "") +
    (isError ? " is-error" : "");

  // A `visibleWhen` that settles false removes the area for viewers and print
  // entirely — its regions still compute. An EDITOR instead gets a one-line
  // ghost chip: fully hiding it would orphan the area (no DOM → no selection →
  // no way back to the inspector to change the condition).
  const hiddenByCondition = visibility ? !visibility.visible : false;
  if (hiddenByCondition && !canEdit) return null;
  if (hiddenByCondition && region.type === "area") {
    return (
      <div
        ref={wrapRef}
        id={regionDomId(region.id)}
        className={className}
        tabIndex={isPrimary ? 0 : -1}
        aria-selected={inSelection}
        onClick={(e) => {
          e.stopPropagation();
          if (!applyModifierSelect(e, region.id, dispatch, multiActive)) {
            dispatch({ type: "SELECT", id: region.id });
          }
        }}
        style={{
          position: "relative",
          marginLeft: `calc(${region.indent} * var(--ws-indent))`,
          padding: "var(--ws-region-pad-y) var(--ws-region-pad-x)",
        }}
      >
        <span
          title={`Hidden by its condition: ${region.visibleWhen ?? ""}. Readers and print don't see this line.`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            font: "italic 12px/1.6 var(--font-sans)",
            color: "var(--text-muted)",
          }}
        >
          <Icon name="eye" size={13} />
          {region.title} — hidden while {region.visibleWhen} is false
        </span>
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      id={regionDomId(region.id)}
      className={className}
      // Roving tabindex: only the primary selection is in the Tab order; the rest
      // stay click/script focusable (-1) so arrow nav and the focus ring work.
      tabIndex={isPrimary ? 0 : -1}
      aria-selected={inSelection}
      onClick={onClick}
      onDragOver={onDragOver}
      onDragLeave={() => setDropPos(null)}
      onDrop={onDrop}
      style={{
        position: "relative",
        marginLeft: `calc(${region.indent} * var(--ws-indent))`,
        padding: "var(--ws-region-pad-y) var(--ws-region-pad-x)",
        ...(editing && committedHeight.current
          ? { minHeight: committedHeight.current, display: "flex", alignItems: "center" }
          : null),
      }}
    >
      {region.indent > 0 && <span className="indent-guide" />}
      {dropPos && <DropLine where={dropPos} />}

      {canEdit && (
        <span
          className="reorder"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData("text/region-id", region.id);
            e.dataTransfer.effectAllowed = "move";
          }}
          title="Drag to reorder"
          style={{ position: "absolute", left: -20, top: "var(--ws-region-pad-y)", color: "var(--text-muted)", cursor: "grab", display: "inline-flex" }}
        >
          <Icon name="grip" size={15} />
        </span>
      )}

      <RegionBody region={region} result={result} selected={isPrimary} multiActive={multiActive} editing={editing} canEdit={canEdit} dispatch={dispatch} />

      {/* Comment-count marker — surfaced for every role (a reviewer sees it too);
          gated by open count, not edit rights. Hidden while editing this region. */}
      {!editing && <RegionCommentMarker region={region} />}

      {/* Per-region tools only for a lone selection; a multi-selection uses the
          canvas group bar instead. */}
      {canEdit && isPrimary && !multiActive && !editing && (
        <SelectionToolbar region={region} dispatch={dispatch} />
      )}
    </div>
  );
}

function DropLine({ where }: { where: "before" | "after" }) {
  return (
    <span
      style={{
        position: "absolute",
        left: 4,
        right: 4,
        top: where === "before" ? -1 : undefined,
        bottom: where === "after" ? -1 : undefined,
        height: 2,
        background: "var(--accent)",
        borderRadius: 1,
        zIndex: 7,
      }}
    />
  );
}

/* ------------------------------------------------------------------ *
 * Type dispatch (+ recursive area)
 * ------------------------------------------------------------------ */

function RegionBody(props: RegionRenderProps) {
  const { region } = props;
  switch (region.type) {
    case "math":
      return <MathRegionView {...props} region={region} />;
    case "text":
      return <TextRegionView {...props} region={region} />;
    case "area":
      return <AreaFrame {...props} region={region} />;
    case "table":
      return <TableRegionView {...props} region={region} />;
    case "plot":
      return <PlotRegionView {...props} region={region} />;
    case "image":
      return <ImageRegionView {...props} region={region} />;
    case "control":
      return <ControlRegionView {...props} region={region} />;
    case "solve":
      return <SolveRegionView {...props} region={region} />;
    case "program":
      return <ProgramRegionView {...props} region={region} />;
    case "sweep":
      return <SweepRegionView {...props} region={region} />;
    default:
      return <GenericRegionView {...props} region={region} />;
  }
}

function AreaFrame({ region, canEdit, dispatch }: RegionRenderProps<AreaRegion>) {
  const count = region.regions.length;
  const locked = region.locked === true;
  const hidden = locked && region.lockHidesContent === true;
  const visibility = useAreaVisibility(region);

  return (
    <div
      style={{
        border: "1px solid var(--border-hairline)",
        borderRadius: "var(--radius-md)",
        overflow: "hidden",
        background: "color-mix(in srgb, var(--surface-chrome) 40%, var(--surface-paper))",
      }}
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
          dispatch({ type: "TOGGLE_AREA", id: region.id });
        }}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "var(--ws-area-head-y) 12px",
          borderBottom: region.collapsed ? "none" : "1px solid var(--border-hairline)",
          background: "var(--surface-chrome)",
          cursor: "pointer",
        }}
      >
        <span style={{ color: "var(--text-muted)", display: "inline-flex" }}>
          <Icon name={region.collapsed ? "chevR" : "chevD"} size={16} />
        </span>
        <AreaTitle region={region} canEdit={canEdit && !locked} dispatch={dispatch} />
        {locked && (
          <span
            title={hidden ? "Locked — contents hidden until unlocked" : "Locked — contents can't be edited"}
            aria-label="Area is locked"
            style={{ color: "var(--text-muted)", display: "inline-flex" }}
          >
            <Icon name="lock" size={13} />
          </span>
        )}
        {visibility?.error && (
          <span
            title={visibility.error}
            aria-label="Visibility condition problem"
            style={{ color: "var(--status-warning)", display: "inline-flex" }}
          >
            <Icon name="alertTri" size={13} />
          </span>
        )}
        <span
          style={{
            font: "11px/1 var(--font-sans)",
            color: "var(--text-muted)",
            background: "var(--surface-raised)",
            border: "1px solid var(--border-hairline)",
            borderRadius: "var(--radius-full)",
            padding: "2px 7px",
          }}
        >
          {count} {count === 1 ? "region" : "regions"}
        </span>
        {canEdit && !locked && (
          <button
            title="Ungroup area"
            aria-label="Ungroup area"
            onClick={(e) => {
              e.stopPropagation();
              dispatch({ type: "UNGROUP_AREA", id: region.id });
            }}
            style={{
              marginLeft: "auto",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 22,
              height: 22,
              border: "none",
              background: "transparent",
              borderRadius: "var(--radius-sm)",
              color: "var(--text-muted)",
              cursor: "pointer",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-hover)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          >
            <Icon name="area" size={14} />
          </button>
        )}
      </div>
      {/* A lock-hidden body renders a single quiet line in place of its regions —
          they still compute; this is a display veil, not `disabled`. */}
      {!region.collapsed && hidden && (
        <div
          style={{
            padding: "var(--ws-area-body-y) 12px",
            font: "italic 12px/1.6 var(--font-sans)",
            color: "var(--text-muted)",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Icon name="lock" size={12} />
          Contents hidden while locked
        </div>
      )}
      {!region.collapsed && !hidden && (
        <div style={{ padding: "var(--ws-area-body-y) 12px", display: "flex", flexDirection: "column", gap: 2 }}>
          {region.regions.map((child) => (
            <RegionItem key={child.id} region={child} />
          ))}
          {count === 0 && canEdit && !locked && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                dispatch({ type: "INSERT_REGION", regionType: "math", anchorId: region.id, where: "below" });
              }}
              style={{
                alignSelf: "flex-start",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                border: "none",
                background: "none",
                color: "var(--accent)",
                font: "500 12px/1 var(--font-sans)",
                cursor: "pointer",
                padding: "4px 0",
              }}
            >
              <Icon name="plusSm" size={13} /> Add a region
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Inline-editable area title — looks like the header label until focused, then
 * edits in place (commit on Enter / blur, Esc reverts). Mirrors the plot region's
 * inline title and the text region's commit/Esc flow; persists through the shared
 * `SET_REGION_PROP` path, so no dedicated area action is needed. Empty falls back
 * to "Area" (the schema default — area titles are required). Read-only roles see
 * the static label. Click / mousedown stop propagation so editing the title never
 * toggles the area's collapse.
 */
function AreaTitle({ region, canEdit, dispatch }: { region: AreaRegion; canEdit: boolean; dispatch: Dispatch<EditorAction> }) {
  const [draft, setDraft] = useState(region.title);
  useEffect(() => setDraft(region.title), [region.title]);

  const titleStyle = { font: "600 12px/1 var(--font-sans)", letterSpacing: "0.02em", color: "var(--text-primary)" } as const;

  if (!canEdit) {
    return <span style={titleStyle}>{region.title}</span>;
  }

  const commit = () => {
    const next = draft.trim() || "Area";
    if (next !== region.title) dispatch({ type: "SET_REGION_PROP", id: region.id, patch: { title: next } });
    setDraft(next);
  };

  return (
    <input
      value={draft}
      placeholder="Area"
      size={Math.max(4, draft.length)}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") {
          setDraft(region.title);
          e.currentTarget.blur();
        }
      }}
      style={{
        ...titleStyle,
        border: "1px solid transparent",
        borderRadius: "var(--radius-sm)",
        background: "transparent",
        padding: "2px 5px",
        margin: "-2px 0",
        outline: "none",
        cursor: "text",
        minWidth: 0,
      }}
      onFocus={(e) => {
        e.currentTarget.style.background = "var(--surface-raised)";
        e.currentTarget.style.borderColor = "var(--border-strong)";
      }}
      onBlurCapture={(e) => {
        e.currentTarget.style.background = "transparent";
        e.currentTarget.style.borderColor = "transparent";
      }}
    />
  );
}

/* ------------------------------------------------------------------ *
 * Selection toolbar
 * ------------------------------------------------------------------ */

function TBtn({ label, icon, onClick }: { label: string; icon: IconName; onClick: () => void }) {
  return (
    <button
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 24,
        height: 24,
        border: "none",
        background: "transparent",
        borderRadius: "var(--radius-sm)",
        color: "var(--text-primary)",
        cursor: "pointer",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-hover)")}
      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
    >
      <Icon name={icon} size={15} />
    </button>
  );
}

function Sep() {
  return <span style={{ width: 1, height: 15, background: "var(--border-hairline)", margin: "0 1px" }} />;
}

function SelectionToolbar({ region, dispatch }: { region: Region; dispatch: Dispatch<EditorAction> }) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu]);

  const item = (label: string, action: EditorAction, danger = false) => (
    <button
      onClick={(e) => {
        e.stopPropagation();
        dispatch(action);
        setMenu(false);
      }}
      style={{
        display: "block",
        width: "100%",
        textAlign: "left",
        padding: "6px 10px",
        border: "none",
        background: "transparent",
        font: "12.5px/1 var(--font-sans)",
        color: danger ? "var(--status-error)" : "var(--text-primary)",
        cursor: "pointer",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-hover)")}
      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
    >
      {label}
    </button>
  );

  return (
    <div
      className="region-tools"
      ref={ref}
      style={{
        position: "absolute",
        top: -15,
        right: 8,
        display: "flex",
        alignItems: "center",
        gap: 1,
        background: "var(--surface-raised)",
        border: "1px solid var(--border-hairline)",
        borderRadius: "var(--radius-md)",
        boxShadow: "var(--shadow-popover)",
        padding: 2,
        zIndex: 6,
      }}
    >
      <TBtn label="Outdent" icon="indentL" onClick={() => dispatch({ type: "INDENT", id: region.id, delta: -1 })} />
      <TBtn label="Indent" icon="indentR" onClick={() => dispatch({ type: "INDENT", id: region.id, delta: 1 })} />
      <Sep />
      <TBtn label="Span all columns" icon="spanCols" onClick={() => dispatch({ type: "TOGGLE_SPAN", id: region.id })} />
      <TBtn
        label="Toggle region border"
        icon="border"
        onClick={() => dispatch({ type: "SET_REGION_PROP", id: region.id, patch: { border: !region.border } })}
      />
      <Sep />
      <div style={{ position: "relative" }}>
        <TBtn label="More actions" icon="kebab" onClick={() => setMenu((m) => !m)} />
        {menu && (
          <div
            style={{
              position: "absolute",
              top: "calc(100% + 4px)",
              right: 0,
              minWidth: 150,
              background: "var(--surface-raised)",
              border: "1px solid var(--border-hairline)",
              borderRadius: "var(--radius-md)",
              boxShadow: "var(--shadow-popover)",
              padding: 4,
              zIndex: 8,
            }}
          >
            {item("Move up", { type: "MOVE_REGION", id: region.id, dir: "up" })}
            {item("Move down", { type: "MOVE_REGION", id: region.id, dir: "down" })}
            {item("Duplicate", { type: "DUPLICATE_REGION", id: region.id })}
            <div style={{ height: 1, background: "var(--border-hairline)", margin: "4px 0" }} />
            {item("Copy", { type: "COPY_SELECTED" })}
            {item("Paste", { type: "PASTE" })}
            <div style={{ height: 1, background: "var(--border-hairline)", margin: "4px 0" }} />
            {item("Delete", { type: "DELETE_REGION", id: region.id }, true)}
          </div>
        )}
      </div>
    </div>
  );
}

