/**
 * Build MathLive configuration from a Quanta keymap.
 *
 * The keymap is the single source of truth for math entry. MathLive natively
 * covers `/`→fraction, `^`/`_`, `\`→command mode, and Space→exit-group, so we
 * only translate the Quanta-specific moves: the `:`→`:=` assign (Mathcad) or
 * the `:=` literal (Default), explicit fraction / square-root / Greek
 * keybindings for the Default profile, and a curated set of engineering unit
 * shortcuts so unit tokens stay upright and survive the LaTeX→engine round-trip
 * (`12\mathrm{kN}` → `12 kN`).
 *
 * Typed loosely (no import of the `mathlive` package) so the keymap layer stays
 * portable — the editor casts this onto MathLive's option types.
 */
import type { Keymap } from "./types";
import { OPERATOR_TEMPLATES } from "./symbols";

export interface MathfieldKeybinding {
  key: string;
  command: string | unknown[];
}

export interface MathfieldKeymapConfig {
  inlineShortcuts: Record<string, string>;
  keybindings: MathfieldKeybinding[];
}

/**
 * Engineering units worth keeping upright. Multi-letter only — single letters
 * (`m`, `s`, `N`, `g`) are too often variables to auto-format; the engine still
 * reads them as units after a number (`12N`) when no variable shadows them.
 */
const UNIT_SHORTCUTS: Record<string, string> = {
  kN: "\\mathrm{kN}",
  MN: "\\mathrm{MN}",
  kip: "\\mathrm{kip}",
  Pa: "\\mathrm{Pa}",
  kPa: "\\mathrm{kPa}",
  MPa: "\\mathrm{MPa}",
  GPa: "\\mathrm{GPa}",
  psi: "\\mathrm{psi}",
  ksi: "\\mathrm{ksi}",
  plf: "\\mathrm{plf}",
  klf: "\\mathrm{klf}",
  psf: "\\mathrm{psf}",
  pcf: "\\mathrm{pcf}",
  mm: "\\mathrm{mm}",
  cm: "\\mathrm{cm}",
  km: "\\mathrm{km}",
  kg: "\\mathrm{kg}",
  rad: "\\mathrm{rad}",
  deg: "\\mathrm{deg}",
  mol: "\\mathrm{mol}",
};

/** Quanta key chord → MathLive keystroke string (only modifier chords apply). */
function toMathliveKey(keys: string): string | null {
  const norm = keys.toLowerCase();
  if (norm.startsWith("ctrl+")) return norm; // ctrl+/, ctrl+r, ctrl+g
  return null; // single keys / Space / F9 are native, or owned by the editor
}

/** MathLive insert command for an action MathLive has no native binding for. */
function commandForAction(action: string): MathfieldKeybinding["command"] | null {
  switch (action) {
    case "insertFraction":
      return ["insert", "\\frac{#@}{#?}"];
    case "insertSqrt":
      return ["insert", "\\sqrt{#0}"];
    case "insertSummation":
      return ["insert", OPERATOR_TEMPLATES.summation.latex];
    case "insertProduct":
      return ["insert", OPERATOR_TEMPLATES.product.latex];
    case "insertIntegral":
      return ["insert", OPERATOR_TEMPLATES.integral.latex];
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ *
 * Field keydown intercepts — the Mathcad entry moves MathLive can't express
 * as inline shortcuts or keybindings (context-dependent `.`; `=` that commits;
 * Ctrl+G transforming the previous letter). The editor's MathField resolves
 * each keydown through `fieldInterceptFor` and dispatches the action itself,
 * so the keymap stays the single source of truth for what each key does.
 * ------------------------------------------------------------------ */

/** Actions the MathField dispatches from raw keydowns (not MathLive bindings). */
export type FieldInterceptAction =
  | "insertSqrt"
  | "insertAbs"
  | "insertRange"
  | "insertLiteralSubscript"
  | "insertBoolEquals"
  | "insertEvaluate"
  | "expandSelection"
  | "insertGreek";

const INTERCEPTABLE = new Set<FieldInterceptAction>([
  "insertSqrt",
  "insertAbs",
  "insertRange",
  "insertLiteralSubscript",
  "insertBoolEquals",
  "insertEvaluate",
  "expandSelection",
  "insertGreek",
]);

/** The keystroke fields the intercept resolver decides on. */
export interface FieldKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** Normalize a keydown to the keymap's chord notation (`"\\"`, `"Space"`, `"Ctrl+G"`). */
function chordOf(e: FieldKeyEvent): string | null {
  if (e.metaKey || e.altKey) return null;
  if (e.ctrlKey) return e.key.length === 1 ? `Ctrl+${e.key.toUpperCase()}` : null;
  if (e.key === " ") return "Space";
  return e.key.length === 1 ? e.key : null;
}

/**
 * The intercept action a field keydown maps to under `keymap`, or `null` when
 * the key belongs to MathLive (typed text, native `/`/`^`/`_`, inline
 * shortcuts). Pure — the caller applies any context (caret position, solve
 * block vs worksheet) before acting.
 */
export function fieldInterceptFor(keymap: Keymap, e: FieldKeyEvent): FieldInterceptAction | null {
  const chord = chordOf(e);
  if (!chord) return null;
  for (const b of keymap.bindings) {
    if (b.scope !== "math" || b.chord !== chord) continue;
    if (INTERCEPTABLE.has(b.action as FieldInterceptAction)) return b.action as FieldInterceptAction;
  }
  return null;
}

export function mathfieldOptionsFromKeymap(keymap: Keymap): MathfieldKeymapConfig {
  const inlineShortcuts: Record<string, string> = { ...UNIT_SHORTCUTS };
  const keybindings: MathfieldKeybinding[] = [];

  for (const b of keymap.bindings) {
    if (b.scope !== "math" || !b.chord) continue; // app accelerators / native keys
    if (b.action === "insertAssign") {
      // `:` (Mathcad) or `:=` (Default) → the assignment as a SINGLE \coloneq
      // relation atom. Literal `:`+`=` characters are not a relation boundary
      // to MathLive's fraction heuristic, so a later `/` would swallow the
      // assigned name into its numerator (`s:=F/A` → \frac{s:=F}{A}).
      inlineShortcuts[b.chord] = "\\coloneq";
      continue;
    }
    const key = toMathliveKey(b.chord);
    const command = commandForAction(b.action);
    if (key && command) keybindings.push({ key, command });
  }

  return { inlineShortcuts, keybindings };
}
