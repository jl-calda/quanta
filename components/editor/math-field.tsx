"use client";

import { useEffect, useRef } from "react";
import type { MathfieldElement } from "mathlive";
import { fieldInterceptFor, greekForLatin, mathfieldOptionsFromKeymap, type Keymap } from "@/lib/keymap";
import { latexToSource, looksLikeLatex, sourceToLatex } from "@/lib/calc";
import { drainPendingKeys } from "./pending-keys";

/**
 * MathField — the PRIMARY math-entry surface: MathLive's `<math-field>` web
 * component wired to the Quanta keymap and the calc engine. Typing builds 2D
 * notation live (Mathcad-style); on commit the LaTeX is converted to the
 * engine's plain-text source ({@link latexToSource}) so results are unchanged.
 *
 * MathLive touches `window` at import and registers a custom element, so it is
 * loaded lazily inside an effect (never a top-level import) — keeping the editor
 * server-renderable. The committed region still renders through KaTeX from the
 * engine's TeX; MathLive owns only the edit field.
 */

/**
 * Warm the lazy MathLive import so the first edit mounts without a fetch gap —
 * type-to-start relies on the field appearing fast enough that a typist's
 * second character lands inside it.
 */
export function preloadMathlive(): void {
  void loadMathlive();
}

let configured = false;
async function loadMathlive(): Promise<typeof import("mathlive")> {
  const mod = await import("mathlive");
  if (!configured) {
    // Serve fonts/sounds locally — no runtime CDN dependency. Fonts affect only
    // the edit field; committed math uses KaTeX.
    mod.MathfieldElement.fontsDirectory = "/mathlive/fonts";
    mod.MathfieldElement.soundsDirectory = null;
    configured = true;
  }
  return mod;
}

export interface MathFieldProps {
  /** Canonical plain-text source to seed the field with. */
  value: string;
  keymap: Keymap;
  /** Committed (Enter / blur) — receives engine plain-text source. */
  onCommit: (source: string) => void;
  /** Escape — discard and leave edit mode. */
  onCancel: () => void;
  /** Live LaTeX on each keystroke (lets the parent read it when toggling mode). */
  onLatexChange?: (latex: string) => void;
  /**
   * Explicit seed LaTeX, overriding `sourceToLatex(value)`. For sources whose
   * own `toTex` would misrepresent them — e.g. a solve-block constraint `x = y`,
   * which mathjs parses as an assignment; the caller seeds via `constraintToLatex`
   * instead. The commit path is unchanged (`latexToSource(mf.value)`).
   */
  seedLatex?: string;
  /**
   * Low-chrome, in-place styling: drops the boxed border/glow so the field reads
   * as a caret in the worksheet flow (Mathcad/BlockPad feel). Opt-in — the boxed
   * default stays for callers like the solve block.
   */
  chromeless?: boolean;
  /**
   * Enter commits and advances (no literal newline). When set, Enter is
   * intercepted and reported here with the engine source; when absent, Enter
   * keeps MathLive's default (the `change` event commits), which the solve block
   * relies on.
   */
  onEnter?: (source: string) => void;
  /**
   * Esc commits instead of cancelling (matches click-away). Opt-in — the solve
   * block keeps Esc as cancel/discard.
   */
  commitOnEscape?: boolean;
  /**
   * `=` typed at the end of an expression — the Mathcad evaluate gesture. When
   * set, the field commits through this instead of `onCommit`, so the caller
   * can also turn the region's result display on. Requires `onEnter` (worksheet
   * fields); solve-block constraints keep a literal `=`.
   */
  onEvaluate?: (source: string) => void;
  /**
   * Enter with the caret at the very start of a non-empty line — Word's
   * "blank line above, caret stays". The field keeps editing; the caller
   * inserts the line.
   */
  onEnterAbove?: () => void;
  /**
   * The line turned out to be prose — Space on an empty line, or after a
   * single bare word (classic Mathcad). Receives the text the new text region
   * starts with; the caller converts the region and editing continues there.
   */
  onConvertToText?: (text: string) => void;
}

/**
 * Styles injected into each mathfield's OPEN shadow root: the app's math face
 * (replacing MathLive's bundled serif) and metrics that keep the edit box the
 * exact height of a committed line — editing must never shift the document.
 */
