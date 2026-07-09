/**
 * Type-check & error family (Mathcad Prime parity). Seeded with `error()` — the
 * partner of the program `try / on error` construct: a worksheet (or program)
 * raises a deliberate, typed failure whose message IS the user's string, in the
 * app's voice by construction. Mathcad-primary naming (lowercase `error`), per
 * the naming policy in DECISIONS.md; the full IsArray/IsScalar/IsString/IsNaN +
 * UnitsOf set lands with the Phase 2 expansion.
 */
import { CalcEngineError, makeError } from "../errors";

type Fn = (...args: unknown[]) => unknown;

export function makeTypecheckFunctions(): Record<string, Fn> {
  /**
   * `error("message")` — abort evaluation with the given message (Mathcad's
   * error() function). Inside a program's try block it is caught by `on error`;
   * anywhere else it surfaces as the region's typed error.
   */
  const error = (message: unknown): never => {
    throw new CalcEngineError(
      makeError("domain", String(message ?? "error()"), "This error was raised by error() in the worksheet."),
    );
  };

  return { error };
}
