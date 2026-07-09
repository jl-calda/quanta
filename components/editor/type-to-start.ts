/**
 * Type-to-start — the Mathcad "just type" move. With focus on the canvas (a
 * selected region or nothing at all) a printable keystroke opens a math region
 * already in edit mode, seeded with that character. This module is the pure,
 * DOM-light decision layer (mirroring `math-entry.ts`); the dispatching lives
 * in `EditorKeyboard`.
 */

/** The keystroke fields `printableSeed` decides on (subset of KeyboardEvent). */
export interface SeedKeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
  repeat?: boolean;
}

/**
 * Characters that may open a math region: letters (any script — Greek layouts
 * included), digits, and the expression starters `(`, `[`, `+`, `-`, `.`.
 * A whitelist, so keys owned elsewhere (`=` insert-empty, `/` shortcuts
 * reference, Space) and LaTeX-hostile characters (`\ { } ^ _ $ % & ~`) can
 * never fall through; `:` is excluded because an assignment can't start with
 * it — the name comes first.
 */
const SEED_CHAR = /^[\p{L}\p{Nd}([+\-.]$/u;

/**
 * The character a canvas keystroke should seed a new math region with, or
 * `null` when the key must not start one. Rejects modifier chords (app
 * accelerators / macOS Option-chars), IME composition, key auto-repeat (a held
 * key must not spray regions before the field mounts), and every non-printable
 * key (`key.length !== 1` filters Enter, arrows, `Dead`, `Process`, F-keys).
 */
export function printableSeed(e: SeedKeyEvent): string | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.repeat) return null;
  if (e.key.length !== 1) return null;
  return SEED_CHAR.test(e.key) ? e.key : null;
}

/**
 * True when typing should act on the canvas: nothing focused, body focus, or
 * focus inside the worksheet field (`.ed-field` — where the roving-tabindex
 * region divs live). A focused ribbon / inspector / panel / dialog control
 * fails, so typing there never creates regions (buttons own Space/Enter).
 */
export function isCanvasTarget(t: EventTarget | null): boolean {
  return (
    t === null ||
    t === document.body ||
    (t instanceof HTMLElement && !!t.closest(".ed-field"))
  );
}
