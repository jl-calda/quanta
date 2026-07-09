/**
 * Functions catalog (Functional Brief §3.6 / 4.6 · Matrix G4).
 *
 * The function half of the Reference library, grouped by the mockup's eight
 * subcategories. Worked examples are authored in engine-evaluable mathjs so the
 * detail pane runs them live — the rendered result can never drift. For Mathcad
 * functions the engine doesn't yet implement (interp, Vlookup, root, Odesolve),
 * the example demonstrates the *operation* with engine-native math while the
 * signature, parameters, and prose still teach the real function.
 *
 * `insert` is the signature skeleton dropped at the caret for the user to fill.
 */
import type { FunctionRef } from "./types";

const F = (o: Omit<FunctionRef, "kind">): FunctionRef => ({ kind: "function", ...o });

export const FUNCTIONS: FunctionRef[] = [
  /* ---- lookup & data ---- */
  F({
    id: "interp",
    cat: "lookup",
    name: "interp",
    sig: "interp(vx, vy, x)",
    tag: "Lookup & data",
    desc: "Linear interpolation of a value x against paired data vectors.",
    params: [
      ["vx", "vector", "Strictly increasing x-data (e.g. heights)."],
      ["vy", "vector", "Matching y-data (e.g. pressures)."],
      ["x", "real", "Point to interpolate at; must lie within the vx range."],
    ],
    units: "Result carries the units of vy. x must be unit-compatible with vx; a mismatch flags inline.",
    related: ["linterp", "Vlookup", "max"],
    insert: "interp(vx, vy, x)",
    example: {
      caption: "Interpolating a wind-pressure profile at z = 17 m from a code table:",
      table: {
        headers: ["z (m)", "qₚ (kPa)"],
        rows: [["10", "0.74"], ["15", "0.86"], ["20", "0.95"], ["30", "1.08"]],
        highlightRows: [1, 2],
      },
      regions: ["qp := 0.86 kPa + (17 m - 15 m)/(20 m - 15 m) * (0.95 kPa - 0.86 kPa)"],
      units: ["kPa"],
      format: { decimals: 2, trailingZeros: true },
    },
  }),
  F({
    id: "vlookup",
    cat: "lookup",
    name: "Vlookup",
    sig: "Vlookup(value, table, col, [match])",
    tag: "Lookup & data",
    desc: "Finds a value in the first column of a table and returns a cell from the same row.",
    params: [
      ["value", "real | string", "Value to search for in column 1."],
      ["table", "matrix", "The lookup range."],
      ["col", "integer", "Column index of the value to return."],
      ["[match]", "flag", "Optional: 0 exact (default), 1 nearest-below."],
    ],
    units: "Returns the stored cell value with its units. The search value is compared dimensionally.",
    related: ["interp", "linterp", "max"],
    insert: "Vlookup(value, table, col)",
    example: {
      caption: "Looking up the tensile stress area of an M16 bolt from a property table:",
      table: {
        headers: ["d (mm)", "Aₛ (mm²)", "fᵤ (MPa)"],
        rows: [["12", "84.3", "800"], ["16", "157", "800"], ["20", "245", "800"]],
        highlightRows: [1],
      },
      regions: ["A_s := 157 mm^2"],
    },
  }),
  F({ id: "linterp", cat: "lookup", name: "linterp", sig: "linterp(vx, vy, x)", tag: "Lookup & data", desc: "Piecewise-linear interpolation that also extrapolates beyond the data.", params: [["vx", "vector", "x-data."], ["vy", "vector", "y-data."], ["x", "real", "Point to evaluate."]], units: "Result carries the units of vy.", related: ["interp", "Vlookup"], insert: "linterp(vx, vy, x)" }),

  /* ---- math & trig ---- */
  F({
    id: "max",
    cat: "mathtrig",
    name: "max",
    sig: "max(a, b, …)",
    tag: "Math & trig",
    desc: "Returns the largest of its arguments or of a data set.",
    params: [["a, b, …", "real | vector", "Values, or a single data vector to reduce."]],
    units: "All arguments must share a dimension; the result keeps it.",
    related: ["min", "mean", "sqrt"],
    insert: "max(a, b)",
    example: {
      caption: "Governing utilisation across three independent checks:",
      regions: ["URmax := max(0.23, 0.85, 0.61)"],
      format: { decimals: 2 },
    },
  }),
  F({ id: "min", cat: "mathtrig", name: "min", sig: "min(a, b, …)", tag: "Math & trig", desc: "Returns the smallest of its arguments or of a data set.", params: [["a, b, …", "real | vector", "Values, or a single data vector to reduce."]], units: "All arguments must share a dimension; the result keeps it.", related: ["max", "mean"], insert: "min(a, b)" }),
  F({
    id: "sqrt",
    cat: "mathtrig",
    name: "sqrt",
    sig: "sqrt(x)",
    tag: "Math & trig",
    desc: "Principal square root of a non-negative real number.",
    params: [["x", "real ≥ 0", "The radicand."]],
    units: "Takes the square root of the argument's units too (mm² → mm).",
    related: ["abs", "hypot", "max"],
    insert: "sqrt(x)",
    example: {
      caption: "Equivalent side of a 157 mm² area — note the unit takes the root:",
      regions: ["a := sqrt(157 mm^2)"],
      units: ["mm"],
      format: { decimals: 2 },
    },
  }),
  F({ id: "abs", cat: "mathtrig", name: "abs", sig: "abs(x)", tag: "Math & trig", desc: "Absolute value (magnitude) of a real number.", params: [["x", "real", "Input value."]], units: "Keeps the unit of the argument.", related: ["sqrt", "max"], insert: "abs(x)" }),
  F({ id: "sin", cat: "mathtrig", name: "sin", sig: "sin(θ)", tag: "Math & trig", desc: "Sine of an angle.", params: [["θ", "angle", "Angle in radians (or a unit-tagged angle)."]], units: "Argument is an angle; the result is dimensionless.", related: ["abs", "sqrt"], insert: "sin(theta)" }),

  /* ---- range variables & iterator operators ---- */
  F({
    id: "summation",
    cat: "mathtrig",
    name: "summation",
    sig: "summation(i, lo, hi, expr) · summation(i, expr)",
    tag: "Math & trig",
    desc: "The ∑ operator: sums an expression over an index i from lo to hi, or over a range variable.",
    params: [
      ["i", "index", "The summation index, bound locally to each step."],
      ["lo, hi", "integer", "Inclusive lower and upper bounds (4-argument form)."],
      ["expr", "real | quantity", "Term evaluated for each i and added up."],
    ],
    units: "Terms must share a dimension; the sum keeps it. Pair with a range variable i := 1..n for the two-argument form.",
    related: ["product", "integral", "mean"],
    insert: "summation(i, 1, n, expr)",
    example: {
      caption: "Summing the first five squares, ∑ k² for k = 1…5:",
      regions: ["S := summation(k, 1, 5, k^2)"],
    },
  }),
  F({
    id: "product",
    cat: "mathtrig",
    name: "product",
    sig: "product(i, lo, hi, expr) · product(i, expr)",
    tag: "Math & trig",
    desc: "The ∏ operator: multiplies an expression over an index i from lo to hi, or over a range variable.",
    params: [
      ["i", "index", "The product index, bound locally to each step."],
      ["lo, hi", "integer", "Inclusive lower and upper bounds (4-argument form)."],
      ["expr", "real | quantity", "Factor evaluated for each i and multiplied together."],
    ],
    units: "Each factor multiplies its unit into the result. Pair with a range variable i := 1..n for the two-argument form.",
    related: ["summation", "integral"],
    insert: "product(i, 1, n, expr)",
    example: {
      caption: "5! as a running product, ∏ k for k = 1…5:",
      regions: ["fact5 := product(k, 1, 5, k)"],
    },
  }),
  F({
    id: "integral",
    cat: "mathtrig",
    name: "integral",
    sig: "integral(x, a, b, f)",
    tag: "Math & trig",
    desc: "The ∫ operator: the definite integral of f with respect to x from a to b, evaluated numerically.",
    params: [
      ["x", "variable", "The variable of integration, bound locally."],
      ["a, b", "real | quantity", "Lower and upper limits (may carry a unit)."],
      ["f", "real | quantity", "The integrand, evaluated across the interval."],
    ],
    units: "Unit-aware: the result carries unit(f)·unit(x), so ∫ of a force over a length gives a moment/work.",
    related: ["summation", "product"],
    insert: "integral(x, a, b, f)",
    example: {
      caption: "Work done by a force that ramps with distance, ∫₀^2m x·(1 N/m) dx:",
      regions: ["W := integral(x, 0 m, 2 m, x * 1 N / m)"],
      units: ["N*m"],
      format: { decimals: 2, trailingZeros: true },
    },
  }),
  F({
    id: "range",
    cat: "mathtrig",
    name: "range (..)",
    sig: "i := first .. last · i := first, second .. last",
    tag: "Math & trig",
    desc: "A range variable: an inclusive sequence of values that drives summations, products, and tables.",
    params: [
      ["first", "real | quantity", "The first value in the sequence."],
      ["second", "real | quantity", "Optional second value — its gap from first sets the step."],
      ["last", "real | quantity", "The inclusive final value."],
    ],
    units: "Bounds may carry a unit (0 m .. 5 m); every value in the range then carries it.",
    related: ["summation", "product"],
    insert: "i := 1..n",
    example: {
      caption: "A range variable from 1 to n, ready to drive a summation:",
      regions: ["n := 5", "i := 1..n"],
    },
  }),

  /* ---- statistics ---- */
  F({
    id: "mean",
    cat: "stats",
    name: "mean",
    sig: "mean(A)",
    tag: "Statistics",
    desc: "Arithmetic mean of the elements of a vector or matrix.",
    params: [["A", "vector | matrix", "Data to average."]],
    units: "Result carries the common unit of the elements.",
    related: ["median", "std", "max"],
    insert: "mean(A)",
    example: {
      caption: "Average of four measured bay loads:",
      regions: ["P := [12.0, 14.5, 11.8, 13.1] kN", "Pbar := mean(P)"],
      units: [undefined, "kN"],
      format: { decimals: 2 },
    },
  }),
  F({ id: "median", cat: "stats", name: "median", sig: "median(A)", tag: "Statistics", desc: "Median (middle value) of a data set.", params: [["A", "vector | matrix", "Data."]], units: "Keeps the unit of the data.", related: ["mean", "std"], insert: "median(A)" }),
  F({ id: "std", cat: "stats", name: "std", sig: "std(A)", tag: "Statistics", desc: "Standard deviation of a data set.", params: [["A", "vector | matrix", "Data."]], units: "Keeps the unit of the data.", related: ["mean", "median"], insert: "std(A)" }),

  /* ---- solving ---- */
  F({
    id: "root",
    cat: "solving",
    name: "root",
    sig: "root(f(x), x, [a, b])",
    tag: "Solving",
    desc: "Solves f(x) = 0 for x, optionally bracketed on [a, b].",
    params: [
      ["f(x)", "expression", "Function whose root is sought."],
      ["x", "variable", "The unknown, with a guess value."],
      ["[a, b]", "real", "Optional bracketing interval."],
    ],
    units: "x keeps the units of its guess; f is evaluated dimensionally at each step.",
    related: ["polyroots", "minimize", "Odesolve"],
    insert: "root(f(x), x)",
    example: {
      caption: "x = 2 solves x² − 5x + 6 = 0 — substituting it back returns zero:",
      regions: ["x := 2", "f := x^2 - 5*x + 6"],
      format: { decimals: 2 },
      tone: "pass",
    },
  }),
  F({ id: "minimize", cat: "solving", name: "minimize", sig: "minimize(f, x₀)", tag: "Solving", desc: "Finds the x that minimises f, starting from guess x₀.", params: [["f", "expression", "Objective function."], ["x₀", "real | vector", "Starting guess."]], units: "x₀ sets the units of the optimisation variable.", related: ["root", "polyroots"], insert: "minimize(f, x0)" }),
  F({ id: "polyroots", cat: "solving", name: "polyroots", sig: "polyroots(v)", tag: "Solving", desc: "All roots of a polynomial given its coefficient vector.", params: [["v", "vector", "Coefficients, highest power first."]], units: "Coefficients should be dimensionally consistent.", related: ["root", "minimize"], insert: "polyroots(v)" }),
  F({ id: "odesolve", cat: "solving", name: "Odesolve", sig: "Odesolve(x, b, [steps])", tag: "Solving", desc: "Solves an ODE defined in a solve block over [0, b].", params: [["x", "variable", "Independent variable."], ["b", "real", "Upper limit of the solution interval."], ["[steps]", "integer", "Optional number of integration steps."]], units: "Solution and derivatives track the units declared in the solve block.", related: ["root", "polyroots"], insert: "Odesolve(x, b)" }),

  /* ---- matrix & vector ---- */
  F({ id: "identity", cat: "matrix", name: "identity", sig: "identity(n)", tag: "Matrix & vector", desc: "Returns the n × n identity matrix.", params: [["n", "integer", "Matrix order."]], units: "Dimensionless.", related: ["transpose", "inv", "det"], insert: "identity(n)" }),
  F({ id: "transpose", cat: "matrix", name: "transpose", sig: "transpose(M)", tag: "Matrix & vector", desc: "Swaps the rows and columns of a matrix.", params: [["M", "matrix", "Input matrix."]], units: "Element units are preserved.", related: ["identity", "inv", "det"], insert: "transpose(M)" }),
  F({ id: "det", cat: "matrix", name: "det", sig: "det(M)", tag: "Matrix & vector", desc: "Determinant of a square matrix.", params: [["M", "matrix", "Square input matrix."]], units: "Carries the product of the element units.", related: ["inv", "identity"], insert: "det(M)" }),
  F({ id: "inv", cat: "matrix", name: "inv", sig: "inv(M)", tag: "Matrix & vector", desc: "Inverse of a square, non-singular matrix.", params: [["M", "matrix", "Square input matrix."]], units: "Element units invert.", related: ["det", "transpose", "lsolve"], insert: "inv(M)" }),
  F({
    id: "eigenvalues",
    cat: "matrix",
    name: "eigenvalues",
    sig: "eigenvalues(M)",
    tag: "Matrix & vector",
    desc: "Eigenvalues of a square matrix, returned as a vector (may be complex).",
    params: [["M", "matrix", "Square input matrix with one consistent unit, or unitless."]],
    units: "Every entry must share one dimension; each eigenvalue carries that unit.",
    related: ["det", "inv", "lsolve"],
    insert: "eigenvalues(M)",
    example: {
      caption: "Principal values of a diagonal stiffness-like matrix:",
      regions: ["lambda := eigenvalues([[2, 0], [0, 3]])"],
    },
  }),
  F({
    id: "lsolve",
    cat: "matrix",
    name: "lsolve",
    sig: "lsolve(M, b)",
    tag: "Matrix & vector",
    desc: "Solves the linear system M·x = b for the vector x.",
    params: [
      ["M", "matrix", "Square n × n coefficient matrix (non-singular)."],
      ["b", "vector", "Right-hand-side vector of length n."],
    ],
    units: "x carries unit(b) / unit(M); a singular M is flagged rather than guessed.",
    related: ["inv", "det", "eigenvalues"],
    insert: "lsolve(M, b)",
    example: {
      caption: "Solving a 2-equation system for the unknown vector x:",
      regions: ["x := lsolve([[2, 1], [1, 3]], [3, 5])"],
    },
  }),

  /* ---- programming ---- */
  F({ id: "if", cat: "programming", name: "if", sig: "if(cond, then, else)", tag: "Programming", desc: "Returns then when cond is true, otherwise else.", params: [["cond", "boolean", "Condition to test."], ["then", "any", "Value if true."], ["else", "any", "Value if false."]], units: "then and else should share a dimension.", related: ["and", "or"], insert: "if(cond, then, else)" }),
  F({ id: "and", cat: "programming", name: "and", sig: "and(a, b)", tag: "Programming", desc: "Logical conjunction of two conditions.", params: [["a", "boolean", "First condition."], ["b", "boolean", "Second condition."]], units: "Operands are dimensionless booleans.", related: ["or", "if"], insert: "and(a, b)" }),
  F({ id: "or", cat: "programming", name: "or", sig: "or(a, b)", tag: "Programming", desc: "Logical disjunction of two conditions.", params: [["a", "boolean", "First condition."], ["b", "boolean", "Second condition."]], units: "Operands are dimensionless booleans.", related: ["and", "if"], insert: "or(a, b)" }),
  F({ id: "break", cat: "programming", name: "break", sig: "break", tag: "Programming", desc: "Program statement: exits the innermost for or while loop immediately.", params: [], units: "Not applicable.", related: ["continue", "onerror"], insert: "break" }),
  F({ id: "continue", cat: "programming", name: "continue", sig: "continue", tag: "Programming", desc: "Program statement: skips the rest of this loop pass and starts the next iteration.", params: [], units: "Not applicable.", related: ["break", "onerror"], insert: "continue" }),
  F({ id: "onerror", cat: "programming", name: "try / on error", sig: "try … on error", tag: "Programming", desc: "Program statement: runs the try body; if any line raises an error, runs the on-error body instead with the message bound to err.", params: [["try", "block", "Statements attempted first."], ["on error", "block", "Statements run when the try body fails; err holds the message."]], units: "Pass-through: the result carries whichever branch's units apply.", related: ["error", "iferror", "break"], insert: "try\n  \non error\n  " }),
  F({
    id: "error",
    cat: "programming",
    name: "error",
    sig: 'error("message")',
    tag: "Programming",
    desc: "Stops evaluation with your message — the region (or a try / on error block) reports it.",
    params: [["message", "string", "Text shown as the error."]],
    units: "Not applicable.",
    related: ["onerror", "iferror"],
    insert: 'error("message")',
    example: {
      caption: "Guarding a check with a deliberate error, caught by IFERROR:",
      regions: ['guarded := IFERROR(error("Load exceeds capacity."), -1)'],
    },
  }),

  /* ---- string ---- */
  F({ id: "concat", cat: "string", name: "concat", sig: "concat(s1, s2, …)", tag: "String", desc: "Joins two or more strings into one.", params: [["s1, s2, …", "string", "Strings to join."]], units: "Not applicable.", related: ["format", "number"], insert: 'concat(s1, s2)' }),
  F({ id: "format", cat: "string", name: "format", sig: "format(x)", tag: "String", desc: "Formats a value as a string for labels and notes.", params: [["x", "any", "Value to render."]], units: "Carries the value's unit into the text.", related: ["concat", "number"], insert: "format(x)" }),
  F({ id: "number", cat: "string", name: "number", sig: "number(s)", tag: "String", desc: "Parses a numeric string into a number.", params: [["s", "string", "Text to parse."]], units: "Dimensionless unless a unit is appended.", related: ["format", "concat"], insert: "number(s)" }),

  /* ---- engineering ---- */
  F({ id: "reynolds", cat: "engineering", name: "Re", sig: "Re(ρ, v, L, μ)", tag: "Engineering", desc: "Reynolds number characterising a flow regime.", params: [["ρ", "density", "Fluid density."], ["v", "velocity", "Flow velocity."], ["L", "length", "Characteristic length."], ["μ", "viscosity", "Dynamic viscosity."]], units: "Dimensionless result; arguments are checked for consistency.", related: ["sqrt"], insert: "rho * v * L / mu" }),
  F({ id: "hypot", cat: "engineering", name: "hypot", sig: "hypot(a, b)", tag: "Engineering", desc: "Euclidean norm √(a² + b²) — resultant of two orthogonal components.", params: [["a", "real", "First component."], ["b", "real", "Second component."]], units: "Both arguments must share a dimension; the result keeps it.", related: ["sqrt", "max"], insert: "hypot(a, b)" }),

  /* ---- math & trig (spreadsheet rounding) ---- */
  F({
    id: "roundup",
    cat: "mathtrig",
    name: "ROUNDUP",
    sig: "ROUNDUP(x, [digits])",
    tag: "Math & trig",
    desc: "Rounds x away from zero to the given number of decimal places.",
    params: [
      ["x", "real | quantity", "Value to round."],
      ["[digits]", "integer", "Decimal places (default 0)."],
    ],
    units: "Rounds the magnitude and keeps the unit (ROUNDUP(2.3 mm, 0) → 3 mm).",
    related: ["mround", "int", "abs"],
    insert: "ROUNDUP(x, 2)",
    example: {
      caption: "Sizing a bolt count up to the next whole unit:",
      regions: ["n := ROUNDUP(2.345, 2)"],
      format: { decimals: 2, trailingZeros: true },
    },
  }),
  F({ id: "mround", cat: "mathtrig", name: "MROUND", sig: "MROUND(x, m)", tag: "Math & trig", desc: "Rounds x to the nearest multiple of m.", params: [["x", "real | quantity", "Value to round."], ["m", "real", "Multiple to snap to."]], units: "Rounds the magnitude and keeps x's unit.", related: ["roundup", "int"], insert: "MROUND(x, 5)" }),
  F({ id: "int", cat: "mathtrig", name: "INT", sig: "INT(x)", tag: "Math & trig", desc: "Rounds x down to the nearest integer (toward negative infinity).", params: [["x", "real | quantity", "Value to floor."]], units: "Keeps the unit of the argument.", related: ["roundup", "mround"], insert: "INT(x)" }),
  F({ id: "sumproduct", cat: "mathtrig", name: "SUMPRODUCT", sig: "SUMPRODUCT(a, b, …)", tag: "Math & trig", desc: "Sum of the element-wise products of equal-length ranges.", params: [["a, b, …", "vector", "Ranges of the same length."]], units: "Units multiply through each product and add into the sum.", related: ["sumif", "mean"], insert: "SUMPRODUCT(a, b)" }),

  /* ---- statistics (criteria aggregates) ---- */
  F({
    id: "countif",
    cat: "stats",
    name: "COUNTIF",
    sig: "COUNTIF(range, criteria)",
    tag: "Statistics",
    desc: "Counts the values in a range that meet a criterion.",
    params: [
      ["range", "vector", "Values to test."],
      ["criteria", "string | real", 'A comparison like ">20", "<>0", or a value.'],
    ],
    units: "Compares each value's magnitude; a uniform-unit range compares consistently.",
    related: ["sumif", "large", "mean"],
    insert: 'COUNTIF(range, ">0")',
    example: {
      caption: "How many bay loads exceed 20 kN:",
      regions: ['n := COUNTIF([12, 18, 41, 22], ">20")'],
    },
  }),
  F({ id: "sumif", cat: "stats", name: "SUMIF", sig: "SUMIF(range, criteria, [sumRange])", tag: "Statistics", desc: "Sums the values that meet a criterion, optionally from an aligned sum range.", params: [["range", "vector", "Values to test."], ["criteria", "string | real", "Comparison or value to match."], ["[sumRange]", "vector", "Aligned values to sum instead."]], units: "The sum keeps the unit of the summed values.", related: ["countif", "sumproduct"], insert: 'SUMIF(range, ">0")' }),
  F({ id: "large", cat: "stats", name: "LARGE", sig: "LARGE(range, k)", tag: "Statistics", desc: "Returns the k-th largest value in a range.", params: [["range", "vector", "Values to rank."], ["k", "integer", "Rank from the top (1 = largest)."]], units: "Keeps the unit of the selected value.", related: ["countif", "max", "min"], insert: "LARGE(range, 1)" }),

  /* ---- programming (logical) ---- */
  F({
    id: "iferror",
    cat: "programming",
    name: "IFERROR",
    sig: "IFERROR(value, fallback)",
    tag: "Programming",
    desc: "Returns value, or fallback if evaluating value raises an error.",
    params: [
      ["value", "any", "Expression to try (evaluated lazily)."],
      ["fallback", "any", "Result when value errors."],
    ],
    units: "Pass-through: the result carries whichever branch's units apply.",
    related: ["ifs", "switch", "if"],
    insert: "IFERROR(value, 0)",
    example: {
      caption: "Falling back to a safe default when a check can't be computed:",
      regions: ["safe := IFERROR(1 m + 1 s, -1)"],
    },
  }),
  F({ id: "ifs", cat: "programming", name: "IFS", sig: "IFS(c1, v1, c2, v2, …)", tag: "Programming", desc: "Returns the value for the first condition that is true.", params: [["c1, c2, …", "boolean", "Conditions, tested in order."], ["v1, v2, …", "any", "Value for each condition."]], units: "Branch values should share a dimension.", related: ["iferror", "switch", "if"], insert: "IFS(c1, v1, c2, v2)" }),
  F({ id: "switch", cat: "programming", name: "SWITCH", sig: "SWITCH(expr, case1, val1, …, [default])", tag: "Programming", desc: "Compares expr to each case and returns the matching value, or a trailing default.", params: [["expr", "any", "Value to match."], ["caseN, valN", "any", "Case/value pairs."], ["[default]", "any", "Result when nothing matches."]], units: "Branch values should share a dimension.", related: ["iferror", "ifs", "if"], insert: 'SWITCH(expr, 1, "a", 2, "b", "other")' }),

  /* ---- string (text) ---- */
  F({
    id: "left",
    cat: "string",
    name: "LEFT",
    sig: "LEFT(text, [n])",
    tag: "String",
    desc: "Returns the first n characters of text (default 1).",
    params: [
      ["text", "string", "Source text (numbers coerce to text)."],
      ["[n]", "integer", "Number of characters."],
    ],
    units: "Not applicable — text is dimensionless.",
    related: ["upper", "substitute", "concat"],
    insert: "LEFT(text, 3)",
    example: {
      caption: "Taking the grid prefix from a member mark:",
      regions: ['tag := LEFT("B12-edge", 3)'],
    },
  }),
  F({ id: "upper", cat: "string", name: "UPPER", sig: "UPPER(text)", tag: "String", desc: "Converts text to upper case.", params: [["text", "string", "Source text."]], units: "Not applicable.", related: ["left", "substitute"], insert: "UPPER(text)" }),
  F({ id: "substitute", cat: "string", name: "SUBSTITUTE", sig: "SUBSTITUTE(text, old, new, [instance])", tag: "String", desc: "Replaces occurrences of old with new (all, or only the nth).", params: [["text", "string", "Source text."], ["old", "string", "Substring to replace."], ["new", "string", "Replacement."], ["[instance]", "integer", "Which occurrence (default all)."]], units: "Not applicable.", related: ["left", "textjoin"], insert: 'SUBSTITUTE(text, "-", " ")' }),
  F({ id: "textjoin", cat: "string", name: "TEXTJOIN", sig: "TEXTJOIN(delim, ignoreEmpty, …)", tag: "String", desc: "Joins values with a delimiter, optionally skipping empties.", params: [["delim", "string", "Separator between values."], ["ignoreEmpty", "boolean", "Skip empty values when true."], ["…", "any", "Values to join."]], units: "Not applicable.", related: ["concat", "substitute"], insert: 'TEXTJOIN(", ", true, a, b)' }),

  /* ---- date & time ---- */
  F({
    id: "date",
    cat: "date",
    name: "DATE",
    sig: "DATE(year, month, day)",
    tag: "Date & time",
    desc: "Builds a date as a serial day number (days since 1899-12-30).",
    params: [
      ["year", "integer", "Calendar year."],
      ["month", "integer", "Month (1–12; overflow normalises)."],
      ["day", "integer", "Day of month."],
    ],
    units: "Dimensionless — dates are plain serial numbers.",
    related: ["year", "edate", "datedif"],
    insert: "DATE(2024, 1, 1)",
    example: {
      caption: "The serial number for the first of the year:",
      regions: ["d := DATE(2024, 1, 1)"],
    },
  }),
  F({ id: "year", cat: "date", name: "YEAR", sig: "YEAR(serial)", tag: "Date & time", desc: "The calendar year of a date serial.", params: [["serial", "integer", "A date serial (e.g. from DATE)."]], units: "Dimensionless.", related: ["date", "weekday"], insert: "YEAR(d)" }),
  F({ id: "weekday", cat: "date", name: "WEEKDAY", sig: "WEEKDAY(serial, [type])", tag: "Date & time", desc: "Day of week of a date serial.", params: [["serial", "integer", "A date serial."], ["[type]", "integer", "1 Sun=1…Sat=7 (default), 2 Mon=1…Sun=7, 3 Mon=0…Sun=6."]], units: "Dimensionless.", related: ["date", "year"], insert: "WEEKDAY(d)" }),
  F({ id: "edate", cat: "date", name: "EDATE", sig: "EDATE(serial, months)", tag: "Date & time", desc: "Shifts a date by whole months, clamping the day to the month's length.", params: [["serial", "integer", "A date serial."], ["months", "integer", "Months to add (may be negative)."]], units: "Dimensionless.", related: ["date", "datedif"], insert: "EDATE(d, 1)" }),
  F({ id: "datedif", cat: "date", name: "DATEDIF", sig: 'DATEDIF(start, end, unit)', tag: "Date & time", desc: 'Difference between two dates in "D" days, "M" complete months, or "Y" complete years.', params: [["start", "integer", "Start date serial."], ["end", "integer", "End date serial."], ["unit", "string", '"D", "M", or "Y".']], units: "Dimensionless.", related: ["date", "edate", "year"], insert: 'DATEDIF(start, end, "Y")' }),
];
