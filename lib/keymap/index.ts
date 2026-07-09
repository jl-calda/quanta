/**
 * Quanta keymap — public entry point. Defined once; reused by the MathLive
 * editor config, the shortcuts reference modal, and the Preferences picker.
 */
export { keymaps, getKeymap, DEFAULT_KEYMAP_ID } from "./keymaps";
export {
  OPERATOR_TEMPLATES,
  MATRIX_TEMPLATES,
  SYMBOL_GROUPS,
  ALL_SYMBOLS,
  type OperatorKey,
  type MatrixOpKey,
  type OperatorTemplate,
  type SymbolEntry,
  type SymbolGroup,
} from "./symbols";
export { applyColonAssign, type EntryEdit } from "./transform";
export {
  mathfieldOptionsFromKeymap,
  fieldInterceptFor,
  type MathfieldKeymapConfig,
  type MathfieldKeybinding,
  type FieldInterceptAction,
  type FieldKeyEvent,
} from "./mathlive";
export { greekForLatin } from "./greek";
export {
  detectPlatform,
  formatKeyToken,
  formatKeys,
  groupBindings,
  type Platform,
} from "./display";
export type {
  Keymap,
  KeymapId,
  KeyBinding,
  KeyBindingGroup,
  KeyScope,
} from "./types";