const FIELD_SHADOW_CSS = `
  .ML__latex, .ML__text, .ML__cmr, .ML__mathit, .ML__mathbf, .ML__ams, .ML__sans-serif {
    font-family: var(--font-math, inherit) !important;
  }
  .ML__mathit { font-style: italic; }
  .ML__container {
    min-height: 0 !important;
    padding: 0 !important;
    line-height: normal;
  }
  .ML__content { padding: 0 !important; }
`;

export function MathField({
  value,
  keymap,
  onCommit,
  onCancel,
  onLatexChange,
  seedLatex,
  chromeless,
  onEnter,
  commitOnEscape,
  onEvaluate,
  onEnterAbove,
  onConvertToText,
}: MathFieldProps) {
  const hostRef = useRef<HTMLSpanElement>(null);
  // Keep callbacks/value in a ref so the mount effect runs exactly once.
  const cb = useRef({ onCommit, onCancel, onLatexChange, value, keymap, seedLatex, chromeless, onEnter, commitOnEscape, onEvaluate, onEnterAbove, onConvertToText });
  cb.current = { onCommit, onCancel, onLatexChange, value, keymap, seedLatex, chromeless, onEnter, commitOnEscape, onEvaluate, onEnterAbove, onConvertToText };

  useEffect(() => {
    let disposed = false;
    let done = false; // commit/cancel is terminal — guard the blur→change echo
    let mf: MathfieldElement | null = null;

    loadMathlive().then(({ MathfieldElement }) => {
      if (disposed || !hostRef.current) return;
      mf = new MathfieldElement();

      // True while the selection was grown by the Space (expand-selection)
      // key. Mathcad semantics: the next typed key treats that selection as
      // its LEFT OPERAND — structure keys (`/ ^ | \`) wrap it natively, and
      // anything else first collapses the caret to the selection's end so the
      // keystroke appends (implicit multiply: `12␣kN` → 12·kN) instead of
      // replacing the selection, which is what MathLive would do.
      let spaceSel = false;

      // Mount FIRST — MathLive 0.110's `inlineShortcuts`/`keybindings` getters
      // throw ("Mathfield not mounted") on a disconnected element. The field is
      // configured and seeded in the same tick, so nothing unstyled paints.
      mf.className = "ed-mathfield" + (cb.current.chromeless ? " ed-mathfield--inplace" : "");
      hostRef.current.appendChild(mf);

      // Same face + same metrics as the committed line (zero-shift editing) —
      // the shadow root is open, so the app's math font reaches the field.
      if (mf.shadowRoot) {
        const style = document.createElement("style");
        style.textContent = FIELD_SHADOW_CSS;
        mf.shadowRoot.appendChild(style);
      }

      const opts = mathfieldOptionsFromKeymap(cb.current.keymap);
      mf.inlineShortcuts = { ...mf.inlineShortcuts, ...opts.inlineShortcuts };
      if (opts.keybindings.length) {
        mf.keybindings = [...mf.keybindings, ...(opts.keybindings as typeof mf.keybindings)];
      }
      mf.mathVirtualKeyboardPolicy = "manual"; // Quanta has its own keypad
      mf.smartMode = false; // letters stay math, not prose

      // Seed before wiring listeners so the initial value emits no events.
      mf.setValue(cb.current.seedLatex ?? sourceToLatex(cb.current.value));

      // Ghost hint on an empty in-place field (MathLive has no native
      // placeholder) — the host's `data-empty` drives a CSS ::after hint.
      // Chromeless (worksheet) fields only; the solve block keeps its box.
      // Reading `mf.value` throws until the element is in the DOM, so the
      // initial sync runs after appendChild below.
      const syncEmpty = () => {
        if (cb.current.chromeless && mf?.isConnected) {
          hostRef.current?.toggleAttribute("data-empty", !mf.value);
        }
      };

      mf.addEventListener("input", () => {
        if (mf) cb.current.onLatexChange?.(mf.value);
        syncEmpty();
      });
      mf.addEventListener("change", () => {
        if (disposed || done || !mf) return;
        done = true;
        cb.current.onCommit(latexToSource(mf.value));
      });
      // Capture phase: MathLive's internal shadow-DOM handlers consume Enter
      // (emitting only `change`) before it can bubble to the host, which would
      // turn commit-and-advance into a plain commit. Capturing on the host runs
      // first; stopPropagation keeps the key from ever reaching the internals.
      mf.addEventListener(
        "keydown",
        (e: KeyboardEvent) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            done = true;
            // Esc commits (like click-away) when the caller opts in; otherwise the
            // legacy cancel/discard (solve block).
            if (cb.current.commitOnEscape && mf) cb.current.onCommit(latexToSource(mf.value));
            else cb.current.onCancel();
          } else if (e.key === "Enter" && cb.current.onEnter && mf) {
            e.preventDefault();
            e.stopPropagation();
            // Word's Enter-at-line-start: a blank line opens ABOVE and the
            // caret stays put (the field keeps editing — not terminal).
            if (
              !e.shiftKey &&
              cb.current.onEnterAbove &&
              mf.selectionIsCollapsed &&
              mf.position === 0 &&
              mf.value.trim() !== ""
            ) {
              cb.current.onEnterAbove();
              return;
            }
            // Otherwise Enter commits and advances to the next line — never a
            // literal newline. Shift+Enter commits in place (no new region).
            done = true;
            if (e.shiftKey) cb.current.onCommit(latexToSource(mf.value));
            else cb.current.onEnter(latexToSource(mf.value));
          } else if (!e.isComposing && mf) {
            // A Space-grown selection acts as the next keystroke's left
            // operand (see spaceSel above): wrap keys keep the selection for
            // their `#0` slot; every other printable collapses to its end.
            if (spaceSel && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
              if (!"/^|\\".includes(e.key)) {
                mf.position = mf.selection?.ranges?.[0]?.[1] ?? mf.lastOffset;
              }
              spaceSel = false;
            }
            handleFieldIntercept(e, mf);
          }
        },
        { capture: true },
      );

      // Select the expression body — everything after the assignment when
      // present (a `\coloneq` atom, or a legacy literal `:`+`=` pair), else
      // the whole content. The Space key's top-level target: never the name.
      const selectExpression = (field: MathfieldElement) => {
        const last = field.lastOffset;
        let start = 0;
        for (let i = 0; i < last; i++) {
          const atom = field.getValue(i, i + 1, "latex").trim();
          // MathLive serializes the ≔ atom as \coloneq or \char"2254; it can
          // span several offsets whose interior slices are empty — skip them.
          if (atom === "\\coloneq" || atom === "\\coloneqq" || atom.startsWith('\\char"2254')) {
            start = i + 1;
            while (start < last && field.getValue(start, start + 1, "latex").trim() === "") start++;
            break;
          }
          if (atom === ":" && i < last - 1 && field.getValue(i + 1, i + 2, "latex").trim() === "=") {
            start = i + 2;
            break;
          }
        }
        field.selection = { ranges: [[start, last]], direction: "forward" };
      };

      // The Mathcad entry moves MathLive can't express as inline shortcuts —
      // resolved through the keymap so each profile keeps its own chords.
      const handleFieldIntercept = (e: KeyboardEvent, field: MathfieldElement) => {
        const action = fieldInterceptFor(cb.current.keymap, e);
        if (!action) return;
        const take = () => {
          e.preventDefault();
          e.stopPropagation();
        };
        const prevAtom = () => (field.position > 0 ? field.getValue(field.position - 1, field.position, "latex").trim() : "");

        switch (action) {
          case "insertLiteralSubscript": {
            // `.` after a name opens a literal subscript (F.t → Fₜ); after a
            // digit or anything else it stays MathLive's decimal point.
            if (!/^(\\[a-zA-Z]+|[A-Za-z])$/.test(prevAtom())) return;
            take();
            field.executeCommand(["insert", "_{#0}"]);
            return;
          }
          case "insertEvaluate": {
            // `=` shows the result — commit the region in place (the committed
            // view appends `= value`), through onEvaluate when provided so the
            // region's result display turns on. Solve-block constraint fields
            // have no onEnter and keep a literal `=`. A `:` right before the
            // caret means the user is typing the Default keymap's `:=` chord —
            // let MathLive's inline shortcut consume the `=`.
            if (!cb.current.onEnter) return;
            const prev = prevAtom();
            if (prev === ":" || prev === "\\colon") return;
            take();
            done = true;
            const source = latexToSource(field.value);
            if (cb.current.onEvaluate) cb.current.onEvaluate(source);
            else cb.current.onCommit(source);
            return;
          }
          case "insertBoolEquals":
            take();
            field.executeCommand(["insert", "="]);
            return;
          case "insertSqrt":
            take();
            field.executeCommand(["insert", "\\sqrt{#0}"]);
            return;
          case "insertAbs":
            take();
            field.executeCommand(["insert", "\\left|#0\\right|"]);
            return;
          case "insertRange":
            // `;` → the Mathcad range operator (`1;10` reads 1..10).
            take();
            field.executeCommand(["insert", ".."]);
            return;
          case "expandSelection": {
            // Text detection first (math is the default; prose reveals itself):
            // Space on an EMPTY line, or right after a single bare word
            // ("Design ", not "d:=…"), turns the line into a text region and
            // typing continues there — the classic Mathcad conversion.
            if (cb.current.onConvertToText) {
              const content = latexToSource(field.value).trim();
              // A "word" is 2+ plain letters with no math structure in the
              // field's LaTeX — single letters stay variables, and Greek/units
              // (\pi, \mathrm{mm}) are protected by their backslash commands.
              const plainWord =
                /^[A-Za-z]{2,}$/.test(content) &&
                !/[\\^_{}]/.test(field.value) &&
                field.position === field.lastOffset;
              if (content === "" || plainWord) {
                take();
                done = true;
                cb.current.onConvertToText(content === "" ? "" : content + " ");
                return;
              }
            }
            // Space — the signature Mathcad key. With a caret inside a
            // subexpression it steps out (1/2␣+3 → ½+3; a unit typed after
            // exiting multiplies the whole fraction, as in Mathcad); at the
            // top level it selects the expression body so the next key wraps
            // or appends to it (a+b␣/2 → (a+b)/2, 12␣kN → 12 kN).
            // `moveAfterParent`'s return value is unreliable — a position diff
            // is the real applicability signal.
            take();
            if (field.selectionIsCollapsed) {
              const before = field.position;
              field.executeCommand("moveAfterParent");
              if (field.position !== before) return; // exited the subexpression
            }
            selectExpression(field);
            spaceSel = true;
            return;
          }
          case "insertGreek": {
            // Ctrl+G transforms the letter before the caret into its Greek
            // counterpart (p → π, W → Ω), the Mathcad move. No match → no-op
            // (still swallowed; the browser would otherwise open find-next).
            take();
            const prev = prevAtom();
            const greek = /^[A-Za-z]$/.test(prev) ? greekForLatin(prev) : null;
            if (greek) {
              field.executeCommand("deleteBackward");
              field.executeCommand(["insert", greek]);
            }
            return;
          }
        }
      };
      // LaTeX paste — deterministic, not reliant on MathLive's format sniffing.
      // When the clipboard holds LaTeX (`\frac{a}{b}`, `x^{2}`), insert it as
      // LaTeX so it renders as 2D notation; otherwise let MathLive handle the
      // paste natively (plain ascii-math expressions still parse on commit).
      mf.addEventListener("paste", (e: ClipboardEvent) => {
        const text = e.clipboardData?.getData("text/plain") ?? "";
        if (text && looksLikeLatex(text) && mf) {
          e.preventDefault();
          mf.executeCommand(["insert", text, { format: "latex" }]);
        }
      });

      syncEmpty();
      // Replay keys typed during the mount gap (see pending-keys.ts) as
      // synthetic keystrokes, so inline shortcuts fire as if typed live.
      // MathLive takes focus asynchronously after `focus()`, so keys can be
      // buffered even after the mount-time drain — drain again whenever focus
      // actually lands (the buffering stops at that instant: focused-field
      // keydowns hit the field directly).
      const replayPending = () => {
        if (!mf) return;
        const pending = drainPendingKeys();
        if (pending) {
          mf.executeCommand(["typedText", pending, { focus: true, feedback: false, simulateKeystroke: true }]);
          syncEmpty();
        }
      };
      mf.addEventListener("focusin", replayPending);
      mf.focus();
      replayPending();
    });

    return () => {
      disposed = true;
      mf?.remove();
      mf = null;
    };
    // Mount once; live value is read from the ref. The region remounts (keyed by
    // id) when a different region is edited.
  }, []);

  return (
    <span ref={hostRef} className="ed-mathfield-host" onClick={(e) => e.stopPropagation()} />
  );
}
