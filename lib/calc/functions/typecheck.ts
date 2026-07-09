/**
 * Type-check & error family (Mathcad Prime parity): IsArray / IsScalar /
 * IsString / IsNaN, the unit helpers UnitsOf / SIUnitsOf, and `error()` — the
 * deliberate-failure partner of the program `try / on error` construct. PURE
 * and SYNCHRONOUS. Mathcad-primary naming per DECISIONS.md.
 */
import type { MathJsInstance, Unit } from "mathjs";
import { CalcEngineError, makeError } from "../errors";
import { isUnitLike } from "./shared";

type Fn = (...args: unknown[]) => unknown;

export function makeTypecheckFunctions(math: MathJsInstance): Record<string, Fn> {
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

  const IsArray = (v: unknown): boolean => Array.isArray(v) || math.isMatrix(v);

  /** A single value: number, complex, boolean, or quantity — not a vector/matrix/string. */
  const IsScalar = (v: unknown): boolean =>
    typeof v === "number" || typeof v === "boolean" || isUnitLike(v) || math.isComplex(v) || math.isBigNumber(v) || math.isFraction(v);

  const IsString = (v: unknown): boolean => typeof v === "string";

  const IsNaN = (v: unknown): boolean => {
    if (typeof v === "number") return Number.isNaN(v);
    if (isUnitLike(v)) {
      const u = v as unknown as Unit;
      return Number.isNaN(u.toNumber(u.formatUnits()));
    }
    return false;
  };

  /** The units of x as a value-1 quantity (`UnitsOf(12 kN)` = 1 kN); 1 when unitless. */
  const UnitsOf = (v: unknown): unknown => {
    if (math.isUnit(v)) return math.unit((v as Unit).formatUnits());
    return 1;
  };

  /** The SI base-unit quantity of x's dimension (`SIUnitsOf(12 kN)` = 1 N)… 1 when unitless. */
  const SIUnitsOf = (v: unknown): unknown => {
    if (!math.isUnit(v)) return 1;
    const si = (v as Unit).toSI();
    const label = si.formatUnits();
    return label ? math.unit(label) : 1;
  };

  return { error, IsArray, IsScalar, IsString, IsNaN, UnitsOf, SIUnitsOf };
}
