/**
 * Engine-native function library — math, statistical, logical, text, and date
 * families registered onto the shared mathjs instance (see ../math).
 *
 * Registered engine-wide (NOT injected into the table scope): the single shared
 * instance already powers both worksheet math regions AND table cells, so one
 * registration reaches both — no duplicate wiring. All names are UPPERCASE
 * Excel-style so they never override mathjs's lowercase builtins (`round`, `mod`,
 * `and`, `or`, `concat`, …); the lazy logicals (IF/IFS/SWITCH/IFERROR/IFNA) carry
 * `rawArgs` so they receive unevaluated argument nodes. Each family factory takes
 * the `math` instance as an argument (never imports ../math) to stay cycle-free —
 * ../math is the single caller of {@link registerLibraryFunctions}.
 *
 * Decision + naming convention recorded in DECISIONS.md.
 */
import type { MathJsInstance } from "mathjs";
import { makeMathFunctions } from "./math";
import { makeStatFunctions } from "./statistical";
import { makeLogicalFunctions } from "./logical";
import { makeTextFunctions } from "./text";
import { makeDateFunctions } from "./date";
import { makeTypecheckFunctions } from "./typecheck";
import { makeSolvingFunctions } from "./solving";
import { makeVectorFunctions } from "./vector";
import { makeStrings2Functions } from "./strings2";
import { makeStats2Functions } from "./stats2";
import { makeSpecialFunctions } from "./special";
import { makeDistributionFunctions } from "./distributions";
import { makeFittingFunctions } from "./fitting";
import { makeSmoothingFunctions } from "./smoothing";
import { makeFourierFunctions } from "./fourier";
import { makeFinanceFunctions } from "./finance";
import { makeFileioFunctions } from "./fileio";
import { makeLookupFunctions } from "../lookups";

type Fn = (...args: unknown[]) => unknown;

/** Build every family's function map against the shared instance. */
function libraryFunctions(math: MathJsInstance): Record<string, Fn> {
  return {
    ...makeMathFunctions(math),
    ...makeStatFunctions(math),
    ...makeLogicalFunctions(),
    ...makeTextFunctions(),
    ...makeDateFunctions(),
    ...makeTypecheckFunctions(math),
    ...makeSolvingFunctions(math),
    ...makeVectorFunctions(math),
    ...makeStrings2Functions(),
    ...makeStats2Functions(math),
    ...makeSpecialFunctions(),
    ...makeDistributionFunctions(),
    ...makeSmoothingFunctions(math),
    ...makeFourierFunctions(math),
    ...makeFittingFunctions(math),
    ...makeFinanceFunctions(),
    ...makeFileioFunctions(math),
    // Lookups & interpolation (lookups.ts) — engine-wide, not per-table-cell.
    ...makeLookupFunctions(math),
  };
}

/**
 * Every name the library registers (post interp-merge) — the reference
 * catalog's "no dark matter" integrity test walks this list.
 */
export function libraryFunctionNames(math: MathJsInstance): string[] {
  const fns = libraryFunctions(math);
  delete fns.__quantaInterp4; // merged into the polymorphic `interp`
  return Object.keys(fns);
}

/** Register the whole library onto the shared mathjs instance. */
export function registerLibraryFunctions(math: MathJsInstance): void {
  const fns = libraryFunctions(math);

  // `interp` is polymorphic like Mathcad's: 3 args → piecewise-linear
  // (lookups' Interp), 4 args → fit-vector evaluation (splines/regress/loess).
  const interp3 = fns.interp;
  const interp4 = fns.__quantaInterp4;
  delete fns.__quantaInterp4;
  fns.interp = (...args: unknown[]) =>
    args.length >= 4 ? interp4(...args) : interp3(...args);

  math.import(fns as Record<string, unknown>, { override: true });
}

export {
  makeMathFunctions,
  makeStatFunctions,
  makeLogicalFunctions,
  makeTextFunctions,
  makeDateFunctions,
  makeTypecheckFunctions,
  makeSolvingFunctions,
  makeVectorFunctions,
  makeStrings2Functions,
  makeStats2Functions,
  makeSpecialFunctions,
  makeDistributionFunctions,
};
export { resetRandom } from "./distributions";
