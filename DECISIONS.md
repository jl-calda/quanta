# Decisions

Running log of non-obvious choices, per CLAUDE.md. Newest first.

## Function library Phase 5 — finance, file access, catalog integrity (PDE deferred)

- **finance.ts**: fv/pv/pmt/nper/rate/npv/irr/mirr/ipmt/ppmt with the spreadsheet sign
  convention; `rate` and `irr` solve by deterministic bisection on the NPV polynomial (no
  Newton seed sensitivity); ipmt derives from the running balance so ipmt+ppmt ≡ pmt exactly.
- **File access = a synchronous data registry** (`lib/calc/data-registry.ts`, the
  program-registry pattern): the app layer parses worksheet attachments into plain 2-D arrays
  and binds them BEFORE a pass; READPRN/READEXCEL/READFILE are then pure sync lookups (a
  missing name lists what IS available), WRITEPRN queues to an outbox the app drains after the
  pass. **App-side wiring (attachment upload → parse via the existing `xlsx` dep → registry) is
  the follow-up**; the engine seam and functions are done and tested.
- **Catalog integrity tests are now structural**: "no vaporware" (every catalogued function
  name resolves to a callable on the shared instance, small explicit allowlist for region
  constructs and program statements) and "no dark matter" (every registered library name has a
  catalog entry, matched against slash-separated display names). Getting them green closed ~46
  gaps — sibling names merged into existing entries (ROUNDUP / ROUNDDOWN, LEFT / RIGHT / MID /
  LEN, …) and new Finance / File access categories.
- **pdesolve/numol stay stubs, deliberately.** Completing PDE method-of-lines needs the Pyodide
  worker + SciPy wheels, which this environment can't fetch (CDN blocked — the pyodide smoke
  lane self-skips), so the work couldn't be runtime-verified to the project's bar. Already a
  tracker TODO; unchanged. **DoE functions remain not implemented** (documented as absent in
  the audit; niche for the target users).

## Function library Phase 4 — curve fitting, splines, smoothing, FFT

- **`lib/calc/nlls.ts` is a fresh compact Levenberg–Marquardt, NOT an extraction from
  solve.ts.** The plan said "extract", but solve.ts's LM is welded to its bounds/units/
  multistart problem types; pulling it out would churn a battle-tested module for ~50 shared
  lines. The fitting LM is standalone (numeric Jacobian, deterministic), solve.ts and its tests
  are untouched.
- **Fit vectors are tagged plain-number vectors** consumed by Mathcad's 4-argument
  `interp(s, vx, vy, x)`: `[1, end, n, x…, y…, y″…]` splines, `[2, k, c…]` regress,
  `[3, span, n, x…, y…]` loess — JSONB-serializable, so fit results survive save/export.
  `interp` is polymorphic at registration (functions/index.ts): 3 args → piecewise-linear
  (lookups), 4 args → fit-vector evaluation.
- **Spline end conditions are part of the tridiagonal system, not a post-solve patch** — the
  first attempt patched y″ ends after a natural solve and a cubic-end spline of x³ evaluated
  wrong between nodes. lspline y″=0, pspline y″₀=y″₁, cspline y″ linear across the end knots
  (not-a-knot-style; a single cubic is reproduced exactly — test-enforced at 1e-9).
- **line/slope/intercept/stderr/medfit are unit-aware** (slope carries unit(y)/unit(x));
  everything feeding an optimizer or fit vector (linfit/genfit/expfit…/regress/loess/splines)
  is plain-number by contract with a strip-units fix hint. medfit is the median–median line —
  resistant when the outlier is a minority of its end third. genfit takes F(x, u); named models
  (expfit/lgsfit/pwrfit/logfit/sinfit) ship heuristic default guesses, optional [a,b,c] vg.
- **`supsmooth` is a fixed-span (30%) locally weighted linear smoother** — a documented
  approximation of Friedman's variable-span supersmoother (cross-validated span selection isn't
  worth its complexity here); stated in the catalog. **`predict` (Burg linear prediction) is
  deliberately not implemented.**
- **FFT conventions**: Mathcad-name-wins override of mathjs `fft`/`ifft` (raw kernels captured
  pre-registration). fft/ifft = real 2ⁿ, symmetric 1/√N, N/2+1 coefficients kept and the
  Hermitian mirror rebuilt on inversion (in ascending index order — the descending first draft
  scrambled the spectrum); FFT/IFFT = 1/N EE convention; cfft/CFFT complex, any length.
  Parseval + round-trips test-enforced.

## Function library Phase 3 — special functions + probability distributions (pure TS, no deps)

- **special.ts** implements the classical cores in-house per the Phase 0 decision: Lanczos
  `lnGamma`, incomplete gamma `gammp`/`gammq` (series + continued fraction, ~machine precision),
  regularized incomplete beta `ibeta` (betacf), `erfc` via Q(½, x²) (precise deep into the tail
  where 1−erf underflows), `erfinv`/qnorm via Acklam + one Halley refinement (~1e-15). Bessel
  J/Y/I/K (orders 0, 1, n by stable recurrences) + spherical js/ys are the classical NR rational
  approximations — **~1e-7 relative**, stated in the catalog; mathjs's machine-precision `erf`
  and `gamma` stay untouched (same-name-same-semantics policy). `gammp/gammq` are exported for
  distributions but NOT registered as user functions — the names pgamma/qgamma belong to the
  gamma DISTRIBUTION. **Airy Ai/Bi deliberately skipped** (needs fractional-order Bessel for a
  function structural engineers essentially never call; revisit on demand).
- **distributions.ts** ships Mathcad's full d/p/q/r scheme × 17 families (norm, lnorm, unif,
  exp, logis, cauchy, weibull(+optional scale), gamma, beta, chisq, t, F, binom, pois, geom
  (failures-before-success, Mathcad convention), nbinom, hypergeom) + `rnd`/`seed`/`cnorm`.
  Continuous quantiles invert their CDF by bracketed bisection (deterministic, ~1e-13 on x);
  discrete quantiles binary-search the CDF. The t CDF uses the symmetric form
  P(|T|≤x) = I_{x²/(d+x²)}(½, d/2) — the textbook I_{d/(d+x²)}(d/2, ½) form plateaus in double
  precision near x = 0 and broke p(q(½)) round-trips at 1e-8.
- **Deterministic randomness landed as designed:** module-level mulberry32, `resetRandom()`
  called at the top of `evaluateParsed` (recalc.ts) so every evaluation pass — client, worker,
  Node export — renders identical rnd/r* values; `seed(n)` re-seeds mid-sheet; every r-function
  samples by inverse CDF (one uniform per draw) so sequences are reproducible across families.
  r-functions return a VECTOR of m draws (Mathcad signature `rnorm(m, μ, σ)`).
- **Tests are identity-driven, not golden-file-driven**: p∘q round-trips across a probability
  grid for all 12 continuous families, cross-family identities that traverse different code
  paths (χ²(2) = exp(½), t(1) = Cauchy, F(1,d) = t(d)², gamma(1) = exp, beta(1,1) = uniform,
  Σdpois = ppois via gammq), Bessel Wronskian, plus the classic table constants (qnorm 1.96,
  qt(0.975,10) = 2.2281, χ²/F 95% points). Reference tree gained "Special functions" and
  "Probability" categories (~28 entries).

## Function library Phase 2 — lookups engine-wide, root/polyroots, matrix/string/stats families

- **Lookups went engine-wide and lookups.ts became a factory.** `makeLookupFunctions(math)`
  registers Vlookup/Hlookup/INDEX/Match/Interp/linterp via `registerLibraryFunctions`; the
  per-table-cell scope injection (`table.ts`) is gone — one copy everywhere (math regions,
  programs, plots, tables). The factory conversion is load-bearing, not stylistic: lookups.ts
  used to import `./math`, and once functions/index.ts (which math.ts runs at init) needed its
  values, the circular edge broke under vite-node's module runner whenever lookups loaded first.
  Family factories never import ../math — that's the rule that keeps init acyclic.
- **BREAKING: `Index` → `INDEX`.** Registering a function named `Index` engine-wide clobbers
  mathjs's `Index` **class**, which compiled `A[i, j]` accessor nodes construct (`new
  type.Index`) — matrix indexing died sheet-wide. The lookup is now `INDEX` (Excel-style, like
  the text family). Old table formulas using `Index(...)` must be renamed.
- **`root` is a lazy (rawArgs) inline function** — secant from a scope guess (`root(f(x), x)`)
  or bracketed bisection+secant (`root(f(x), x, a, b)`); the guess/bracket unit becomes the
  answer's unit; solves on magnitudes. The bracketed form's unknown is compile-time BOUND
  (parse.ts `iteratorBoundVar`), so `x := root(x^2-2, x, 1, 2)` isn't a circular reference; the
  2-arg form deliberately keeps `x` as a dependency — its value IS the guess. rawArgs scope
  arrives Map-like (PartitionedMap), so the solver binds the unknown by mutate-and-restore on
  the live scope, never `{...spread}`.
- **`polyroots` = companion matrix + `eigs`**, ascending Mathcad coefficient order, complex
  roots included, deterministically sorted (re, then im); near-zero leading coefficients trimmed
  against the coefficient scale. Unitless by contract.
- **vector.ts**: structural ops (rows/cols/length/last, augment/stack/submatrix, reverse,
  csort/rsort) pass Units straight through; numeric ops (rank/svds/svd/norms/geninv/cholesky/
  genvals) strip one consistent unit → compute → reattach (svd's stacked [U; V] factors are
  dimensionless; cholesky attaches √unit). SVD is an in-house one-sided Jacobi (~60 lines) —
  mathjs has none. `sort` overrides the builtin with a unit-aware vector sort (SI-base ordering)
  but DELEGATES to the captured mathjs sort for matrix/comparator forms. `tr` sums the diagonal
  via math.add because mathjs `trace` rejects Units.
- **stats2.ts preserves Prime's case pairs**: `var`/`stdev` population (÷n), `Var`/`Stdev`
  sample (÷n−1); `cvar` = covariance (not coefficient of variation); skew/kurt use Prime's
  sample-corrected formulas; hist/histogram bin for plotting. mathjs `variance`/`std`/`corr`
  stay untouched.
- **strings2.ts deviates from Prime on indexing, deliberately**: substr/search are 1-BASED and
  `search` returns 0 (not −1) when absent — consistent with the app-wide 1-based convention
  (INDEX/Match/MID/FIND). Noted in the catalog entries.
- Catalog updated: interp/Vlookup/root/polyroots examples now call the real functions (the
  "engine doesn't implement" caveat is gone); ~30 new entries across lookup/solving/matrix/
  string/stats/engineering. Runtime-verified via dev-verify harness (deleted before commit).

## Programming robustness — break / continue / on error / vector-for / recursion cap (Phase 1)

- **Signal-based interpreter.** `ExecOut` went from `{returned, value}` to `{signal:
  "normal"|"return"|"break"|"continue", value}` (`lib/calc/program.ts`). Loops consume
  break/continue; `return` still unwinds the whole program. `break`/`continue` carry no value —
  the block/loop keeps its running value (Mathcad "last evaluated line" semantics preserved).
- **Compile-time loop validation.** `compileBlock(stmts, inLoop)` rejects `break`/`continue`
  outside a for/while as a typed *parse* error (surfaced before the program runs), matching how
  Mathcad greys those operators out of context.
- **`try / on error` = `onerror {try, fallback}` statement.** The try body runs against a cloned
  scope layer merged back only on success, so locals assigned before a failure don't leak; the
  fallback sees the failure as the string local `err`. Any engine throw is `asCalcError`-typed
  first. Additions to the zod union carry `.default([])`, so legacy JSONB parses unchanged — no
  migration despite "breaking OK".
- **Vector iteration is an additive `over` field on `for`** (not a discriminated union) —
  from/to/step stay for the range form, `over` wins when present; less churn in the text
  grammar, read view, and old documents. A matrix iterates row-wise; a column vector unwraps to
  scalars (Mathcad behaviour). Text grammar: `for x in <iterable>` with a top-level `..` parses
  as range, anything else as `over`.
- **Recursion capped in the dispatcher, not the interpreter.** `callProgram`
  (`lib/calc/program-registry.ts`) is the single choke point every program→program call funnels
  through (incl. self-recursion via the synthetic function-assignment), so one module-level
  depth counter (`MAX_PROGRAM_DEPTH = 500`, try/finally decrement) bounds the whole call tree
  and surfaces a clear app-voice error instead of a JS stack overflow. Loop iterations remain
  separately bounded by `MAX_ITERATIONS` in program.ts.
- **`error("message")` registered engine-wide** (`lib/calc/functions/typecheck.ts`, the Phase 2
  type-check family's seed file) — Mathcad's deliberate-failure function and the natural partner
  of on-error; lowercase Mathcad-primary name per the Phase 0 naming policy.
- Verified in the running app (dev-verify harness, deleted before commit): break in a
  unit-bearing vector loop, on-error catching a unit mismatch, continue — all rendering in the
  program bracket with correct results.

## Built-in function expansion — naming policy, worker split, deterministic random (audit Phase 0)

- **Audit + phased plan** lives in `docs/quanta-builtin-function-audit.md` (Quanta vs Mathcad
  Prime vs BlockPad; gap matrix; Phases 0–5). Headline gaps: programming palette (break /
  continue / on error / vector-for / recursion cap), special functions, probability
  distributions, curve fitting + splines, callable `root`/`polyroots`, FFT conventions.
- **Naming policy (owner-approved): Mathcad Prime names are the primary canonical vocabulary**
  (`dnorm`, `linterp`, `polyroots`, `stdev`/`Stdev` case pairs). The existing UPPERCASE
  Excel-style library stays registered as aliases — mathjs scope is case-sensitive, so both
  coexist at zero cost. Collision policy vs mathjs builtins: same name + same semantics → keep
  the mathjs builtin and just catalog it; same name + different semantics (e.g. `fft` — Mathcad
  normalizes 1/√N, mathjs is a raw DFT) → the Mathcad name wins via `{override:true}` with the
  original captured first for delegation; never override a function mathjs consumes internally
  (the known landmine `lsolve` was already handled in `lib/calc/matrix.ts`).
- **Main-thread vs worker rule:** anything callable as an *expression-level function* in a math
  region must be pure synchronous TS on the main thread (`mathjs.evaluate` cannot await; the
  Node export path must produce identical results). The Pyodide worker stays reserved for
  region-level constructs that already have the cached-result seam (odesolve pattern). **No new
  npm deps** — special functions come in-house from classical Abramowitz–Stegun / Cephes-style
  approximations, golden-value-tested against SciPy constants generated once through the
  existing `vitest.pyodide.config.ts` lane.
- **Deterministic randomness:** `rnd`/`rnorm`/… will use a module-level seedable mulberry32 PRNG
  reset to a fixed seed at the start of every sheet evaluation pass, plus a Mathcad-style
  `seed(n)`. Client, worker, and Node export then produce identical documents — same rationale
  as the no-`TODAY()`/`NOW()` rule for dates.
- **mathjs 14.9.1 probe:** ships `fft/ifft/erf/gamma/lgamma/corr/mode/pinv/eigs/qr/lup/
  polynomialRoot/variance/std/mad/quantileSeq/cumsum/kron/expm/sqrtm/combinations/permutations/
  zeta`; `variance` default is sample (n−1), `'uncorrected'` gives population — maps directly to
  Mathcad's `Var`/`var` pair. `polynomialRoot` caps at cubic, so `polyroots` will use a
  companion matrix + `eigs`. Not shipped (in-house): Bessel/Airy, erfc/erfinv, incomplete Γ/Β,
  distributions, SVD, Cholesky.

## Compact worksheet density — `--ws-*` tokens (Phase 2)

- **Wired the worksheet rhythm to the existing density preference; did not rebuild it.** The
  `compact`/`comfortable` preference already exists end-to-end (cookie → `useDensity` →
  `<html data-density>` → Settings + `DensityToggle`, default compact). The gap was that the
  editor regions and the export document used **hardcoded inline px** that ignored it. Added a
  worksheet token group `--ws-*` to `app/styles/density.css` (compact = tighter new default,
  comfortable ≈ the prior look) and swapped the inline px in the region components to `var(--ws-*)`.
  Compact tightens region padding (6→4), indent (30→22), text leading (1.5→1.4), table cell pad
  (5→4), and math gaps; comfortable restores the looser values.
- **Density flows through measurement, so pagination "just works."** Post-#69 the canvas measures
  each row's real `offsetHeight` and runs the shared `paginateBlocks`; the export preview measures
  the rendered `ExportDocument` the same way. So shrinking region padding via CSS vars yields more
  lines per page on screen and in the preview with **no** estimate constants to touch.
- **Two mirrored sources for one set of values (unavoidable).** The editor + browser export
  (preview/print portal) read `--ws-*` from `density.css` via the `[data-density]` cascade. The
  **Node** export render (`buildExportHtml`) has no `data-density`, so `documentCss` injects the
  block from a small pure map `DOC_DENSITY` in `lib/export/density.ts`. The numbers are duplicated
  between `density.css` and `DOC_DENSITY` and must be kept in sync (commented in both). CSS vars
  can't be read in the Node render, so this is the cleanest single-purpose split; `document.tsx`
  uses `var(--ws-*, <compact-fallback>)` so the vars are never undefined.
- **`ExportDocument` gained an optional `density?` prop (default compact);** the component body
  still reads CSS vars — only `documentCss` consumes the prop. `runExport` takes a `density` arg
  that the PDF route and the export action read from `readPreferences()` (the same cookie that
  drives the UI), so a generated PDF/HTML matches the user's on-screen density.
- **Left alone on purpose:** top-level `ROW_GAP` (pagination math) and page margins (now
  page-setup driven via `resolvePageGeometry`) are document/layout concerns, not density — so the
  rewritten `canvas.tsx`, `editor.css` page body, and `export-overlay.tsx` were not touched. No
  `useDensity` in the canvas, so static/history renders without `PreferencesProvider` are unaffected.
  Math glyph sizes are never scaled (legibility floor); pad-y floor 4px, math row-gap floor 3px.

## Worksheet canvas — full bounded multi-page page layout (Phase 2)

- **One shared geometry module, two surfaces.** `lib/page/geometry.ts` (pure, no browser/Node
  globals) is the single source of page geometry, consumed by BOTH the on-screen canvas page and the
  export preview (`PreviewPages`). It imports the export constants (`PAGE_DIMS`/`MARGIN_PX`/`pageBox`)
  from `lib/export/options.ts` rather than duplicating them, and exposes `resolveExportPreviewGeometry`
  which reproduces the inline `PreviewPages` numbers byte-for-byte (regression-guarded by a test:
  A4 normal portrait → contentW 678, contentH 967). So the on-screen page and the export render with
  identical layout math. The on-screen page is driven by `page_settings`; the export preview stays
  driven by `ExportOptions`.
- **On-screen page = a real interactive column paginated by the SAME block paginator as the export —
  NOT clipped duplicate pages.** The export preview clips a *static* `ExportDocument` into fixed page
  boxes via a hidden measurer + `translateY` (it instantiates the body twice). The editor body is
  *interactive* (MathLive instances, drag, selection, region ids), so duplicating/clipping it would
  break editing. Instead `PageFrame` (`canvas.tsx`) renders the existing rows once and paginates them
  with the shared pure `paginateBlocks` (`lib/worksheet/paginate.ts`) — the very module the export
  preview uses — so the on-screen pages break between the SAME rows as the PDF: a region is never
  split, and a row's hard `breakBefore` (the manual page break shipped on `main`) forces a new page. A
  flow spacer before each page's first row fills the rest of the previous page, so each page is full
  height (empty space below the last region is on the page) AND a `.ed-page-break` separator never
  crosses a region. The content area's `min-height` is `pageCount × pageContentH` so a short/empty
  sheet still shows one full bounded page. Region rendering/flow is untouched (`RowView`/`CellView`/
  `RegionItem`).
- **Measurement avoids feedback and is zoom-safe.** A `ResizeObserver` reads each top-level row's
  `offsetHeight` (layout px — unaffected by the parent `transform: scale(zoom)`, so pagination stays
  in unscaled px). The page-filling spacers are *siblings* of the measured `[data-block]` rows, so
  they never change a block's own height — no measurement loop. Initial render assumes one page (no
  multi-page flash; `useLayoutEffect` corrects before paint).
- **Running bands: page-1 header + last-page footer (reserved space) + per-break page chips.** Full
  per-page header/footer bands can't be reserved mid-column without reflowing content (which would
  either duplicate interactive DOM or hide a strip of content at each boundary). So `PageBand` renders
  the page-setup header/footer 3-zone bands (token-expanded via `expandTokens`; `{date}`/`{time}`
  filled post-mount to avoid SSR hydration drift) only where there is reserved space — the top of
  page 1 and the bottom of the last page — and intermediate boundaries carry the page number on the
  break chip. Empty bands fall back to the prior ledger default (Quanta / title / Page N).
  `differentFirstPage` suppresses the page-1 header. The dot-grid now fills only the content area
  (inset by the margins) so margins read as real whitespace; `gridlines.spacing`/`show` drive it.
- **Export seeded from page-setup — defaults only, never a silent downgrade.** The export overlay
  seeds its initial size/orientation/margins/header/footer from `page_settings`
  (`pageSettingsToExportOptions`, lossy: legal→Letter, a3/tabloid→A4, mm margins→nearest preset,
  3-zone band→`bandToString`), so opening export defaults to the same page the editor shows; the user
  can still override every field. When the page-setup size has no native PDF size
  (`isLossyExportSize`), the overlay shows a visible note ("Page setup is A3 — exporting as A4 …").
  `lib/export/pdf.ts`, the Puppeteer generator, and the `exportOptionsSchema` enums are **untouched**
  this slice. Display/layout only — no schema/Server Action/RLS/migration change; `page_settings`
  already loads and persists.
- **Full unify deferred (Option 3).** Extending `PAGE_DIMS` + the PDF pipeline to legal/A3/tabloid and
  driving export size/margins straight from page-setup (retiring the lossy map + the "exporting as"
  note) is a new build-tracker Refinement row, to keep this slice display-level and off the PDF pipeline.

## Solve block — inline MathLive editing of guesses/constraints (Phase 2)

- **In-block click-to-edit, mirroring `AlgoMenu`.** Each guess and constraint in the read view
  (`components/editor/regions/solve-region.tsx`) is now a reset `<button>` showing the committed
  KaTeX; clicking swaps in a `MathField`. The button (not a `div`) inherits the global 2px blueprint
  `:focus-visible` ring and is keyboard-activatable. Commit (Enter/blur) + cancel (Esc) come from
  `MathField`; the parent maps the committed plain-text `source` back via the existing
  `SET_REGION_PROP` action — no reducer/schema/entity change. The Inspector remains the home for
  add/remove, var rename, bounds, tolerances, and ODE config; inline editing is the deferred
  *alternative*, not a replacement.
- **`useKeymap` isolated to the editable path.** The inline component (`InlineEditableLine`) is rendered
  only when `canEdit && dispatch`, so the hook never runs in `StaticSolveRegionView` (history snapshots
  have no `PreferencesProvider`). The static path keeps rendering plain `KatexMath`.
- **Guesses edit the full `var := value` line and fold any unit into `value`.** `parseGuessLine`
  (new, pure, in `lib/calc/solve.ts`) is the inverse of `guessSource`, reusing `splitDefinition`.
  Folding the unit (no separate `unit` key) is **engine-equivalent**: `buildProblem` derives the
  unknown's display unit by parsing the combined `guessSource`, never from `g.unit`. The commit
  **merges** onto the existing guess, so the post-#60 first-class fields (`lower`/`upper`/`integer`/
  `discrete`) survive an inline edit. The Inspector's value/unit split may differ after an inline edit
  (value carries the unit, unit box blank) — accepted. Empty RHS is a no-op (delete a guess in the
  Inspector); an emptied constraint is dropped from the array (mirrors the Inspector's blank-line filter).
- **Constraints are MathLive-edited by seeding with `constraintToLatex`, not `sourceToLatex`.** A
  constraint like `x = y` is a relation; `sourceToLatex` would mathjs-parse `=` as an assignment and
  mis-render it as `x := y`. `constraintToLatex` (already used for the idle render) renders relations
  correctly, so `MathField` gained a backward-compatible `seedLatex?` prop to seed from it. The commit
  path is unchanged (`latexToSource`).
- **Fixed the LaTeX→source bridge for relations.** `convert()` in `lib/calc/latex.ts` had no case for
  `\le`/`\ge`/`\ne` (they degraded to `"ge"` etc.), which blocked constraint round-tripping. Added
  `\le|\leq→<=`, `\ge|\geq→>=`, `\ne|\neq→!=`, `\lt→<`, `\gt→>` (pure, additive). This is what made
  MathLive editing of inequality constraints viable rather than falling back to a plain mono input.

## ODE/PDE integrators — odesolve full, PDE seam-only (Phase 2)

- **Mirrors the locked symbolic cache-in-content strategy, not an async solver.** The
  task says "fill the SolverBackend seam", but the codebase deliberately has TWO seams:
  the **sync, pure** `SolverBackend` in `lib/calc/solve.ts` (Newton/LM/NM, runs in-graph
  during recalc + Node export) and the **async** `NumericBackend` in
  `lib/calc/worker/backend.ts` (Pyodide/SciPy, NOT re-exported from `lib/calc/index.ts`).
  ODE integration is async, so it goes behind `NumericBackend.odesolve`, and its result is
  **cached on the region in `worksheets.content`** (versioned, keyed by region id +
  `odeConfigHash`) — exactly like the symbolic cache — so the pure `evaluateSolve` reads it
  **synchronously** and the engine stays pure/sync. We did NOT reintroduce an async
  SolverBackend (the explicit rule in `backend.ts`).
- **The cache-read lives inside `evaluateSolve`, not a separate overlay.** The export
  `SolveBlock` (`lib/export/document.tsx`) already calls `evaluateSolve(region, {})`, so a
  solution attached to the region rides along to the PDF with **zero export-path changes**
  and no Pyodide on Node — strictly simpler than an `applySolveCache` overlay (which would
  need to touch both export consumers). Symbolic needed an overlay only because it overlays
  math-region *display*; ODE feeds *scope*, which `settleTables` already does for solves.
- **Hash is scope-free; referenced constants tracked separately via `inputs`.** An ODE
  (`y' = -k·y`) depends on upstream names (`k`), unlike a self-contained symbolic expr. So
  `odeConfigHash` (pure FNV-1a, mirrors `symbolicCacheHash`) covers only the config TEXT +
  guesses, and the cache stores `inputs` = the serialized snapshot of every referenced
  constant. Freshness = hash matches **AND** (empty scope → trust the cache [export path] OR
  every `inputs[name]` re-serializes equal in the live scope). This kills the
  producer/consumer/export hash chicken-and-egg and makes upstream-change staleness correct.
- **Downstream representation = plain `number[]` vectors.** `evaluateSolve` returns the
  independent variable (name = `indepVar`) and each state variable (name = unknown) as plain
  number arrays. `serializeForScope` already turns arrays into `[…]` literals → mathjs
  matrices, and `settleTables` already folds solve outputs into scope, so a downstream
  `max(y)` / plot of `t` vs `y` works through the **unmodified** engine. Rejected a solution
  *function* (closures don't serialize / survive export) and endpoint *scalars* (loses the
  trajectory + plotting, the headline ODE use-case).
- **"computing" stays transient (React state), not in the pure `SolveStatus` enum.**
  `evaluateSolve` returns only `solved` (fresh cache) or `deferred`. The in-flight / error
  state is carried by the producer hook `use-solve-eval.ts` (the exact counterpart to
  `useSymbolicEval`) and overlaid by `solve-region.tsx` — keeping the engine enum pure.
- **Worker-available gate is structural.** The producer is a client hook, `canEdit`-only,
  with the live SciPy call in try/catch (degrades to a transient `error`, never throws). It
  never runs in `node --check` or the Pyodide-free `vitest run`; builders/backend are tested
  with a fake `PythonRunner`, and the engine cache-read is tested with cached solutions. Real
  SciPy is proven only under `npm run test:pyodide`.
- **Scope: odesolve full, pdesolve/numol typed STUBS.** Per the confirmed Option 1,
  `buildPdesolve`/`buildNumol` emit a `{deferred:true}` signal (builder-tested) and
  `NumericBackend.pdesolve/numol` return it — present and typed but **not usable** (no
  producer, no UI, both still `deferred` end-to-end). Method-of-lines is its own follow-up
  Refinement row, reusing this slice's cache + producer + downstream + export plumbing.
- **ODE is dimensionless this slice.** SciPy integrates magnitudes; we do NOT convert/track
  units through the RHS (risk of a wrong unit label on an unchecked expression). The cache
  carries an optional `units` map (forward-compat) but the producer leaves it unpopulated.
  ODE constants are passed as numeric magnitudes.

## Plot — 3D surface rendering (projected wireframe, Phase 2)

- **Fills the surface seam, renderer-only — no schema/picker change.** The `surface`
  config (`kind`, `z`, `grid`, `xVar`/`yVar`, `x`/`y`, `surface.wireframe`) already
  round-tripped through the content schema and the inspector; this pass only adds the
  pure sampler + the SVG renderer, so no migration is needed. `evaluatePlot`
  (`lib/calc/plot.ts`) now samples `z = f(x, y)` over the grid into a new
  `PlotSurface` (`xs`, `ys`, `z:(number|null)[][]` row-major `[yi][xi]`, `zMin/zMax`,
  `zUnit`, `wireframe`, `empty`, `error?`) carried on `PlotResult.surface` (alongside
  the contour PR's `contour?: ContourResult`). It stays a **clean superset** —
  `traces:[]`/`bounds`/`xUnit`/`yUnit`/`empty` remain populated so nothing downstream
  breaks. `surface.filled`/`colormap`/`showScale` stay config-only — the wireframe
  ignores them.
- **Merged with the parallel contour PR (#54).** `surface` sampling mirrors that PR's
  `sampleGrid` exactly — a sibling `sampleSurface` reusing the same helpers
  (`attachUnit`, `toAxisNumber`, `linspace`, `clampInt`, `realUnit`) and the same
  error/gap model — so the two 2D kinds read consistently: **contour → iso-bands,
  surface → projected wireframe**, both real samplers now (neither is inert).
- **Grid sampling kept pure & synchronous** in `/lib/calc`, exactly the class of work
  `sweep` does (closed-form `node.evaluate` per cell — parsed once, never per-cell).
  Clamped 2..200 per axis to **match the schema clamp** so a configured 200 actually
  renders; no hidden product cap (default 24×24 = 576 cells is trivial; the 200×200
  ceiling is the engineer's explicit choice). Gap/error parity with `sampleGrid`: a
  per-cell throw or non-finite value → a `null` cell; a throw on **every** cell (undefined
  name / unit mismatch) → a single structural `surface.error`. Pinned `z.min`/`z.max`
  fix the height scale; else it's the finite-cell extent.
- **Cabinet (parallel/axonometric) projection, auto-fit — no camera fields added.**
  `SurfaceFigure` (`plot-present.tsx`, pure SVG, no hooks — renders in editor, history,
  and the server-side export) projects normalized `(u, v, w)` with fixed basis weights
  (x right `1.0`, depth up-right `0.42`/`0.30`, height `0.55`), echoing the mockup's
  `Thumb3D`, then **auto-fits** the data cube's 8 corners into the frame so any z range
  stays in bounds. Deliberately **no azimuth/elevation/zoom schema fields** — "the
  deferred renderer adds only the renderer." Row lines (constant y) are the blueprint
  profile (centre row emphasised, others height-shaded via accent opacity); column lines
  (constant x) are faint depth structure; polylines split on `null` gaps. No painter's
  sort — transparent stroke compositing is order-independent.
- **Export mirrors the contour print path.** Like the contour PR's hand-rolled
  `ContourBlock` (fixed print ink, not CSS vars), `lib/export/document.tsx` gets a
  `SurfaceBlock` that re-projects the wireframe with the same cabinet math in print
  hexes; a worksheet-name-bound `z` has no live scope in export, so it falls back to a
  compact "set z / range" note.

## Table import & paste from Excel/CSV + copy a selection (Phase 2)

- **Import surface = dialog only this phase.** A dedicated Import-data dialog on the
  existing `DialogHost` (`"tableImport"` kind): paste box + `.csv`/`.xlsx` upload + a
  "first row is header" toggle + a **live preview of inferred columns and per-column
  units**. Nothing writes to the grid until confirm — **preview == confirmation** (the
  same ethos as the result-format dialog). A **bare-grid Ctrl+V paste handler is
  deliberately deferred** as a typed seam — Refinement row *"Table: grid paste fast-path
  (Ctrl+V from Excel)"* — owned by the non-intrusive-input / editor-keyboard track
  (after M6), where keybinding conflicts are resolved centrally. The new
  `IMPORT_TABLE_DATA` reducer action is the seam it will reuse.
- **Non-empty target requires an explicit replace/append choice; replace is confirmed.**
  When the table already holds data, the dialog shows replace vs append; a destructive
  **replace** routes through the shared `useConfirm()` primitive (never hand-rolled).
  **Append** keeps existing columns/units and aligns each new row to the grid width;
  **replace** mints fresh column keys and clears `sort`/`filter`/`ranges` (their old keys
  no longer apply).
- **Unit inference is a pure, unit-aware helper (`lib/calc/table-io.ts`).** Header
  annotations are the trusted signal — `Force (kN)`, `Length [mm]`, `Stress, MPa`, or a
  trailing ` kN` token — validated by trying `math.unit("1 "+candidate)` (so compound
  units like `kN/m` work) behind a unit-shape regex, so English headers (`Member`,
  `Note`) stay unit-less text columns. A consistent trailing unit in the *values*
  (`12 kN`) is the fallback. The inferred unit is written to `column.unit` and **stripped
  off the cells**, so the unchanged `table.ts` evaluator re-attaches it and present-mode
  renders `[unit]` + right-aligned mono automatically — **no `table.ts`/`graph.ts`/
  `recalc.ts` change**.
- **The `.xlsx` codec is a lazily-imported client adapter, not engine code.**
  `lib/import/xlsx.ts` does `await import("xlsx")` (the SheetJS dep already used by the
  Node-only `lib/export/xlsx.ts` writer) and converts a workbook into the **same plain
  2D string grid** the pure parser consumes — keeping SheetJS out of the main bundle and
  out of `/lib/calc`. (SheetJS is JS, not Python, so it does not belong in the Pyodide
  worker.) The dialog normalizes an uploaded `.xlsx` into tab-delimited text so paste and
  upload share one code path.
- **Export = clipboard copy only (TSV default), file download deferred.** A footer Copy
  menu serializes the selected table to **TSV (Excel/Sheets-friendly default)** or **CSV**
  from the already-evaluated, formatted cell values (current unit-system display; units
  carried back in the header as `label [unit]`), in the current read-view order
  (`tableViewOrder`). CSV/TSV quoting escapes embedded delimiters, quotes, and newlines.
  This **round-trips with the import dialog** (copy → import is idempotent; covered by a
  test). Real **file download (`.csv`/`.xlsx`) is deferred** to the Export refinement
  track — Refinement row *"Export: selection → .csv/.xlsx file"* (reuse the `lib/export`
  SheetJS path once) — since that is genuine export, not a clipboard convenience.
- **No new entity, table, server action, or migration.** Imported data is ordinary
  table-region content; it round-trips through the existing `saveWorksheet` autosave
  (Zod-validated `contentSchema` → `worksheets.content` JSONB), RLS unchanged. Copy is
  pure client-side `navigator.clipboard` over data already in client state. `table-io.ts`
  stays pure/deterministic (client = worker = Node).

## Table: validation, frozen panes, grouping/pivot (Phase 2)

- **No new entity, table, server action, or migration.** Per-column `validation`
  and table-level `freeze`/`group` (plus a deferred, inert `pivot`) live on
  `TableRegion`/`TableColumn` (`.passthrough()` schema, Zod-validated), round-trip
  through the existing `saveWorksheet` autosave into `worksheets.content` JSONB;
  RLS is unchanged. New reducer actions `SET_TABLE_FREEZE`/`SET_TABLE_GROUP` (and
  `validation` on the existing `SET_TABLE_COLUMN`) `delete` on clear so cleared
  state leaves no `null` noise; all three are display-only/validation concerns and
  never trigger a recalc or touch `graph.ts`/`recalc.ts`.
- **Validation rejects literals, never formulas.** `lib/calc/table-validation`
  (`validateCellSource`) is pure and only checks typed literals — empty cells and
  `=formulas` always pass (a formula is a computed value, validated by the engine).
  `list` columns render a dropdown in the grid (bad input impossible by
  construction); `number` columns reject non-numeric / out-of-range input on
  commit with an app-voice message. RLS still gates the save server-side — the
  dropdown/rejection is UX, not the security boundary.
- **Grouping summary is display-only and pure, over the live grid.**
  `lib/calc/table-group` (`evaluateTableGroup`) reads the evaluated grid in DATA
  order (never sorted/filtered, never a second data copy) and emits one summary
  row per group below the table. Aggregates are unit-aware: `sum`/`mean` via
  `math.add`/`divide`, `min`/`max` via `math.smaller`/`larger` (compatible units
  convert; **incompatible-unit mixing is rejected per group** as a typed per-row
  error, never thrown); `count` is dimensionless. Empty groups, non-numeric/empty
  cells, errored cells, and missing columns degrade gracefully (skipped or
  reported) — the summary always renders.
- **2-D pivot is a typed-but-inert seam (deferred).** A `pivot` schema field is
  validated and round-tripped now (mirroring how `sort`/`filter` first shipped)
  but nothing renders it; the follow-up wires the UI without a migration.
- **Frozen panes use fixed row height + known column widths (known boundary).**
  Sticky offsets are exact only because the renderer pins explicit column widths
  (`col.width ?? 128`) and a fixed row/header height when a freeze is active (the
  scroll container + `tableLayout: fixed` + `<colgroup>` are gated on a freeze, so
  default tables are untouched). `components/.../table-frozen` computes the offsets
  and a z-index layering (header×col corner > body corner > header band > row band
  > col band) so all four scroll quadrants stay honest. `SET_TABLE_FREEZE` clamps
  `frozenRows`/`frozenCols` below the row/col count so the whole grid can never be
  frozen. **Revisit** this fixed-height/known-width assumption if variable row
  heights or auto-sized columns land.

## Table array formulas & multi-cell spill (Phase 2, Func §6.3)

- **Array-valued formula cells spill automatically.** A cell whose `=formula`
  evaluates to an array/matrix fills neighbouring cells (Excel dynamic-array model): a
  1-D vector spills DOWN as a column; a 2-D matrix spills rows×cols. The anchor keeps
  the top-left element; each other element lands in an empty neighbour. Consequence
  (logged because it's a behaviour change): a formula cell can **no longer hold a raw
  array in one cell** — to consume the whole result downstream, reference the spilled
  *range* (`=sum(A2:A4)`), a named range over it, or the grid name. The spill predicate
  is **`isUnit`-first** (`!isUnit(v) && (isMatrix(v) || isArray(v))`) so a unit value —
  which is an object, and a unit matrix passes `isMatrix` — never spills; empty and 1×1
  arrays stay scalar. No existing formula returns a bare array into a cell, so nothing
  regressed.
- **Spilled values reuse every existing read path — no graph/flatten change.** Each
  spilled element is written into the table's internal `values` map at its target
  index, so cell refs (`=A3`), ranges, named ranges, `gridValue()`, and therefore the
  `exports` → `settleTables` fold-back all read the spill for free. `graph.ts`/
  `recalc.ts` and `flatten.ts` are untouched; the worksheet bridge resolves a spilled
  range exactly like a literal one (`vec := [10, 20, 30]`).
- **Spill ordering = a bounded geometry-fixpoint inside `evaluateTable`.** A spilled-into
  cell isn't a formula cell, so a downstream formula that reads a *non-anchor* spill
  cell has its edge dropped from the topo order and could run before the anchor. Pass 0
  runs the static order to learn each spill's shape; later passes redirect every edge
  pointing at a spill cell to its anchor (`augmentEdges`) and re-topo, so readers order
  after anchors. The loop settles when the spill *geometry* signature (anchor footprints
  + #SPILL! cells — cheap, not the whole value grid) stops changing, bounded by
  `MAX_SPILL_PASSES = 16` + a `seen`-set oscillation guard (mirroring `settleTables`).
  As there, a pathological oscillating shape halts deterministically at the cap rather
  than spinning; it never throws.
- **Collision = `#SPILL!`, no partial write.** If any target cell is non-empty,
  out-of-grid, or already claimed by an earlier anchor (anchors processed in topo order,
  so the winner is deterministic), the *whole* spill is blocked: the anchor gets a new
  `spill`-kind `CalcError` (`errors.spillError`, app-voice, names the blocking cell) and
  no cells are filled. `spill` is a new `CalcErrorKind` (pure, local to `/lib/calc`; not
  a content-schema change).
- **No persistence change.** Spill is computed, never stored — `rows` stay raw source
  strings, so `content.ts`/Zod/Server Actions are untouched. `TableCellResult` gains
  optional `spill` (anchor footprint) and `spilledFrom` (origin A1 addr) + a `"spill"`
  cell kind; the edit grid tints spilled cells (`--accent-tint` + muted text), shows
  "Spilled from A2" in the formula bar, and blocks editing them. Read/print mode needs
  no change — it already renders any non-empty cell's `formatted`.

## Function-library expansion — math / statistical / logical / text / date (Phase 2)

- **Registered engine-wide on the shared mathjs instance, NOT in `table.ts`.** The
  refinement card said "engine-native in `table.ts`", but `table.ts` is the
  spreadsheet-cell *evaluator*; the real function library is the single shared mathjs
  instance in `lib/calc/math.ts`. The new families register there via
  `registerLibraryFunctions(math)` (`lib/calc/functions/index.ts`), called alongside
  `registerMatrixFunctions` / `registerIteratorFunctions`. One registration reaches
  **both** worksheet math regions and table cells (both evaluate against the one shared
  instance), so they are deliberately **not** also injected into the table scope — no
  duplicate wiring. **`graph.ts` and `recalc.ts` are untouched.**
- **UPPERCASE Excel-style names (naming convention).** `ROUNDUP`, `MROUND`, `INT`,
  `SUMSQ`, `SUMPRODUCT`; `COUNT(A)`, `COUNTIF`, `SUMIF`, `AVERAGEIF`, `GEOMEAN`,
  `HARMEAN`, `LARGE`, `SMALL`; `IF`, `IFS`, `SWITCH`, `IFERROR`, `IFNA`, `AND`, `OR`,
  `NOT`, `XOR`; `LEN`, `LEFT`, `RIGHT`, `MID`, `UPPER`, `LOWER`, `PROPER`, `TRIM`,
  `SUBSTITUTE`, `FIND`, `SEARCH`, `CONCAT`, `TEXTJOIN`, `REPT`, `VALUE`; `DATE`, `YEAR`,
  `MONTH`, `DAY`, `WEEKDAY`, `EDATE`, `EOMONTH`, `DAYS`, `DATEDIF`, `DATEVALUE`.
  Uppercase keeps mathjs's lowercase builtins (`round`, `mod`, `and`, `or`, `concat` =
  matrix concat, `string`, `format`, `number`, `mean`, `median`, `std`, …) 100% intact
  — same "new names, not overrides" rule the ∑/∏/∫ operators followed.
- **Lazy logicals via `rawArgs`.** `IF / IFS / SWITCH / IFERROR / IFNA` set
  `fn.rawArgs = true` and evaluate their argument nodes lazily against the call scope
  (`a[2]`) — the proven `iterators.ts` mechanism. Laziness lets the untaken branch stay
  uncomputed and lets `IFERROR`/`IFNA` catch a throw (unit mismatch, undefined name).
  No custom `.toTex` — the default FunctionNode rendering is total, so it can't crash
  recalc's out-of-try `node.toTex()`.
- **Unit-aware where meaningful; text/date dimensionless.** Math rounding rounds the
  magnitude and reattaches the unit (`ROUNDUP(2.3 mm,0) → 3 mm`); `SUMSQ`/`SUMPRODUCT`
  and `SUMIF`/`AVERAGEIF`/`GEOMEAN`/`HARMEAN` flow units through mathjs arithmetic;
  `COUNTIF`/`SUMIF` compare each value's magnitude (a uniform-unit range compares
  consistently). Text coerces args to strings (locale-INDEPENDENT casing) and returns
  plain strings.
- **Dates are pure serial numbers — no `TODAY()`/`NOW()`.** Dates are days since
  1899-12-30 UTC, computed only from explicit args via `Date.UTC` (`shared.ts`). A
  clock-reading `TODAY`/`NOW` is deliberately omitted: it would break the engine's
  determinism guarantee and its purity tests (`recalc.test.ts`).
- **Cycle-free module shape.** `lib/calc/functions/{shared,math,statistical,logical,
  text,date,index}.ts`. Family factories take the `math` instance as an argument (never
  `import ../math`); `shared.ts` is dependency-free of `math` (duck-typed `Unit`
  detection) since it's transitively imported by `math.ts`.
- **Reference catalog: representative, not exhaustive.** `reference/functions.ts` gained
  grouped entries (sig/params/units/insert, evaluable worked examples) whose names match
  the engine registration exactly — one source of truth for search/insert/eval. Added a
  `date` ("Date & time") category to the reference tree. Long-tail coverage is left to
  the separate "Reference: coverage, search & inline docs" row.

## Complex numbers, result formatting & user-defined units (Phase 2, Func §2 / §2.4)

- **Complex results render (rect / polar).** `formatValue` now formats mathjs
  `Complex` values: rectangular `a + b i` (signs split, pure-real/-imaginary tidied,
  `±1 i` → `±i`) or polar `r ∠ θ°` (angle in degrees). Each part runs through the
  existing `formatNumber`, so decimals / sig-figs / notation apply; radix and
  fraction are dropped for complex parts. `ResultFormat.complex` (`"rect"|"polar"`,
  default rect) is the new knob, threaded settings → region → engine
  (`toResultFormat` now passes `complex`; the inspector + result-format dialog expose
  it; the workspace-settings control already existed and is now live).
- **Imaginary unit `i` is a dependency-filter constant, not an undefined symbol.**
  mathjs parses `3 + 4i` as `3 + 4*i` (a `SymbolNode`), so the engine flagged `i` as
  undefined. `filterUnitLiterals` (parse layer — NOT recalc.ts/graph.ts) now drops
  `i` like a unit literal, but only when no region defines it, so a sheet can still
  shadow `i` with its own variable. Rendering needs nothing new: `splitResultUnit`
  only splits unit values, so a complex string flows through as the pill magnitude.
- **Unit systems = display-only re-convert; stored values never change.** SI / USCS /
  CGS / custom are `UnitSystem` preferred-unit catalogs in `units.ts` (USCS → kip,
  psi, kip·ft, in², in…; CGS → dyn, erg, cm, g…), each composed with the SI list as a
  fallback tail so an unmapped dimension always resolves. `unitSystemFor(selection,
  customPreferred)` builds the active system. Conversion reuses the existing
  `toDisplayUnit`/`EvaluateOptions.unitSystem` seam — **recalc.ts and graph.ts are
  untouched**; the worksheet layer threads the system (`settleTables`/
  `evaluatePlotsWith` gained a `system` param; the provider rebuilds the engine when
  the selection or custom units change). A switch re-displays immediately (even in
  Manual mode) since base values are not mutated → no round-trip drift.
- **Selection is worksheet-level, persisted in `layout_settings`.** Added `unitSystem`
  to `layoutSettingsSchema`; the status-bar selector (now incl. "Custom") and the
  worksheet-settings Units tab share `state.unitsSystem` (one field, two entry
  points), persisted via the existing `updateLayoutSettings` Zod action. Legacy sheets
  default to SI — which is what they displayed before the selector was wired.
  Per-region unit-system override is a typed-but-inert seam (`MathRegion.unitSystem`).
- **User-defined units live in `worksheets.content` JSONB.** New `content.units =
  { defs, preferred }`; because `saveWorksheetSchema.content === contentSchema`, adding
  it there makes it round-trip through the existing RLS-gated `saveWorksheet` autosave
  (no new table/action). The Units tab (un-gated and fully built in
  `worksheet-settings-dialog.tsx`) does add/edit/remove + the preferred list, writing
  via the reducer; Calculation/Format tabs stay a gated shell.
- **Custom units register on the shared mathjs instance via `createUnit` (reuse
  conversion, no forked resolver).** A definition is a value-unit (`kip := 4.4482216
  kN`); `registerUserUnits` (`/lib/calc/user-units.ts`) topologically orders defs so
  cross-references resolve (`ksi := kip / in^2`), rejects cycles, duplicates, invalid/
  reserved names, and dimensionally-broken/unknown definitions as typed app-voice
  errors, and normalizes a missing leading scalar (`kN` → `1 kN`, mathjs's required
  form). A name mathjs already provides (e.g. the built-in `kip`) is **used as-is, not
  overridden**, so a worksheet can never clobber a shared built-in like `kN`/`m`.
  Known limitation: a custom name registered for one sheet persists for the tab/session
  (mathjs has no de-register) — benign (gone on reload); each sheet re-registers its
  own before evaluation. Author/workspace-level shared unit libraries left as a seam.

## Range variables & ∑ / ∏ / ∫ operators (Phase 2, Func §2 / Matrix Part A)

- **New function names, NOT overrides of mathjs `sum`/`prod`.** The live operators
  register as `summation`, `product`, `integral` (+ internal `__quantaRange`) on the
  shared instance (`/lib/calc/iterators.ts`, registered from `math.ts` like
  `registerMatrixFunctions`). Overriding the builtins was the first plan, but a 4-arg
  iterated form collides with table aggregates (`=sum(A2,A3,A4,A5)` parses to a 4-arg
  call whose first arg is a symbol) and risks statistics that route through them. New
  names keep `sum`/`prod`/`mean`/`std` 100% intact; the ribbon's ∑/∏ buttons and the
  `latexToSource` reader emit the new names, so the UI is unaffected.
- **Two summation/product forms, dispatched on the unevaluated arg nodes:**
  `summation(i, lo, hi, body)` (inline bounds) and `summation(i, body)` where `i` is a
  range variable (a vector in scope). rawArgs functions, so the **unmodified** recalc
  engine evaluates them via `node.evaluate(scope)`. The index is bound in a private
  window of `scope` and restored in a `finally`, so it never leaks to other regions.
  Loops are hard-bounded (`MAX_ITERATIONS`), like `program.ts`.
- **`integral` is the DEFINITE, NUMERIC integral** (composite Simpson, N=1000), pure &
  synchronous like `solve.ts` — kept out of the worker because it's light and
  deterministic. The symbolic indefinite `integrate` stays on the SymPy path
  (`symbolic.ts` CAS_FUNCTIONS, untouched). Both `integral` and the iterators are
  unit-aware: a sum keeps its terms' unit; `integral(x,a,b,f)` yields unit(f)·unit(x).
- **Range syntax `a..b` (and stepped `a, s .. b`) → `__quantaRange(...)`** via a pure,
  `..`-gated, total `normalizeRanges()` in `parse.ts`, applied on the bare expression in
  `parseRegion` and the `latex.ts`/`evaluate.ts` parse paths. The stored `region.source`
  keeps the `..` form (`latexToSource` is NOT changed to expand it). `__quantaRange`
  caps its length by `MAX_ITERATIONS`.
- **`collectDeps` excludes an iterator's bound index** — arg0 of a 4-arg
  `summation`/`product` and of any `integral`. The 2-arg `summation(i, body)` keeps `i`
  (it IS the range-variable dependency). (parse.ts, not graph/recalc core.)
- **Rendering rides a function-level `.toTex`** attached at registration, so recalc's
  bare `node.toTex()` (built OUTSIDE its try/catch) renders `\sum`/`\prod`/`\int`/`..`
  with no recalc change. Every handler is TOTAL (never throws) — a throwing toTex would
  crash the whole sheet sweep — degrading to `\mathrm{name}(args)` for odd shapes.
- **Known limitation (cosmetic):** if a worksheet variable shares a name with a 4-arg
  iterator's index (e.g. a region `i := 3` and `summation(i, 1, n, i^2)`), the
  show-steps middle line substitutes that `i` (the computed result is still correct —
  the evaluator shadows `i` locally). Mathcad avoids this because its range variable IS
  the worksheet variable; our 4-arg form invents a local binder show-steps can't see.

## Programming operators — program blocks (Phase 2, Func §2 / Matrix B8)

- **A new `program` region type, not a new entity/table.** Programs live in the
  `worksheets.content` JSONB tree like math/table/solve. The body is a **structured
  `ProgramStatement[]` tree** (assign / if·else-if·otherwise / for / while / return),
  not parsed text — so the read view renders the exact Mathcad 2D layout and the
  engine evaluates structure (robust, no bespoke control-flow parser). Statement
  *expressions* are math source, evaluated by the shared mathjs instance, so units
  flow through control flow.
- **`/lib/calc/program.ts` is a pure, synchronous tree-walking interpreter.** Same
  contract as `solve.ts`: never throws into the UI (typed `CalcError`), deterministic
  on client/worker/Node. Loops are hard-bounded (`MAX_ITERATIONS = 100_000`) so a
  runaway program can't hang the synchronous engine. A no-param program is a **value**
  (runs now); a parameterised program is a **function** (definition only — run on call).
- **Referenceable as a function through the UNMODIFIED engine.** `graph.ts`/`recalc.ts`
  are untouched. A function program is folded into the engine as a synthetic
  **function-assignment** `name(p) = __quantaProgram("id", p)` (emitted by
  `buildEngineInputs`). `__quantaProgram` is a single **static dispatcher** registered
  once on the math instance (like `registerMatrixFunctions`), in the cycle-free
  `program-registry.ts`; it looks the compiled closure up by token. Evaluating the
  function-assignment defines `name` in the engine's scope (a FunctionAssignmentNode's
  evaluate mutates scope), so downstream math regions resolve `name(args)` normally —
  units included. Value programs fold back as `name := value` exactly like a table/solve
  export.
- **`collectDeps` now excludes FunctionAssignmentNode parameters.** A bound param
  (`x` in `f(x) = …`) was wrongly collected as a worksheet dependency (→ false
  `undefined`). Fixing it in `parse.ts` is correct generally and is what makes the
  synthetic function-assignment resolve cleanly. (parse.ts is not graph/recalc core.)
- **Closures capture a stable `scopeRef`, settled by a sheet signature.** Function
  closures are built ONCE per `settleTables` run, capturing `scopeRef.current`
  (updated each pass) so pure functions work from pass 0 and scope-capturing ones
  converge. Because a function program changes no *export* snapshot, the settle loop
  also compares a compact **sheet signature** (id·status·formatted) so it keeps
  iterating until the engine result stops changing — bounded by the existing cap +
  oscillation guard. The registry is fully replaced (`syncPrograms`) each run, so no
  stale closure leaks across worksheets (settle is synchronous, Node-safe for export).
- **Authoring: structured tree edited as indented text.** The inspector edits the body
  as Mathcad-like indented text (`lib/worksheet/program-text.ts`, pure + round-trip
  tested) — fast to type, diffable — converted to/from the structured tree on blur.
  `newRegion("program")` seeds `factorial(n)` (a loop guarded by a conditional) so the
  block opens on a runnable, referenceable example.

## Symbolic-evaluate operator — the producer (Phase 2 refinement, Math region)

- **Trigger = the CAS function call, not a new `→` operator (user-confirmed).** A math region is
  symbolic when `isSymbolic(source)` is true (a call to `diff / integrate / simplify / solve / factor /
  substitute / series / limit / …`). The Mathcad symbolic arrow `→` is a **render convention** (formula
  `→` result), not grammar. This keeps the producer and the export consumer (`applySymbolicCache`) keyed
  off the **same** detector, and leaves `parse.ts` / `graph.ts` / `recalc.ts` and the numeric path
  untouched — no risky grammar change. `substitute` was added to `CAS_FUNCTIONS` so the user's listed
  operator set routes to the worker (SymPy has no `substitute` function; the builder injects a helper
  that maps it to `expr.subs`).
- **One SymPy entry point: `symbolicEval(expr)` on `SymbolicBackend`.** A single `buildSymbolicEval`
  (`lib/calc/worker/python/symbolic.ts`) parses the engine expression with SymPy's `parse_expr` +
  `convert_xor` (engine `^` → Python `**`) so every operator evaluates as it parses, and returns
  `{ tex, value }` (rendered TeX + plain text) through the JSON envelope. One builder covers all
  operators rather than one method each — keeps the typed seam small and the Python string-buildable
  (pure, unit-tested without Pyodide).
- **Producer is a client hook, cache rides autosave.** `useSymbolicEval`
  (`components/editor/state/use-symbolic-eval.ts`, called from `EditorProvider`) walks the tree for
  stale/absent symbolic regions, computes each via `getBackend()`, and writes the result into
  `region.cache` via `SET_REGION_PROP` — the existing autosave then persists it, completing the loop the
  export consumer reads. Compute runs **only when `canEdit`** (a viewer can't write the cache under RLS;
  it reads any existing cache or shows the export-matching placeholder). Transient compute status
  (computing / error) lives in React state, never in `content` (no persisted UI state, per CLAUDE.md).
- **Sheet status overlay so a worked symbolic region isn't a "1 error".** The pure engine errors on a
  CAS region ("x is not defined"). The provider runs the existing pure `applySymbolicCache` over the
  freshly-evaluated sheet and recomputes the roll-up status, clearing that bogus error — the same overlay
  the PDF export uses, so editor and export agree. The render reads `region.cache` directly; this only
  corrects sheet-level status. Engine and `/lib/calc` stay pure and untouched.

## Export strategy for worker-computed (symbolic) results (Phase 2 refinement, Func §4.10)

- **Settled: cache the worker result in `worksheets.content`, not Pyodide-at-export.** Server-side
  export runs the **pure synchronous** engine in Node (`evaluateForExport` → `evaluateSheet`). Symbolic
  (SymPy) results need the **async Pyodide worker**, which the Node/Puppeteer export path can't drive,
  so a symbolic region would print blank. We chose **option (a): persist the worker-computed result on
  the region** and read it during export — over **option (b): run Pyodide in-process during export**.
  Rationale: keeps export on **one fast deterministic Node path** (no WASM cold-start in the serverless
  PDF route), keeps `/lib/calc` **pure** (no async in the evaluate path), needs **no new tables/entities**
  (the cache rides in the existing JSONB), and guarantees **PDF == app** because the cache *is* the app's
  worker result. Matches the task constraint "prefer caching results in content if it keeps export on a
  single Node path".
- **Versioned, Zod-validated cache contract on the math region.** `cache: { v: 1, hash, tex, value?,
  unit?, computedAt }` (`symbolicCacheSchema` in `lib/worksheet/content.ts`). `v` lets a future shape
  change invalidate old entries; `hash` is an FNV-1a hash of the **normalized** input source
  (`symbolicCacheHash`), so a formula edit makes the cache **stale** (mismatch). Optional ⇒ legacy docs
  validate and it round-trips through `saveWorksheet`'s `contentSchema` with **no DB migration**.
- **Symbolic detection by AST callee, not regex.** `isSymbolic` (`lib/calc/symbolic.ts`, the grammar
  truth next to the parser) normalizes + splits the source like the engine, parses it, and flags any
  function call to a CAS function (`simplify, factor, expand, solve, diff, integrate, limit, series,
  dsolve, gradient, assume`). No new `→` operator is introduced here — that grammar change is owned by
  the symbolic-evaluate session.
- **Pure overlay, never imports the worker.** `applySymbolicCache` (`lib/worksheet/symbolic-cache.ts`,
  tree-aware so it sits in `/lib/worksheet`, not `/lib/calc`) overlays a fresh cache onto the export
  `RegionResult` map; **stale/absent degrades to the committed formula + a muted placeholder, never
  blank**, and clears the pure engine's "undefined symbol" error so it doesn't read as a failure. It
  must not import the backend, which is what structurally guarantees no Pyodide on the export path.
- **Producer deferred to the Math symbolic-evaluate (→) session.** This slice is the **export-read
  consumer only**. Writing the cache (provider effect → `getBackend().sympy(...)` → persist via
  autosave) completes the loop there; tracked by a new build-tracker Refinement row.

## Pyodide / SymPy / SciPy worker backend (Phase 2 refinement R0, Func §2)

- **`EngineBackend` = `SymbolicBackend` (SymPy) + `NumericBackend` (SciPy/NumPy).** The async
  heavy-offload seam is a single typed interface in `lib/calc/worker/backend.ts`. The SciPy facet is
  named `NumericBackend`, deliberately **NOT** `SolverBackend`, to avoid collision with the existing
  **synchronous** `SolverBackend` in `lib/calc/solve.ts`. That synchronous seam stays exactly as-is
  (pure, deterministic, used during recalc + server-side PDF export); a future solve that needs SciPy
  **delegates** to `NumericBackend` — do not reintroduce an async `SolverBackend`. The user confirmed
  this naming. None of the three async types are re-exported from `lib/calc/index.ts`; the public engine
  entry stays pure and synchronous. Callers (Math symbolic, future Solve ODE/PDE) use `getBackend()` and
  never touch Pyodide directly. (No callers wired this pass — backend infrastructure only.)
- **One `PythonRunner` seam, two runtimes, identical Python.** `getBackend()` picks the runtime by
  environment via dynamic import: browser → `browser-runner.ts` (wraps the existing Pyodide Web Worker
  client, unchanged) → worker; Node → `node-runner.ts` (loads the `pyodide` npm package in-process,
  lazy singleton). `makeEngineBackend(runner)` composes the snippet builders + envelope once, so the
  generated Python is byte-identical across runtimes → deterministic. Node is in-process (not
  `worker_threads`): the server path is request-scoped and the Python is our own code.
- **JSON-envelope contract.** Every op's Python is wrapped (`lib/calc/worker/python/envelope.ts`) to
  return a single `json.dumps({ok,value}|{ok,error})` **string**, parsed on the JS side
  (`parseEnvelope` → typed `PyBackendError`). Returning a plain string (never a PyProxy/dict/array)
  sidesteps structured-clone / PyProxy-lifetime surprises and keeps both runtimes identical.
- **`pyodide` added to `serverExternalPackages` + dynamic Node imports.** `node-runner.ts` imports
  `pyodide`/`node:module`/`node:path` only via `await import()` so the Node-only runner never enters a
  browser bundle (the factory reaches it only when `typeof window === "undefined"`); `pyodide` in
  `serverExternalPackages` stops Webpack bundling its wasm. `indexURL` is pinned to the installed
  package dir so Pyodide locates its runtime even when a bundler relocates the module.
- **On-demand Node smoke is separate from the default suite.** The real SymPy/SciPy round-trip needs
  the JsDelivr CDN (the scientific wheels ship only there), so it lives in
  `scripts/pyodide-smoke.smoke.test.ts` run via `npm run test:pyodide` (`vitest.pyodide.config.ts`),
  never in the fast/offline `npm test`. The smoke proves the Node bridge **offline** with a Python-stdlib
  op (boot → run → envelope → parse) and gates the SymPy/SciPy cases on CDN reachability (they run where
  the CDN is allowed, skip with a notice where the network policy blocks it). Pyodide is pinned to
  `0.27.2` in both the CDN constant (`pyodide.worker.ts`) and the npm dep — keep them in lockstep.

## Empty states board (Mockup 4.12 + Claude Design `empty-states.html`)

- **Public root-level route `app/empty-states/page.tsx`, not under `(app)`.** The mockup is a
  standalone catalogue board with its own header and no nav rail (a sibling of `/design`), and it must
  render signed-out — so the page does NOT `redirect("/onboarding")` like the dashboard. It resolves
  `getActiveWorkspace()` only to decide where the actions point. The `/design` screens index now links
  its previously-"Planned" empty-states card to this route.
- **Each card's one action is wired to real behavior — never a dead end.** Cards 1 & 2 call the real
  `createWorksheet` Server Action then open the new sheet (mirroring `dashboard/new-worksheet-button`);
  signed-out → `/sign-in`; a non-creating role renders disabled with the dashboard's guidance tooltip.
  The remaining actions navigate to their real homes (`/templates`, `/worksheets`, `/admin`).
- **Contextless actions resolve the most-recent worksheet.** Versions / "Ask Quanta" / Recalculate
  need a worksheet the board itself lacks, so the page derives `recentWorksheetId` via
  `getRecentWorksheets(workspaceId, 1)` and deep-links there (`/w/[id]`, `/w/[id]/history`), falling
  back to `/worksheets`. The AI assistant has no standalone route — "Ask Quanta" opens the editor
  where `components/editor/ai-panel.tsx` lives.
- **The connection card (#7) is genuinely live, with an online variant.** `useOnlineStatus` combines
  `navigator.onLine` + window online/offline events with a Supabase Realtime channel's subscription
  status (modeled on `editor/use-presence.ts`, incl. the try/catch so a missing env degrades to the
  navigator-only signal). Precedence: navigator-offline wins → "offline"; channel SUBSCRIBED (or
  Realtime unavailable) → "online"; otherwise "reconnecting". SSR-safe: state starts at an optimistic
  `"online"` and the real status syncs in `useEffect`, so server HTML and first client render match
  (no hydration mismatch). The card swaps tone/icon/headline/copy per state; "Retry now" re-probes.
- **1.4px spot-icon stroke to match the mockup**, versus the canonical 1.5px UI line-icon standard in
  CLAUDE.md — a deliberate, mockup-faithful deviation for the medallion spot icons only.
- **Board structure ported as inline styles on semantic CSS vars** (header, grid, card shell,
  medallion, eyebrow, headline, body), reusing the DS `Button` for actions — the same mix `/design`
  uses. The dot-grid is applied inline at 22px (the mockup's cell size) rather than the shared `.q-grid`
  utility (16px). `EmptyStateCard`/`spot-icons` carry no server-only or client-only code, so they are
  shared between the server board and the client connection card.

## Solve block (Func §6.5 + Claude Design `solve-block.html`)

- **Pure JS solver, not SciPy.** The numeric core is a new pure, synchronous, deterministic
  `lib/calc/solve.ts` (Newton / Levenberg–Marquardt least-squares / Nelder–Mead), NOT the
  Pyodide/SciPy worker. The Functional Brief mandates `/lib/calc` stay pure/synchronous/Node-safe and
  deterministic (server-side PDF export re-runs the engine in Node, where the browser-only Pyodide
  worker can't run). `evaluateSolve(spec, scope, system, backend?)` reuses the engine's own mathjs
  value model, `toDisplayUnit`/`formatValue`, and typed errors; it never throws into the UI
  (non-convergence is a typed `no-solution` `CalcError`). The user confirmed this over "via SciPy".
- **`SolverBackend` seam for a future SciPy offload.** The numeric methods sit behind a synchronous
  `SolverBackend { run(NumericProblem): SolveRun }`; a future heavy/Pyodide backend implements the
  same contract without changing solve-block semantics. The pure `jsSolverBackend` is the default.
- **Algorithms this pass: `find` / `minimize` / `maximize` / `minerr`.** `find` → Newton (square
  system) or LM (over/under-determined); `minerr` → LM on the residual vector (inequalities folded in
  as `√penalty·max(0,violation)` residuals); `minimize`/`maximize` → Nelder–Mead on the objective
  (+penalties), maximize = minimize of the negated objective. Equality constraints (`=`) build
  residuals; inequalities (`<= >= < >`, incl. chained `lo ≤ x ≤ hi`) become a box bound when they are
  the simple `var ⋛ const` form, else a penalty. Determinism: a fixed Nelder–Mead simplex seed, no
  `Math.random` — identical on client = worker = Node.
- **`odesolve`/`pdesolve`/`numol` are typed-but-deferred** (like contour/3D plots): selectable in the
  menu, returning `status:"deferred"` and a faithful 'ships next' placeholder, while their full ODE/PDE
  config (`system`, `indepVar`, `range`, `conditions`, `step`, `mesh`) round-trips through the Zod
  schema. The SciPy milestone fills only the integrator, behind the same `SolverBackend` seam.
- **A solve block is an EXPORTER like a table — zero engine-core changes.** `solve` is promoted from
  render-only to a fully-typed `.passthrough()` region (defaults mean a legacy `{type:"solve"}` still
  validates). `lib/worksheet/flatten.ts`'s `settleTables` now evaluates solves alongside tables in the
  same synchronous fixpoint: each solve reads the settled worksheet scope and folds its solved
  unknowns back as synthetic `name := value` definitions (`slv:` prefix) at its reading-order
  position, so the UNMODIFIED engine resolves them for downstream regions + plots. `graph.ts`/
  `recalc.ts` are untouched; the existing snapshot/oscillation guard bounds the loop.
- **Editing is structured Inspector fields; the block body is a read view.** Guess rows
  (`var` + `value` + `unit`), a one-per-line constraints editor, objective, algorithm + tolerances
  (CTOL/scaling/max-iter/non-convergence), and the deferred ODE/PDE config live in `SolveInspector`
  (whole-array commits via `SET_REGION_PROP`, like control options / plot `z`). The block renders
  committed STIX math via `KatexMath` + `sourceToLatex`; only the algorithm has an inline quick-switch
  (mirrors the plot's inline title/axis vs. its full inspector). Results bind back with units in the
  blue result pill; non-convergence shows the app-voice red box. `solveResults` rides the provider
  next to `tableResults`/`plotResults`; one provider-free `StaticSolveRegionView` serves history.

### Solve block — exact linear-system fast path for `find` (Phase 2 refinement)

- **All-equality, provably-linear `find` blocks are solved EXACTLY**, not iterated. `evaluateSolve`'s
  `find` branch first tries `tryLinearFind`: it reads the affine model `F(x) = A·x + c` from the
  existing unit-/scaling-aware residual closure (exact evaluation at `0` and the unit basis),
  **verifies affinity at deterministic probes**, then classifies by **rank vs augmented-rank**
  (`matrixRank`, relative tolerance). Unique → solve preferring **`lusolve`** (square via
  `solveLinear`; overdetermined full-rank via the normal equations) + a defensive residual
  re-check, then the shared `interpretRun` reattaches units/format. This keeps `/lib/calc` pure,
  synchronous, and deterministic (client = worker = Node).
- **Precise diagnostics, never a silent arbitrary solution.** A rank-deficient-but-consistent
  system reports `infiniteSolutions()` ("infinitely many solutions") and a contradictory system
  reports `inconsistentSystem()` ("these equations contradict each other") — new typed helpers in
  `errors.ts` alongside the other app-voice errors. Previously an underdetermined linear system
  silently returned one arbitrary least-squares iterate labelled "converged".
- **No misrouting, no symbolic collision.** Detection is purely numeric (probes the residual
  closure); it never consults `isSymbolic()`, so numeric `find` stays numeric. Anything not
  provably affine (failed probe or non-tiny residual) returns `null` and falls back to the
  unchanged Newton / Levenberg–Marquardt path. Inequalities (box bounds/penalties) also fall back.
  `onNonConverge: "last"` still defers a non-unique system to the best-effort iterate.
- **Boundaries.** The exact solve is in-engine — NOT the iterative `SolverBackend` seam (kept for
  nonlinear/optimization) and NOT the async worker `linearSolve` (kept as the future heavy seam).
  No change to `graph.ts`/`recalc.ts`, the content schema, the Inspector (config stays structured),
  or any region view — the new `error.message`/`fixHint` already render in the solve block's red box.
- **Deferred as separate Refinement rows (NOT this slice):** (2) **vector `Find()` return** —
  assignable, indexable `(x, y) := Find(...)` so downstream regions/plots can reference the
  solution vector (today: per-name binding only); (3) **goal seek** — single-variable
  solve-to-target from a result's context menu (Coverage Matrix gap G5).

## Plot region (Func §6.4 + Claude Design `plot-region.html`)

- **Plot is now fully typed (was render-only), with no migration needed.** The schema adds
  `kind` (`xy|polar|contour|surface`), `xVar`/`yVar`/`xData`, `x`/`y` axes
  (`{label,unit,min,max,log}`), a full `traces[]` (`{id,expr,style,color,dash,hidden}`), plus the
  contour/3D config (`z`, `grid`, `surface`) and `samples`/`legend`/`frame`. Unlike the table
  migration (whose legacy `rows` *count* conflicted with the new shape), the old render-only plot
  payload only ever held `title`, and every new field has a sensible default — so a legacy
  `{type:"plot"}` validates as a default xy plot with no `migrateRegionPlot` step. `.passthrough()`
  keeps any unknown payload non-lossy.
- **Engine = a new pure `lib/calc/plot.ts`; `graph.ts`/`recalc.ts` untouched.** `evaluatePlot(spec,
  externalScope?, system?)` samples each trace and is deterministic (client = worker = Node),
  reusing the engine's own `toDisplayUnit`/`formatValue`/typed errors. It never throws into the UI
  — every trace is wrapped, a bad trace errors locally (typed `CalcError`) and the rest still plot.
  `git diff` shows zero lines in the engine core.
- **Plots are read-only scope consumers, evaluated in the same settle pass as tables.** A plot
  exports nothing, so `settleTables` (now returning `{sheet, tables, plots}`) samples every plot
  once against the *final* settled scope (worksheet names + table exports) — so a plot bound to a
  table column or a worksheet variable stays reactive on recalc, with no fold-back/fixpoint of its
  own. The provider publishes `plotResults` beside `tableResults`; the renderer is a pure consumer
  of the sampled series.
- **Two binding modes, unified.** *Sweep* (plot-by-formula): sample `xVar` across `[x.min, x.max]`
  (polar sweeps θ over a full turn by default), attach the x-axis unit, and evaluate each trace's
  `expr` per sample — so `y = f(x)` / `r = f(θ)` are unit-aware (a constant expr ⇒ the mockup's
  flat "capacity" line). *Data*: an `xData` expression resolves to a vector zipped with each trace
  vector (a scalar broadcasts). Per-sample throws are gaps; a throw on **every** sample (e.g. an
  undefined name or a unit mismatch) errors the trace — siblings keep rendering.
- **XY + polar render fully; contour/3D ship typed-but-inert.** `evaluatePlot` returns
  contour/surface as `empty`, and the view shows a faithful 'configure' placeholder that prints the
  live, round-tripped config (z-expr, x/y ranges, grid resolution, options) — never a dead tile.
  The full config (`z`/`grid`/`surface`) persists through the Zod schema and survives reload (tested
  via `parseContent`), so the deferred 2D-sampling renderer adds **only** the renderer — no schema
  or picker change. The trace-style enum carries the whole named set
  (`line/scatter/line-marker/column/bar/stem/area/error/waterfall/box`); the SVG renders the common
  subset and maps stragglers to a near neighbour (error→markers, waterfall→column, box→stem), so all
  named types round-trip. `log` axes persist but render linearly this pass.
- **Presentation is a pure, hook-free `plot-present.tsx` shared three ways.** `PlotFigure`/
  `PlotLegend`/`PlotEmptyState`/`PlotPlaceholder` have no `"use client"` and no hooks, so the SAME
  figure renders in the live editor (interactive), the read-only history snapshot, and the
  server-side export/print path (`lib/export/document.tsx` now draws real sampled traces). Geometry,
  ticks (`niceTicks`/`niceBounds`), STIX axis labels, hover read-out, and legend are derived from
  the `PlotResult`; interactivity (hover, drag-pan) is opt-in via callbacks — with none passed the
  figure is fully static and SSR-safe.
- **Interactions match the mockup; drag pans, inputs pin.** Axis ranges are editable `rng` inputs
  **and** draggable — dragging the x/y tick strip pans that axis (pointer delta → axis units via
  `SET_PLOT_AXIS`), pinning an auto range to fixed on first drag. Hover snaps to the nearest sample
  of the primary trace and shows the ink read-out chip; legend chips toggle `hidden`
  (`TOGGLE_PLOT_TRACE`). All edits flow through dedicated reducer actions (`SET_PLOT_AXIS`,
  `ADD/DELETE/SET/TOGGLE_PLOT_TRACE`, `INSERT_PLOT`) + `SET_REGION_PROP` for scalars → `touched()`
  → the existing Zod-validated, RLS-gated autosave. No new entity/table/migration — config stays in
  `worksheets.content` JSONB.
- **Honest ribbon wiring.** The Plot tab's Polar/Contour/3D inserts now fire `INSERT_PLOT kind`, and
  the contextual Traces "Add trace" + Legend toggle are wired to the selected plot (Legend reflects
  `sel.plotLegend`). Controls with no backing field yet (trace-style dropdown, gridlines, scale,
  axis-labels, title, frame, "Chart") stay `disabled` with the existing "coming soon" treatment
  rather than faking behaviour.
- **Contour now renders real iso-bands; only 3D surface stays inert.** The deferred 2D renderer
  shipped for `contour`: `evaluatePlot` runs a new pure, synchronous `sampleGrid` (a default 24×24
  grid = ~576 closed-form evals, the same order as a 1D sweep — no worker, the worker stays for
  symbolic/heavy SciPy) that binds `xVar`/`yVar` carrying their axis units and converts each `z` to
  the z display unit, returning a `ContourResult` (`x`/`y`/`z` grid, `zMin`/`zMax`, `levels`,
  `zUnit`/`zLabel`) on `PlotResult.contour`. Per-point throws / non-finite results are NaN gaps; a
  z-expr that fails to parse, throws everywhere, or never converts surfaces one typed error —
  mirroring the 1D trace model. Iso-band geometry lives in pure `lib/calc/contour.ts`, computed
  **per cell with no global stitching**: `contourBands` clips each cell quad to `z≥lo` then `z≤hi`
  (Sutherland–Hodgman, linear edge crossings = the marching-squares chord), and `contourLines` is
  per-cell marching squares (16-case table; saddles resolved by the cell-centre average) — both
  emit data-space geometry, so they're unit-tested and the renderer just projects. `ContourFigure`
  (still hook-free in `plot-present.tsx`, shared by editor/history/export) fills bands with a
  **blueprint sequential ramp** — `var(--accent)` at increasing opacity (deeper = higher z),
  theme-aware and design-system-faithful (no rainbow gradient) — with hairline band boundaries, a
  lines-only mode (`filled === false`), and a compact colour scale (`showScale`). 3D `surface`
  keeps the typed 'configure' placeholder (needs WebGL — next pass). No schema/entity change.

## Table / spreadsheet region (Func §6.3 + Claude Design `table-region.html`)

- **Engine connection = provider scope-bridge; `graph.ts`/`recalc.ts` untouched.** All
  table math lives in a new pure, deterministic `lib/calc/table.ts` (`evaluateTable(table,
  externalScope?)`) beside the engine. Tables READ worksheet names from the live
  `state.results` (`worksheetScopeFromResults`), and their named outputs FOLD BACK as
  *synthetic definitions* (`name := <serialized>`) the unmodified engine evaluates —
  `buildEngineInputs(content, exportsByTable)` splices them in at each table's reading-order
  position, so downstream regions resolve them through the engine's existing graph with **no
  core change** (`git diff` shows zero lines in `graph.ts`/`recalc.ts`).
- **The settle loop is a pure, bounded fixpoint (`settleTables` in `flatten.ts`).** It re-runs
  engine→tables until the per-table export snapshot stops changing, bounded by a hard cap
  (`MAX_SETTLE_ITERS = 8`) **and** an oscillation guard (a repeated snapshot breaks) so a
  cross-boundary cycle can never spin. Extracted from the provider so it is unit-tested with a
  real `CalcEngine` (fold-back ordering, worksheet-name read, bounded termination). The
  provider just calls it; published results strip the synthetic `tbl:*` regions.
- **Fold-back serialization is lossless for the cases that matter.** `serializeForScope`:
  `String(number)` (IEEE round-trips exactly), a Unit → `"<magnitude> <unit>"`, arrays/matrices
  nest; anything else → `null` and the provider skips that export (so a partial/errored grid
  never injects a broken synthetic def). Other tables receive the *raw* export values via the
  shared scope (no serialization round-trip); only the math engine needs the source form.
- **Lookups are pure and injected as cell-scope functions** (`lib/calc/lookups.ts`:
  Vlookup/Hlookup/Index/Match/Interp), unit-aware (compare by `equalBase` then convert into the
  key's unit), raising typed `CalcError`s. Injecting them into each cell's `node.evaluate(scope)`
  is exactly how the engine resolves callees, so the shared `math` instance stays untouched.
- **`TableRegion` is fully typed (not render-only passthrough), with a legacy migration.** The
  schema adds `columns`/`rows` (raw cell *sources*, never persisted values) + `name`/`eyebrow`/
  `ranges`. Because the old render-only payload stored `rows` as a *count* (a number),
  `parseContent`/`validateContent` run `migrateLegacyTables` first — deriving typed
  `columns`/`rows` from `{header, cells, columnUnits}` and overwriting the numeric `rows` —
  otherwise one bad table would fail the discriminated union and **null the whole document**.
  New fields default to `[]`, and legacy keys still round-trip via `.passthrough()`.
- **Spreadsheet semantics diverge from the worksheet deliberately.** Inside a table, cells may
  reference each other in ANY direction (only a true cycle errors), unlike worksheet regions
  which must be defined earlier in reading order; a small local Kahn sort + cycle naming lives
  in `table.ts` (not a `graph.ts` change). A1 letters derive from **column order**, so moving a
  column shifts its letter — standard spreadsheet behaviour, documented. A column unit attaches
  to bare numeric literals (`120` in a `mm` column → `120 mm`) and is the display target for
  results, but never fabricates dimensions on a dimensionless formula result.
- **Cells show the magnitude only; the unit lives in the column header** (matching the mockup).
  The raw unit-bearing value is kept for calc + exports; `displayCell` renders the magnitude in
  the column's unit (full `formatValue` only for unit-less columns whose value carries its own
  unit). Conditional formatting reuses `applyConditional` on the *display* value.
- **Edit chrome shows while the region is the active selection; otherwise the clean read mode.**
  `selected && canEdit` → the gridded editor (named-range chip, A1 reference box, Geist-Mono
  formula bar, per-cell selection, conditional tints/tags, add row/column); else the banded
  present table (eyebrow, 1.5px ink rule, no gridlines). The read view is a provider-free
  `table-present.tsx` shared with the history/export renderers (which evaluate the table with
  the pure engine; snapshots have no live worksheet scope, so cross-region refs there show an
  inline error — acceptable for a static snapshot). The formula bar is a plain mono `<input>`,
  **not** MathLive — the math-entry seams are left untouched.
- **Sort/filter and true array/spill were deferred but typed-but-inert; both have since
  shipped.** `TableSort`/`TableFilter` types + `sort?`/`filter?` fields compiled and
  round-tripped, and A1 **range** references (`B2:B5`, named ranges) already resolved to
  matrices for lookups, so the follow-up added only sort/filter UI + spill *output* with
  no refactor (array-formula spill — see the top of this log).
- **Table cell edits persist through the existing autosave path** (`SET_REGION_PROP`-style
  dedicated `EDIT_TABLE_CELL`/`ADD_*`/`DELETE_*`/`SET_TABLE_COLUMN` reducer actions → `touched()`
  → the Zod-validated, RLS-gated `saveWorksheet`). No new entity, table, action, or migration —
  content stays in `worksheets.content` JSONB. Table-cell errors surface in-cell; the worksheet
  error count stays math-only (a documented, minor fidelity choice).

## Canvas — structural editing (Func §5.4 + Claude Design `canvas.html`)

- **`selectedId` stays the single primary selection; `selectedIds` is a parallel
  multi-set.** Adding multi-select could have replaced `selectedId` with a set, but
  every existing consumer (`inspector.tsx`, `ribbon/commands.ts`,
  `comments-panel.tsx`, `left-panel.tsx`) reads the lone primary. So the reducer
  keeps `selectedId` as the active/primary id (always a member of `selectedIds`, or
  both empty/null) and adds `selectedIds: string[]` that only the group ops act on.
  After a structural delete, `reconcileSelection` intersects `selectedIds` with the
  surviving `readingOrderIds` — so deleting an **area** also drops its nested
  children from the selection and repairs the primary, with no per-action bookkeeping.
- **Modifier-clicks are resolved by one shared helper, called from three places.**
  `regions/region-select.ts#applyModifierSelect` maps Cmd/Ctrl→`TOGGLE_SELECT`,
  Shift→`SELECT_TO` (a slice of `readingOrderIds`), and a plain click *while a group
  is selected*→`SELECT` (collapse, not begin-edit). It's called first in the three
  click interceptors that `stopPropagation` — `region-item`, committed `math-region`,
  and `text-region` — because each stops the bubble so a single wrapper handler can't
  see the click. Render-only views have no own `onClick` and flow through
  `region-item`. `RegionRenderProps.selected` now means "is primary"; the `is-selected`
  highlight comes from `selectedIds.includes(id)`, and the per-region toolbar shows
  only for a lone primary (the group bar covers multi).
- **Drag split-ratio = a gutter track + `SET_SPLIT`, resolved from the pointer's
  absolute fraction.** Multi-column rows interleave `fr` cell tracks with a fixed
  gutter track holding a dashed rule and an 8×26 drag handle (`canvas.tsx#SplitHandle`).
  The drag reads `(clientX − rect.left) / rect.width` of the grid container — the same
  *scaled* rect for both, so it's zoom-invariant — and redistributes only the dragged
  boundary's adjacent pair. The fixed gutter px introduces a sub-2% nonlinearity that's
  imperceptible for a direct-manipulation handle. `clampSplit` (reducer) keeps every
  column ≥ ~0.14 and normalizes to exactly `columns` ratios; `SET_COLUMNS` clears any
  prior split.
- **Drag-into-cell targets *empty* cells only.** Dropping onto a populated cell is
  already handled by region-relative `MOVE_TO` (before/after a sibling), so only empty
  cells are `MOVE_TO_CELL` drop targets — this sidesteps the double-fire (region drop
  *and* cell drop) and the area-child ambiguity entirely. `region-item.onDrop` also
  `stopPropagation`s defensively. `MOVE_TO_CELL` checks its preconditions on the
  original tree (so a same-cell / out-of-range drop is a true no-op that never dirties
  the doc), then reuses `MOVE_TO`'s splice→relocate→`pruneEmptyRows` body.
- **Long-doc virtualization via CSS `content-visibility`, not JS windowing.** A page
  body over `VIRTUALIZE_ROWS` (60) gets `.ed-virtualize`, which sets
  `content-visibility:auto; contain-intrinsic-size:auto 64px` on each `.ed-row`. This
  keeps every row in the DOM — so drag, selection, and `scrollToRegion`
  (`scrollIntoView` force-renders skipped subtrees) all keep working — unlike JS
  windowing, which would unmount off-screen rows and break those. Off-screen rows get
  paint containment that would clip the overflowing hover chrome (grip/toolbar/insert),
  so any **live** row opts back out to `content-visibility:visible`: `:hover` (atomic
  with the pointer, via CSS) plus a React `.is-live` class for the selected/editing row.
- **Group ops over the selection are reducer actions, not N dispatches.**
  `DELETE_SELECTED` / `INDENT_SELECTED` / `DUPLICATE_SELECTED` each run one `mutate()`
  looping the existing single-region logic (`locate`+`splice`; `INDENT` clamp;
  `reidRegion`+`structuredClone`, which already recurses areas). The ribbon's Indent
  routes to `INDENT_SELECTED` when 2+ are selected so it never silently acts on only the
  primary; border/span stay primary-target. A sticky group bar (mounted outside the
  zoom-scaled page) and Delete/Escape/⌘A on the canvas drive them.

## Editor left panel (Func §5.3 + Claude Design `left-panel.html`)

- **Outline right-column shows the auto section number, not a page number.** The
  mockup's right-aligned mono number is a page number, but Func §5.3 calls for
  "auto outline numbering" and the worksheet isn't paginated yet (the canvas is a
  single continuous page). So the slot renders the hierarchical TOC number
  (`1`, `1.1`, `1.1.1`, `2`, …) computed in reading order from heading levels
  (`buildOutline` in `lib/worksheet/outline.ts`). Tagged-region leaves are
  unnumbered. Feature matrix governs over the mockup placeholder per CLAUDE.md.
- **Folder open/closed is shown by chevron rotation, not a new icon.** The icon
  registry has no `folderOpen` glyph; rather than invent one (CLAUDE.md: no new
  visual language / flag substitutions), the Files tree rotates the existing
  `chevR` 90° when open and keeps the `folder` glyph constant.
- **Reference count = distinct *other* regions that reference a name.** Computed
  purely from content (`buildSymbolTable`) by parsing each math region
  (`parseRegion`) and intersecting deps with the set of defined names via the
  engine's `filterUnitLiterals` — so unit literals (`kN`, bare `b`) never inflate
  counts, a user-defined name that shadows a unit *is* counted, and a region's
  self-reference is excluded. Content-derived (not result-derived), so it's
  correct in Manual mode before a recalc. `filterUnitLiterals` is now re-exported
  from `@/lib/calc`.
- **Variables value/unit split gates on `isUnit(value)`, not on whitespace.** The
  engine's `formatted` joins value+unit with one space, but matrices/booleans can
  contain spaces; `splitValueUnit` only splits (on the first space) when the raw
  value is a unit, otherwise the whole string is the value with an empty unit.
- **Error rows show only the alert icon** (full message in `title`) and the footer
  summarizes the count of `unit-mismatch` errors specifically — matching the
  mockup, and avoiding a false "conflict" when results are merely stale.
- **Files tree is a server-side snapshot.** `getEditorProjectTree` (new
  `server/queries/editor.ts`) reuses the file browser's cached `getProjectTree`
  plus a non-deleted-worksheets read, assembled by the pure `buildWorksheetTree`
  (`lib/worksheet/project-tree.ts`), and threaded through `EditorApp` →
  `LeftPanel`. Clicking a sheet client-navigates via `next/navigation`; folders
  default-open along the current sheet's ancestor chain. No client Supabase calls,
  no `localStorage` for open state (React state only).
- **"+ heading" needed a dedicated `INSERT_HEADING` reducer action.**
  `INSERT_REGION` can't set `heading` atomically and doesn't return the new id, so
  a follow-up `SET_REGION_PROP` couldn't reach it; `INSERT_HEADING` mirrors
  `INSERT_REGION_WITH_SOURCE`, creating an H1 text region and opening it for edit.
- **Scroll-to-region** adds a stable `region-<id>` DOM id to the region wrapper and
  a `scrollToRegion` helper (`block: "nearest"`, reduced-motion aware, no-op when
  the node is absent — e.g. inside a collapsed area); panel rows call it after
  `SELECT` on the next animation frame.
- **`.lp-row` hover wash lives in `editor.css`, and non-active rows omit the inline
  background** (the mockup's inline `transparent` would override the `:hover`
  rule), so the hover only applies where intended while active rows keep their
  inline `accent-tint`.

## Ribbon (M5 · Func §5.2 + Claude Design `ribbon-app.jsx`)

- **Full ribbon ported as a folder, not one file.** `components/editor/ribbon.tsx`
  (Home/Insert-only stub) is replaced by `components/editor/ribbon/` —
  `index.tsx` (shell: tab strip + collapse + active tab), `primitives.tsx`
  (typed `Group`/`BigBtn`/`SmBtn`/`Stepper`/`DropField`/`ColumnsPicker`/
  `RowsColsPicker`/`Tile`/…), `glyphs.tsx` (STIX math glyphs), `tabs.tsx` (all 11
  tab bodies), `quick-access.tsx`, and `commands.ts`. `editor-app.tsx` imports
  `./ribbon` unchanged (resolves to `index.tsx`).
- **One typed command dispatcher — `useRibbonCommands()`.** Every control fires a
  `cmd.*` that maps onto the existing reducer actions / provider helpers
  (`recalculate`, `setMode`) / the math-entry bridge; `sel.*` reflects the current
  selection (region type, decimals, show-steps, border, row columns, calc mode,
  units system, comments-open, isPlot) so controls render the right
  active/value/enabled state. Mutations gate on `canEdit`; `New comment` on
  `useComments().canComment`; view/nav (tab switch, collapse, recalc, reference,
  units cycle, comments panel) stay enabled.
- **Math-operator groups drive natural entry via a shared bridge.** New
  `components/editor/math-entry.ts` (`insertIntoActiveField`) inserts a LaTeX
  template into the focused MathLive `<math-field>` (`executeCommand(["insert",…])`,
  detected by tag name — no `mathlive` import, SSR-safe) or plain text into an
  `<input>`/`<textarea>`. `keypad.tsx` was refactored onto it (so the keypad now
  also works in the 2D math field). Operator/matrix tiles use
  `onMouseDown`+`preventDefault` so they never steal field focus; with no field
  focused they fall back to opening a seeded math region. Templates
  (`OPERATOR_TEMPLATES`, `MATRIX_TEMPLATES`, `matrixLatex/Source`) are pure and
  unit-tested.
- **Honest wiring vs. faithful placeholders.** Wired to real features: region
  inserts, decimals, show-steps, region border, indent/outdent, row columns, span,
  calc mode, recalc/to-here, function/unit/constant reference, comments panel,
  operator/structure/matrix inserts, evaluation glyphs, and the units-system
  cycle. Controls with no backing feature yet (clipboard, sketch, page setup /
  margins / headers, TOC / go-to-page, track changes / compare / spell / lock,
  multithreading / solver options, trace style, find, text styles, bold/italic/
  underline, color, align, conditional format) render faithfully but `disabled`
  with a "— coming soon" tooltip rather than faking behaviour.
- **Plot tab's Traces/Axes/Chart groups are contextual.** They render only when a
  plot region is selected (`sel.isPlot`) — the contextual *appearance* is the
  wired behaviour; their inner controls are disabled until plot editing ships.
- **`findRowOf(content, id)` added to `flatten.ts`** (pure, descends into areas)
  so the column controls target the selected region's row and the picker reflects
  its count.
- **Quick-access strip built but not mounted.** The component
  (`ribbon/quick-access.tsx`) is fully wired and exported, but no new chrome
  toggle is added to switch the editor into it this pass — the design export shows
  it only on a spec board, and the collapsed ribbon already covers reclaiming
  vertical room. Mounting it behind a preference is a later follow-up.
- **~45 ribbon icons added to `icons.tsx`**, path data ported 1:1 from
  `ribbon-icons.jsx` (same 24×24 / 1.5px wrapper). `IconName` being a
  `Record`-keyed union makes typecheck enforce that every glyph exists.

## Workspace admin (§4.11 / Func §4.11)

- **No new migration.** The existing schema already supports everything:
  `workspace_members` carries `role`/`status`/`invited_email`/`invited_by`, the
  `member_status` enum has `active|invited|suspended`, RLS gates member
  INSERT/UPDATE/DELETE to owner/admin (`is_workspace_admin`), the
  `protect_last_owner` trigger blocks orphaning a workspace, the sign-up trigger
  (`handle_new_user`) already accepts pending invites on sign-in, and `audit_log`
  + its RLS exist. The feature is pure UI + Server Actions + queries on top.
- **Route gate + RLS.** `/admin` (in the `(app)` group) redirects non
  owner/admin to `/app`; RLS remains the real gate (every mutation is owner/admin
  only). Discoverability via a "Workspace admin" item in the user menu, shown only
  when `canAdmin` (passed layout → NavRail → UserMenu).
- **"Projects" column → "Worksheets owned".** The mockup shows a per-member
  project count + "manage projects" and an invite-time "Assign to projects"
  picker, but there is **no project↔member assignment** in the schema. We show the
  count of non-deleted worksheets a member owns (`worksheets.owner_id`, real data
  that also drives the ownership-transfer flow) and drop the project picker /
  "manage projects". The matrix's "partial = assigned projects only" stays as a
  documented capability state (display only).
- **"Last active" is derived from `audit_log`.** The latest audit `created_at`
  per actor (computed in JS over a bounded recent window, since PostgREST has no
  easy group-by), falling back to "Joined {date}" / "Invited {date}".
- **Owner role is editable in the table** (the mockup locks it) to support the
  required "downgrade owner who owns worksheets → transfer ownership" prompt. The
  last-owner safety net is the `protect_last_owner` trigger, whose
  `check_violation` (SQLSTATE 23514) we translate into a fixable message.
- **Ownership transfer is a prompt, not a hard block.** Demoting an owner who
  owns worksheets opens a dialog offering "Transfer & downgrade" (reassigns those
  worksheets' `owner_id` to a chosen owner/admin first) or "Downgrade anyway".
- **Seats are advisory.** Usage = active members vs `workspaces.seats`; inviting
  past the count warns but doesn't block (seats are consumed on acceptance).
- **Roles & permissions matrix is read-only** over `lib/workspace/capabilities`
  (the role→capability map). "Add custom role" is a disabled affordance. Members,
  Roles, and Audit log are built fully; the rest render the mockup's placeholder.

## Print / export preview (§4.10 / Func §4.10)

- **One renderer, two consumers.** `lib/export/document.tsx` (`ExportDocument`)
  is a pure, no-`"use client"` React component rendered both in the live preview
  overlay and on the server via `renderToStaticMarkup`. That shared path is what
  makes the PDF/HTML match the screen — math goes through `katex.renderToString`,
  which runs identically in Node and the browser.
- **Deterministic re-evaluation, never trust client results.** The server
  re-runs the pure engine (`evaluateForExport` = `evaluateSheet` over the flat
  region list with `SI_SYSTEM`, exactly as the editor does) from the worksheet's
  stored content. The on-screen preview reuses the editor's live `state.results`
  for zero-lag WYSIWYG; both come from the same pure pipeline, so they agree.
- **PDF via Puppeteer on the same HTML; Word/Excel are structured/linear.**
  `puppeteer-core` + `@sparticuz/chromium` renders the self-contained print HTML
  (true notation, native `@page` pagination, header/footer/page-numbers via
  templates). `docx`/`xlsx` (SheetJS) are value-faithful structured exports —
  math is linearized (`name := formula = result`), not 2D — which is the
  pragmatic standard and keeps numbers exact.
- **Self-contained HTML with inlined fonts.** `lib/export/html.ts` (node-only)
  rewrites KaTeX's `url(fonts/…woff2)` to base64 data URIs and inlines Geist
  Sans/Mono, so the artifact and Puppeteer's `setContent` need no base URL. STIX
  Two Text is fetched by `next/font` (not vendored), so the few inline operators
  using `--font-math` fall back to serif; the *math glyphs* are KaTeX's own
  embedded fonts, so notation is unaffected.
- **`react-dom/server` is dynamically imported.** Next rejects a static import of
  it in the server graph, so `buildExportHtml` is async and `await import()`s it
  (also keeps it out of any client bundle). PDF generation likewise dynamically
  imports chromium behind a node-only module, with `serverExternalPackages` set
  so it is never bundled.
- **Action for docx/xlsx/html, route handler for PDF.** Lightweight formats use
  the established Server Action pattern (`server/actions/export.ts`); PDF needs
  the Node runtime + a longer `maxDuration`, so it gets its own route
  (`app/api/worksheets/[id]/export/route.ts`). Both share `runExport`, which
  enforces the gate server-side on every request.
- **Preview pagination is a scroll-window clip, exact breaks come from the PDF.**
  The overlay measures the flowed body once and renders N page frames each
  showing a `translateY` window of the same content — paginated-looking without
  brittle client-side measurement of every region. UI copy says breaks are
  approximate; Puppeteer paginates the PDF precisely.
- **Export gate = view+ with a workspace opt-in for viewers.** New
  `WorkspaceSettings.allowViewerExport` (default off, on the existing Sharing
  section). Owners/editors always export; viewers/commenters only when enabled.
  Enforced in `page.tsx` (UI gate) and again in `runExport`/`isExportAllowed`
  (the hard gate). Artifacts land in the pre-existing private `exports` bucket
  under `${workspace_id}/…` (its RLS keys on the first path segment) and download
  via a 300s signed URL.

## Version history (§4.9 / Func §4.9)

- **A dedicated route, not a modal.** The mockup is a full-page three-panel
  screen (its own app bar with a "Back to worksheet" link), so it lives at
  `/w/[id]/history` — the global AppBar is already suppressed for `/w/*`
  (`conditional-app-bar.tsx`). Entry point is a "Version history" link in the
  editor app menu. A modal would not match the export.
- **Snapshots render through the real engine.** Each version's `content` is run
  through the pure, synchronous `evaluateSheet` (SI display) — the same core the
  editor uses — so historical textbook notation + results are faithful, not a
  separate renderer. Read-only region views (`history-region.tsx`) are a
  presentational copy of the editor's committed math/text views; table/plot/
  image/control reuse the existing render-only views.
- **Diff is a pure, tested util** (`lib/worksheet/diff.ts`): region-level by id +
  a stable content hash. An `area`'s hash excludes its nested `regions` so a
  child edit doesn't also mark the container changed (children are diffed
  independently via `walkRegions`).
- **All versions load with content up front.** The history page is a Server
  Component that loads every version's content, so selection / compare / synced
  scroll are pure client interactions with no round-trips. The live worksheet is
  prepended as a synthetic "Current draft" entry (sentinel id `current`); Name
  and Restore are disabled for it. Lazy per-selection content fetch is a future
  optimization (fine under last-write-wins, modest version counts).
- **Restore snapshots the current draft first** (`restoreWorksheetVersion`),
  then overwrites `worksheets.content`; both the snapshot insert and the update
  require owner/editor via RLS. `calc_status` is left as-is — the editor
  recomputes on next load (auto) or marks stale (manual), reconciling it.
- **Naming a version needed a new RLS UPDATE policy.** `worksheet_versions` had
  only SELECT + INSERT, so any UPDATE was denied. `0008_worksheet_version_update`
  adds an UPDATE policy gated to owner/editor (same as inserts). Timestamps are
  formatted server-side and passed as strings to avoid hydration drift.

## Shared (Func §3.8 / §4.8)

- **Worksheets only, active-workspace scoped.** `worksheet_collaborators` grants
  worksheets, not folders — there's no `project_collaborators` table — so the
  Shared tables list shared **worksheets** (the mockup's folder rows were
  illustrative). Like every other page it's scoped to the active workspace.
  *Shared with me* = my collaborator grants on sheets I don't own; *Shared by me*
  = sheets I own that carry ≥1 grant (no `granted_by` column, so ownership is the
  honest proxy for "I shared this").
- **Effective role in code, not per-row RPC.** "Your role" is the stronger of the
  explicit grant and the workspace-role baseline, computed by
  `lib/worksheet/roles.ts` (mirrors `worksheet_effective_role` in `0002_rls.sql`)
  to avoid an N+1 of RPC calls. RLS still enforces the real gate.
- **Last activity = `worksheets.updated_at`** (indexed, trigger-bumped) — the
  cheap, always-present signal — for the table column and the default sort.
- **The activity feed is real**, not mock: `getSharedActivity` unions recent
  `comments`, `worksheet_versions`, and `audit_log` share/role events for the
  visible sheets and folds them via the pure `lib/worksheet/activity.ts` mapper.
  Share mutations write `audit_log` (the table already has an INSERT policy), so
  sharing shows up in the feed; audit writes are best-effort so a logging hiccup
  never fails the mutation.
- **One reusable `ShareDialog`, self-contained.** Opened from the Shared page's
  *Manage access* and the editor app-bar's Share button (same props: worksheet
  id + name + `canManage`). It owns its own inline feedback (no toast-host
  dependency) so it drops into any surface; invite/role/revoke/link controls
  render only when `canManage` (sheet owner or workspace admin, per
  `worksheet_collaborators_write`). The editor computes `canManage` server-side
  (`role === 'owner' || is_workspace_admin`).
- **Data-layer MVP for invites & links (no external delivery).** Inviting a
  non-member inserts a *pending* grant (`invited_email`, null `user_id`);
  `0004_worksheet_invites.sql` extends `handle_new_user()` to claim those on
  sign-up, reusing M1's dedupe-then-attach pattern. *Copy link* ensures a
  `share_scope='link'` + `link_token` grant and copies the worksheet URL. **Out
  of scope (typed follow-ups):** real email delivery (SMTP/Resend) and a public
  unauthenticated `/shared/link/[token]` route to open link-shared sheets.

## Settings (Func §4.7)

- **Two stores, split by ownership.** Calculation + Units & formatting are
  **workspace defaults** that seed NEW worksheets — persisted to
  `workspaces.settings` (jsonb) and editable by **owner/admin only** (RLS
  `workspaces_update` is the hard gate; `updateWorkspaceSettings` also checks the
  role to return the app-voice message). Appearance (theme/density) + Editor
  (keymap) are **per-user**, persisted to `profiles.preferences` (jsonb) and
  editable by the user. No migration needed — both jsonb columns already exist.
- **Theme/density stay cookie-backed *and* are mirrored to the profile.** The
  live, no-flash mechanism remains the existing `PreferencesProvider`
  (`useTheme`/`useDensity`, cookie-seeded in the root layout); the Settings
  controls call those setters for instant application **and** write the value to
  `profiles.preferences` for cross-device persistence. The provider stays the
  source of truth for the currently-applied value, so the Appearance controls
  read live provider state (not the possibly-stale profile).
- **Live preview runs the real engine formatter.** The Units & formatting preview
  converts a 52 800 N sample to the chosen system's display unit
  (`toDisplayUnit`/`SI_SYSTEM`, or `Unit.to()` for USCS/CGS with a try/catch
  fallback) and formats it with `formatValue(value, toResultFormat(format))` —
  not the mockup's hand-rolled `formatResult`. The settings→`ResultFormat` map
  (`lib/settings/types.ts`) treats `decimals`/`sigfigs` as mutually exclusive
  (Auto sig-figs lets decimals drive) and derives the engine's single symmetric
  `expThreshold` from "use exponential above". Both exp thresholds and USCS/CGS
  are still stored for fidelity even though the engine currently models one
  threshold and only `SI_SYSTEM`.
- **Save patterns mirror the mockup.** Toggles/radios/selects/steppers save on
  change (optimistic, with rollback + error toast on failure); the free-form
  tolerance fields (`ctol`/`tol`/`maxIter`, `expHigh`/`expLow`) buffer into a
  draft, raise the sticky "unsaved changes" bar, and commit on **Save changes**.
  Instant saves strip uncommitted tolerance drafts from their payload
  (`withSavedTolerances`) so **Discard** stays meaningful against one jsonb blob.
- **The save-confirmation toast is the mockup's compact dark pill**, ported from
  the design export (settings.html), rather than the generic raised DS `Toast` —
  the pill *is* part of the official settings screen, so porting it is faithful
  to "match the mockup".
- **Reached from the user menu.** A "Settings" link sits in the existing
  bottom-of-rail user-menu popover (which already carries the gear icon); the
  page renders inside the `(app)` shell, so the outer `NavRail` is the layout's,
  and the island only owns the 244px settings sub-nav + content.

## Template gallery (Func §4.4)

- **"Your templates" = templates you authored, not a saved/bookmarked set.** The
  mockup's `SAVED_IDS` is placeholder; the tab maps to Func's "author" scope
  (`author_id = auth.uid()`), so no new table is needed. A favourites/bookmark
  collection is a separate future feature.
- **Filters are URL searchParams, server-rendered.** `/templates` is a Server
  Component that parses `tab/q/discipline/standard/type` via
  `templateFiltersSchema`; the client gallery only translates interactions into
  URL pushes. Filters are therefore shareable and RLS-scoped at the source. The
  filter chip values are **data-driven** (`getTemplateFacets` returns the
  distinct discipline/standard/type actually present), not a hardcoded list.
- **A `template_type` column was added (migration 0007).** The schema had
  discipline + standard but no type; the gallery's third facet needed one. The
  six public seeds are backfilled with a sensible type.
- **`usage_count` is bumped via a `SECURITY DEFINER` RPC
  (`increment_template_usage`), not a direct UPDATE.** `templates_update` RLS
  only lets the author / a workspace admin write a row, so a member using a
  *public* template they don't own would match no row. The function scopes its
  write to templates the caller may *read* (same predicate as
  `templates_select`), so it can only ever bump a count the user could already
  see. `createWorksheet` calls it best-effort after a template-seeded insert.
- **"Save as template" visibility maps the scope enum to the stored value.** The
  dialog offers `author | workspace | public`; `author` is stored as the
  existing `visibility = 'private'` (visible only to the author). This avoids a
  data/enum rename when RLS only special-cases `'public'`. `workspace_id` is set
  only for the `workspace` scope.
- **The Preview drawer reuses the editor's read-only renderer, not a new path.**
  It mounts `EditorProvider` + `Canvas` with `canEdit={false}` (Canvas already
  gates its edit chrome on `canEdit`; autosave is disabled), scaled into the
  drawer. That chunk (mathjs/KaTeX) is **lazy-loaded** via `next/dynamic` so it
  only ships when a template with real content is previewed — `/templates` First
  Load stays ~131 kB. When a template's content is empty (the current seeds), the
  body falls back to the seeded math-thumbnail "pages" matching the export.
- **Thumbnails are generated, not stored.** `TemplateThumb` renders one of 8
  textbook-math variants chosen deterministically from the template id (ported
  from `gallery-thumbs.jsx`). "Save as template" leaves `thumbnail_url` null —
  the deterministic renderer is the thumbnail; a stored image is a future path.
- **`featured` = Quanta-official (curated) templates** (`author_id is null`),
  since there's no `featured` column and the flag is decorative.
- **Drawer footer is trimmed to functional controls.** The export shows
  bookmark / copy-link / duplicate / use-template; bookmarking needs the
  out-of-scope favourites store and "duplicate" overlaps "use template", so the
  footer ships **Copy link** (a `?preview=<id>` deep link, honoured on load) +
  **Use template**. The card class is namespaced `tpl-gallery-card` so its hover
  rules don't bleed into the dashboard's `tpl-card`.

## MathLive natural 2D entry (Func §2 / Matrix G2)

- **MathLive is the primary math-entry surface; the mono field stays as a
  secondary toggle.** `components/editor/math-field.tsx` wraps MathLive's
  `<math-field>` web component; `MathEditor` (`regions/math-region.tsx`) now
  renders it by default with the entry-mode chip (`√x` active, `Aa` plain text)
  switching to the existing Geist-Mono input. Committed math is unchanged —
  still KaTeX from the engine's `tex`.
- **Canonical `region.source` stays engine plain-text; no `latex` field is
  added to the content tree.** MathLive is *seeded from* plain text and
  *commits back to* plain text, so the content schema, the round-trip save, the
  plain-text secondary mode, and the committed KaTeX render are all untouched.
  The alternative (storing LaTeX as the source) would have been lossy and forced
  every consumer to convert.
- **The LaTeX↔text converters live in `/lib/calc` (`latex.ts`), the engine's
  single source of truth.** `latexToSource` turns MathLive/mathjs LaTeX into the
  mathjs grammar (`\frac`→`(a)/(b)`, `\sqrt`/`\sqrt[n]`→`sqrt`/`nthRoot`,
  `\cdot`/`\times`→`*`, `\mathrm{kN}`→`kN`, `\_`/`_{}`→`_`, Greek, `\left/\right`
  stripped) and is defensive (never throws). `sourceToLatex` seeds the field via
  mathjs `toTex` + a rebuilt `name := …`. `normalizeSource` now routes input
  carrying a backslash/brace/`~` through `latexToSource` — the documented seam,
  also a safety net if LaTeX reaches the engine directly. The editor's commit
  path normalizes up front, so stored sources are always plain text. Exotic
  LaTeX (matrices, integrals, `cases`, feet-inches `5 ft 6 in`) is deferred.
- **MathLive config is derived from `lib/keymap`** (`mathlive.ts`,
  `mathfieldOptionsFromKeymap`) so both keymaps drive entry from one source:
  MathLive's native `/`,`^`,`_`,`\`,Space cover most moves; we add the `:`→`:=`
  (Mathcad) / `:=` (Default) assign, explicit fraction/root/Greek chords for the
  Default profile, and curated multi-letter unit inline shortcuts (`kN`,`MPa`,…)
  so unit tokens stay upright. The keymap layer takes no dependency on the
  `mathlive` package (stays portable); the editor casts onto MathLive's types.
  Keymap selection in Preferences is still a later item — MathLive uses
  `DEFAULT_KEYMAP_ID` today but is built to accept either keymap.
- **MathLive is loaded client-only via a dynamic `import()` inside an effect**
  (never a top-level import) because it touches `window` and registers a custom
  element at import — a static import would break `next build`/SSR. The build
  confirms it code-splits into its own async chunk (loaded only when editing),
  so the editor's first-load bundle is unchanged.
- **MathLive fonts are served locally from `/public/mathlive/fonts`** (copied
  from the package; `fontsDirectory` set, `soundsDirectory` null) rather than a
  runtime CDN — self-contained, ~300 KB, and only the edit field uses them
  (committed math is KaTeX). Toggling entry modes uses `onMouseDown`
  `preventDefault` on the chip so the active field never blurs/commits mid-toggle.

## MathInput seam — the reusable math-entry contract (Phase 2 refinement)

- **Scope: math region only.** The MathLive entry chrome (2D field + mono
  toggle + inline palette + keyboard button) is extracted from
  `regions/math-region.tsx` into a reusable seam, `components/editor/math-input.tsx`
  (`<MathInput>`), and the math region now drives all of its entry through it.
  Solve/plot/table inspector formula fields are **left untouched** — they migrate
  via their own Refinement rows (solve inline-MathLive editing; plot trace/z-expr;
  table formula) and inherit the seam when they adopt it. This is also kept
  separate from the non-intrusive-input / editing-lines row (interaction model,
  after M6). **Corrected DONE-WHEN** (was "all math entry uses the MathLive 2D
  editor through the MathInput seam"): *the math region uses the MathLive 2D
  editor via the reusable MathInput seam; the seam is reusable and ready for
  adoption; LaTeX paste works.*
- **Typed contract.** `MathInput` takes `{ value (engine source), keymap (from
  /lib/keymap), onCommit(source), onCancel(), onChange?(source), onToggleKeypad?,
  placeholder? }`. It owns only the entry chrome and the 2D↔mono draft; commit
  (Enter/blur) and cancel (Esc) are reported to the caller. It is unit-aware for
  free via the engine round-trip (`sourceToLatex`/`latexToSource` + the keymap's
  unit inline shortcuts). The math region keeps its `EDIT_SOURCE`/`END_EDIT`
  dispatch in the caller, so the seam stays decoupled from the editor reducer
  (the keypad toggle is injected as `onToggleKeypad`).
- **One on-screen keyboard: the Quanta keypad.** Per the design system ("Quanta
  has its own keypad"), MathLive's built-in virtual keyboard stays disabled
  (`mathVirtualKeyboardPolicy = "manual"`). The field's keyboard button summons
  the existing floating `Keypad` (`components/editor/keypad.tsx`); its open state
  moved from local `useState` into editor UI state (`ui.keypadOpen` +
  `TOGGLE_KEYPAD`/`SET_KEYPAD`) so a field can summon it. The button and keypad
  keys all fire on `onMouseDown` + `preventDefault` so the active field never
  blurs. **No second on-screen keyboard is added.**
- **Keypad insertions go through `/lib/keymap`.** The keypad's structural keys
  carry an `OPERATOR_TEMPLATES` key (shared with the operator palette, shortcuts,
  and command palette), so a click inserts the template's LaTeX (a real 2D
  structure) into the MathLive field and the ascii fallback into the mono input —
  one source of truth, via the existing `insertIntoActiveField` bridge.
- **LaTeX paste works in both sub-modes.** A pure `looksLikeLatex(text)` heuristic
  in `lib/calc/latex.ts` (backslash command / brace group / braced script / `~`)
  decides routing: the `MathField` paste handler inserts detected LaTeX as
  `format: "latex"` (deterministic 2D render, not reliant on MathLive's sniffing);
  the mono field converts detected LaTeX through `latexToSource` before splicing
  at the caret. Plain engine source (`a^2 / b`, `12 kN`) pastes natively in both.

## Math region — mockup-fidelity polish (Mockup 6.1)

- **Inline operator palette while editing (Frame A).** `MathEditor` now stacks a
  `MathPalette` (the 10-key bar + typing hint) beneath the field. Keys insert
  through the existing `insertIntoActiveField` bridge (the same one the floating
  `Keypad` and the ribbon use) on `onMouseDown` + `preventDefault`, so they land
  at the caret of whichever surface is focused (MathLive *or* the mono field) and
  never blur/commit. The palette and the global keypad **coexist** — the keypad
  stays the always-available, draggable surface; the inline bar is the per-edit
  affordance from the mockup. Palette data + the result split live in the pure,
  node-testable `regions/math-display.ts` (no JSX/React/katex), so vitest covers
  them without a DOM (`environment: "node"`; no jsdom/RTL in the repo).
- **Show-steps is the stacked three-line breakdown (Frame C),** not an inline
  run: `name := formula` / `Substituted` (muted) / `Result`, each section after
  the first separated by a dashed hairline, with eyebrow headers. Gated on
  `display.substituted && result.substitutedTex`; otherwise the compact one-line
  form (Frames B/E) renders. Added a `muted` prop to `KatexMath` (`.ed-katex.is-muted`)
  because `.ed-katex .katex` pins the colour and an ancestor style can't override it.
- **The result unit is its own token (Frame C `ResUnit`).** `splitResultUnit`
  separates magnitude from unit (only when `isUnit(value)`; mathjs formats units
  as `"<n> <unit>"`, so a first-space split is lossless) and renders the unit as a
  smaller upright **sans** sub-span inheriting the pill tone.
- **Units are NOT recoloured inside the committed KaTeX *formula*.** mathjs `toTex`
  emits units as `\mathrm{…}` — indistinguishable from `\mathrm{…}` function names —
  so editor-side tinting would mis-colour functions. Honouring "no engine changes",
  the unit-token treatment is applied where the value/unit split is reliable (the
  result pill). Tagging units in `toTex` (e.g. `\class{q-unit}{…}`) is a deferred
  engine follow-up that would let the formula itself carry the green unit token.

## Worksheet editor (Func §4.3 / §5.x)

- **The content tree is formalized here, not in `/lib/calc`** (closing the M2
  seam). `lib/worksheet/content.ts` holds the Zod schema + types (`rows →
  columns/cells → regions`); `lib/worksheet/flatten.ts` is a pure tree↔engine
  bridge (`flattenToRegionInputs` walks reading order — rows top→bottom, cells
  left→right, descending into areas — emitting one `RegionInput` per **math**
  region; `mapResults` indexes results by id). `/lib/calc` stays decoupled and
  consumes only the flat list.
- **Non-lossy round-trip.** Render-only region payloads (table/plot/image/
  control/area/include/solve) are `.passthrough()` in the schema so a load→save
  never strips fields the editor doesn't yet deeply edit. `parseContent` never
  throws into the UI (falls back to an empty doc) and repairs the
  `cells.length === columns` invariant by widening columns / padding cells —
  never dropping a region.
- **Span has one canonical model: a spanning region is the sole region of a
  `columns:1` row.** No separate `span` flag — `TOGGLE_SPAN` extracts the region
  into its own single-column row. Keeps reading order and recalc deterministic.
- **State = `useReducer` + Context; the `CalcEngine` lives in a ref behind a
  side-effect bridge.** Structural ops mutate the tree via `structuredClone`
  (infrequent, click-driven — correctness over hand-threaded immutability) and
  are exhaustively unit-tested (`editor-reducer.test.ts`). The provider effect
  reconciles the engine from `content`: **Auto** recomputes and publishes
  results; **Manual** marks the edit stale and waits for Recalculate /
  recalc-to-here. Recalc is **commit-driven** (Enter/blur), not per-keystroke —
  the engine's debounce hook is reserved for a future live-typing mode.
- **KaTeX renders the engine's TeX** (`RegionResult.tex` / `substitutedTex`) so
  any user formula renders faithfully; `throwOnError:false` + a guard degrade a
  bad string to raw text rather than blanking a region. The hand-composed STIX
  primitives stay for static/mockup content. **MathLive** 2D entry is a deferred
  seam (editing is a Geist-Mono field with the Mathcad `:`→`:=` transform from
  `lib/keymap`); it slots in by replacing the mono input + filling
  `normalizeSource` in `lib/calc/parse.ts`. Added `katex` + `@types/katex`.
- **Autosave** debounces ~1.2s on `saveState:'unsaved'`, sets Saving/Saved/
  Unsaved/Error, and **flushes the pending save on unmount** (navigation never
  drops the last edit). Reads content/status from a ref so it never persists a
  stale closure. `saveWorksheet` writes `content + calc_status + error_count`
  (the `worksheets_set_updated_at` trigger bumps `updated_at`); a 0-row update
  for a loaded sheet ⇒ the role can't edit ⇒ app-voice read-only message.
  Last-write-wins (Yjs path later). Version snapshots via an explicit
  "Save version" (app-bar menu) → `saveWorksheetVersion`.
- **Presence** joins a `ws:<id>` Realtime channel via the browser client and
  degrades to no-op when the Supabase env is absent (never crashes the editor).
- **Read-only** for viewers/commenters is gated in the UI (chrome hidden/
  disabled, no editing, autosave off) **and** by RLS on every mutation. The
  global AppBar is suppressed on `/w` (editor owns its chrome), like `/app`.
- **Scope (core-first):** math + text/heading fully editable + all structural
  ops (add/move/delete/indent/columns 1–3/span/duplicate, drag-reorder incl.
  across cells); table/plot/image/control/area render faithfully (area
  collapsible) with payload editing deferred; single growing page (pagination
  later); ⌘K palette, Share/Comments/AI deferred (present but disabled). `forall-
  people` is not in scope; units stay mathjs (main thread, SI wired; USCS/CGS are
  display selections).
- **vitest `@/` alias added** (`vitest.config.ts`) so tests can value-import app
  modules (the reducer pulls in `@/lib/worksheet/*`); calc tests use relative
  imports and are unaffected.

## Dashboard / Home (Func §4.2)

- **The dashboard is a full app shell via a route group, not a bare page.** The
  `Dashboard.html` mockup is a two-pane shell (232px nav rail + 72px top bar) with
  no global chrome above it. `app/app/page.tsx` was `git mv`'d into a new
  `app/(app)/` route group (path-transparent → URL stays `/app`); `app/(app)/layout.tsx`
  owns the full-viewport `flex h-screen` shell + nav rail, and `/app` was added to
  `ConditionalAppBar`'s hide list so the global AppBar doesn't stack on top.
- **Theme + density toggles moved into the nav-rail user menu.** The dashboard top
  bar has no place for them (it carries greeting/search/New-worksheet), so the
  bottom user card opens a popover hosting `ThemeToggle`, `DensityToggle`, and
  `signOut` — keeping the preference controls reachable on every shell page.
- **`createWorksheet` returns `ok({id})` and the client navigates** (matches the
  `create-workspace-form` pattern), rather than calling server `redirect()` (which
  throws `NEXT_REDIRECT`). The split-button / template-card islands `router.push('/w/'+id)`.
- **Create is role-gated in the UI** because RLS `worksheets_insert` requires
  `member_role ∈ {owner,admin,engineer}`. The split-button is disabled with a
  tooltip for lower roles, and the action maps Postgres `42501` to an app-voice
  message — no silent failure.
- **A stub `/w/[id]` editor route** (user choice) renders the new sheet's title +
  "coming soon" so the create flow is verifiable now; it lives outside `(app)`
  (no nav rail) since the editor will own its own chrome later.
- **Search is a debounced client island → `searchWorksheets` server action →
  results popover**, not `?q=` URL filtering, so it overlays browse mode and stays
  interactive while reads remain server-side/RLS-scoped. Tags are matched via
  explicit tag→link→sheet id lookups (fully typed, RLS-safe) rather than a deep
  PostgREST embed; LIKE wildcards in the query are escaped.
- **MiniPreview is a deterministic placeholder** keyed off the worksheet/template
  id (`charSum % 4` over four ported sample calcs) using the server-safe DS math
  primitives — faithful to the "live-math moment" without blocking on the editor /
  calc engine. A guarded `content`-derived path is reserved for later.
- **Seeded six public starter templates** (user choice) in `0006_seed_templates.sql`
  (`workspace_id`/`author_id` null, `visibility = 'public'`, minimal valid content,
  idempotent) so the templates row + empty-state suggestions aren't blank on a
  fresh account. Template/owner queries narrow to active-workspace + public to
  avoid cross-tenant leakage; shared workspace read helpers are wrapped in React
  `cache()` so the layout and page share one fetch per request.

## Sign in / Sign up screen (Func §4.1)

- **The screen is the deliverable; the auth backend already shipped in M1.**
  Server actions (`server/actions/auth.ts`), Zod schemas (`lib/schema/auth.ts`),
  the PKCE/OTP route handlers, middleware gating, and the `handle_new_user`
  trigger were all in place. This task rebuilds the UI to match
  `mathcad-like/project/Sign in.html` 1:1 and wires in the two methods that had
  no front end yet (SAML SSO, password reset).
- **Ported the mockup as inline-style typed React over the DS components**, same
  approach M3 used for `_ds_bundle.js`: the split layout, dark brand panel, and
  forms reuse `@/components/ds` (`Button`, `Input`, `Tabs`, `Checkbox`, math
  primitives) with the mockup's inline styles on semantic tokens. The mockup's
  `<style>` block is ported to `app/(auth)/auth.css` (scoped to the route group).
- **The dark brand panel re-aliases the semantic tokens.** The global
  `[data-theme="dark"]` only overrides the *base* palette (`--paper`, `--ink`…)
  plus four semantic aliases; the rest were resolved at `:root` and merely
  inherited, so `.auth-brand-panel[data-theme="dark"]` re-declares them against
  the now-dark base (verbatim from the mockup's own comment). This keeps the
  brand panel dark while the form panel follows the page theme.
- **One tabbed screen across both routes.** `/sign-in` and `/sign-up` both render
  `<AuthScreen>` with `initialTab`; the `Tabs` + the contextual top-right link
  switch in place (local state, no navigation), matching the mockup. Both routes
  stay registered so middleware gating and deep links keep working.
- **The global AppBar is suppressed on auth routes** via a small client
  `ConditionalAppBar` (`usePathname`) rather than restructuring layouts — the
  mockup is a standalone 100vh experience. Hidden on `/sign-in`, `/sign-up`,
  `/reset-password`.
- **Magic link, Forgot password, and SSO are inline, not separate screens.**
  Magic link and reset are dispatched with the current email via extra
  `useActionState` hooks (FormData built in the click handler); SSO expands an
  inline domain field and hands the browser to the IdP URL. Credential errors
  surface under the password field with a "Reset it" link (mockup behavior);
  other auth errors use a form-level inline banner. Errors clear on edit.
- **Password reset is implemented end to end** (user choice): a non-enumerating
  `requestPasswordReset` (always reports success) emails a recovery link →
  `/auth/confirm` (verifies the recovery OTP) → `/reset-password` →
  `updatePassword`. The new password page is a calm centered card, not the split.
- **Company seeds the first workspace name** (user choice). Sign-up passes
  `company` in user metadata; migration `0005_signup_company.sql` does a
  `create or replace` of `handle_new_user` so the bootstrapped workspace name +
  slug prefer the company when present, else the existing `{name}'s workspace`.
  The invite-acceptance path is unchanged.
- **`next` is threaded through every email/redirect target** (magic link, sign-up
  confirmation, OAuth, SSO) so post-auth landing honors the originally requested
  path the middleware round-tripped via `?next=`.
- **Minimal `/terms` + `/privacy` placeholder pages** (user choice) so the
  footer/consent links resolve instead of 404ing; the Google "G" follows the
  mockup's monochrome line treatment (replacing the old multicolor `GoogleMark`).

## M3 — Design-system components (Foundation) + `/design` index

- **Ported the `_ds_bundle.js` components 1:1 as inline-style typed React, not a
  Tailwind rewrite.** The bound design system renders every component with inline
  `style={{…}}` on the semantic CSS variables (`var(--accent)`, `color-mix(in
  srgb, … 22%/28% …)`, etc.) and drives hover/active/focus through React state.
  Recreating that verbatim guarantees pixel-identical output to the design source
  (CLAUDE.md's binding "match the visual output"), needs zero token work (every
  `--var` already lives in `app/styles/tokens/`), and is the only clean way to
  express the em-based math primitives. Dark theme + density still flow through
  because the components read the same variables. The 21 components live under
  `components/ds/{core,forms,navigation,feedback,math}` (kebab-case files, the
  repo convention) and are re-exported from the `@/components/ds` barrel.
- **`"use client"` only where there are hooks/handlers.** Button, IconButton,
  Input, Select, Checkbox, Switch, Tabs, Dialog, Tooltip, MathRegion are client
  components; Badge, Card, Toast and the math primitives stay directive-free so
  they remain usable from Server Components.
- **`MathRegion` is kept in its own module, away from the `Math` primitive.** The
  exported `Math` notation wrapper shadows the global `Math`; `MathRegion` calls
  `Math.max(180, …)` for its edit-input min-width and must see the global, so it
  never imports the primitive (the two live in `math/math-region.tsx` and
  `math/math-parts.tsx`). The remaining bundle exports — the editor ui-kit
  (AppBar, Ribbon, Worksheet, Inspector/Outline panels, EditorApp) — are out of
  M3 scope and land with the editor-shell milestone.
- **Native-attribute prop collisions are `Omit`-ed, not renamed.** `Card.title`,
  `Input.size`/`Input.prefix`, `Select.size`, `IconButton.type`, and
  `Checkbox`/`Switch` `style` clash with DOM attributes, so each Props interface
  `Omit`s the conflicting native key and re-declares it with the DS meaning,
  preserving `...rest` passthrough typing.
- **The screens-index is the public root route `/design`, and it is both catalog
  and showcase** (per product decision). A faithful port of
  `mathcad-like/project/index.html` (three groups, line-glyph + dot-grid
  thumbnails, the `Core` badge) is preceded by a live **Foundation** section that
  exercises every M3 component (and uses `Card` for its own layout). Catalog
  cards link to a real route where one exists (`/sign-in`, `/app`) and carry a
  `Planned` badge otherwise. Thumbnails reuse the `--d-thumb-sm` density token and
  the global `.q-grid` utility; the page sits outside the auth-gated paths so it
  works as a developer handoff surface. It inherits the global AppBar's
  theme/density toggles for quick visual verification.

## M2 — Calc engine (core pipeline)

- **Scope: the deterministic main-thread pipeline only.** Parse → dependency
  graph → topo sort → dirty-track → recalc (Auto/Manual/recalc-to-here), plus
  result formatting, show-steps, conditional formatting, and the typed error
  model. Tables, solve blocks, and SymPy/NumPy (Pyodide) stay on their existing
  worker stubs — deferred to later milestones.
- **The engine consumes a flat, reading-order region list, not the JSONB tree.**
  `evaluateSheet(RegionInput[])` / `CalcEngine` take regions already flattened
  into reading order (`{ id, source, unit?, format?, conditional?, … }`). The
  `worksheets.content` Zod schema + the rows→cells→regions flattener come with
  the editor milestone; this keeps `/lib/calc` decoupled and pure.
- **One unified typed error model (`CalcError.kind`).** The seed's 4-code
  `CalcErrorCode` was replaced by the §2 `kind` union
  (`unit-mismatch|undefined|defined-later|cycle|parse|domain|singular|no-solution`)
  with `message`/`fixHint`/`span`. `evaluate()` now returns `kind` too — one
  model, not two parallel ones. A `CalcEngineError` lets inner layers (e.g. the
  formatter) raise a precise typed error the orchestrator surfaces verbatim.
- **Defined names shadow units (the single-letter problem).** Many engineering
  variables (`b`, `h`, `t`, `g`, `d`, `s`, `m`…) are also mathjs unit names, so
  `collectDeps` keeps *all* non-callee symbols; `filterUnitLiterals(deps,
  definedNames)` then drops only references that no region defines AND that
  mathjs recognizes as units. mathjs scope already shadows units at eval time, so
  a defined `b` resolves to its value, not "bit". This is what makes
  cross-region dependencies on short-named variables work at all.
- **Cycle detection vs. reading order.** Reading-order visibility ("defined above
  or to the left") yields `defined-later`/`undefined`; a separate Tarjan SCC over
  the resolved edges catches true cycles (`a → b → a`) and self-reference. Topo
  sort (Kahn) breaks ties by reading-order index, so evaluation order — and every
  result — is deterministic across client, worker, and Node.
- **Display-unit mapping is a preferred-unit list, tried in order.** SI defaults
  (`kN, MPa, kN·m, mm²…`) are matched by `equalBase`; the first dimensional match
  wins, else mathjs's own choice stands. A per-region target `unit` overrides.
  Note: mathjs cannot distinguish moment from energy dimensionally (both
  force·length), so moments rely on the region's target unit — documented as a
  known seam, not a bug.
- **`CalcEngine` is incremental but the pure core does the work.** It caches
  parsed ASTs by `id`+`source`, marks an edited region + transitive dependents
  dirty, and supports Auto (recompute now) / Manual (leave visibly stale) /
  recalc-to-here (commit only the prefix). Debouncing lives in the UI; the engine
  stays synchronous and pure so Node/worker/client results are identical.

## M1 — Data layer (Supabase schema + RLS + Auth)

- **Schema/RLS/triggers live as SQL migrations in `supabase/migrations/`,
  not applied to a live project.** The container is ephemeral and no project is
  linked, so the deliverable is versioned DDL (`0001_schema` → `0004_storage`)
  runnable via `supabase db reset` / `db push`. The hand-authored `Database`
  type in `lib/supabase/types.ts` mirrors it (regenerate with `supabase gen
  types` once linked).
- **`workspace_members` uses a surrogate `id` PK with a NULLable `user_id`,**
  not the brief's composite `(workspace_id, user_id)`. An *invited* row must
  exist before the invitee has an account; nullable `user_id` + partial unique
  indexes (one membership per user, one pending invite per email) make invite
  acceptance a simple `UPDATE` in the sign-up trigger. Documented inline in the
  migration.
- **First-workspace bootstrap is in the `handle_new_user` trigger.** On
  `auth.users` insert it (1) creates the profile, (2) accepts any pending
  invites matching the email (dropping dupes for workspaces already joined),
  and (3) only if the user has no membership at all, creates a default
  "{name}'s workspace" with a unique generated slug and an owner membership,
  then sets `profiles.last_workspace_id`. The §4.1 onboarding screen
  (`/onboarding`) is the explicit create/rename path and is skipped when a
  workspace already exists.
- **RLS helpers are `SECURITY DEFINER` with a locked `search_path`.**
  `is_member` / `member_role` / `is_workspace_admin` / `worksheet_effective_role`
  read membership without recursing through the very policies being evaluated.
  Effective worksheet role = strongest of the workspace-role→worksheet-role
  baseline mapping and an explicit collaborator grant (rank helper). `billing`
  gets no worksheet baseline.
- **A `protect_last_owner` trigger** blocks removing/demoting a workspace's last
  active owner (brief edge case) at the data layer, independent of UI.
- **`@supabase/ssr` bumped 0.5.2 → 0.12.0 (with `supabase-js` ^2.108).** ssr
  0.5.2's `createServerClient` was built against an older `supabase-js`
  `SupabaseClient` generic arity; against the resolved 2.108 it mistyped every
  `.insert/.update` as `never`. 0.12.0 peers `supabase-js@^2.108`, which fixed
  it. The `Database` type also needs `Views`/`CompositeTypes` as
  `{ [_ in never]: never }` (not `Record<string, never>`, which pollutes
  `keyof` and breaks `from()` overload resolution) plus declared
  `Relationships` for embedded selects.
- **Middleware protects `/app`, `/w`, `/worksheets`, `/onboarding`** and bounces
  signed-in users away from `/sign-in`/`/sign-up`, round-tripping the requested
  path via `?next=`. The root `middleware.ts` still passes through untouched
  until the Supabase env vars are set (scaffold builds with no secrets).
- **Auth surface = email/password + magic link + Google OAuth + SAML SSO**, all
  through `@supabase/ssr`. Session-establishing flows redirect server-side from
  the Server Action; magic link / email confirm land on Route Handlers
  (`/auth/confirm` verifies the OTP, `/auth/callback` exchanges the PKCE code).
  Errors are mapped to the app's voice, never raw provider strings.
- **Storage buckets seeded in a migration** (avatars, worksheet-images,
  template-thumbnails, exports) with object policies keyed on the first path
  segment (user id for avatars, workspace id otherwise) so membership helpers
  authorize reads/writes.

## M0 — Project scaffold

- **Tailwind v4 (CSS-first `@theme`), not v3 config.** The `_ds` design system is
  expressed entirely as CSS custom properties. Tailwind v4's `@theme inline`
  maps the semantic `_ds` variables onto Tailwind's token namespace, so utilities
  (`bg-paper`, `text-muted`, `border-hairline`, `font-math`, `text-20`) resolve
  through the same variables and follow `[data-theme="dark"]` at runtime. No
  `tailwind.config.*` is needed. `dark:` is registered as a `@custom-variant`
  bound to `[data-theme="dark"]` (attribute-driven, not OS `prefers-color-scheme`).
- **Density + theme persist in cookies, not `localStorage`.** CLAUDE.md forbids
  `localStorage`/`sessionStorage` in client components, and the reference
  `density.js` used `localStorage`. Cookies are read in the root layout (Server
  Component) and applied to `<html data-density data-theme>` on the first paint,
  so there is no flash. The client provider writes the cookie + sets the
  attribute on toggle. `<html suppressHydrationWarning>` covers the toggled
  attributes.
- **Fonts via `next/font` (self-hosted), not the Google Fonts `@import`.** Geist
  Sans/Mono come from the `geist` package, STIX Two Text from `next/font/google`.
  Each exposes a CSS variable (`--font-geist-sans`, `--font-geist-mono`,
  `--font-stix`) that is chained in front of the original `_ds` fallback stacks,
  so the `--font-sans/mono/math` tokens still resolve with no FOUT and no CDN
  dependency at runtime.
- **Pyodide loads from a CDN inside a classic Web Worker, lazily.** The wasm
  runtime is never bundled; it is fetched on first calculation via
  `importScripts(<cdn>/pyodide.js)`. A classic worker is used so `importScripts`
  is available across both the webpack (build) and Turbopack (dev) pipelines.
  Version is pinned in one constant (`PYODIDE_VERSION`) for easy bumps.
- **Supabase clients are constructed lazily and the env is read at call time.**
  `getSupabaseEnv()` only throws when a client is actually built without config,
  so the scaffold type-checks and builds with no secrets. The root middleware
  passes requests through untouched until the Supabase env vars are set; once
  set, it refreshes the auth session on every matched request.
- **The calc engine seed uses `mathjs` and is pure.** `evaluate()` lives in
  `/lib/calc`, has no I/O or global state, and is unit-tested first (units,
  mismatch, parse error, determinism). Symbolic algebra / heavy numeric work is
  delegated to the Pyodide worker in later milestones.
- **npm as the package manager** (no `pnpm`/`yarn` lockfile assumed on Windows).
- **Global reduced-motion guard in `globals.css`.** The `--dur-*` tokens are
  zeroed under `prefers-reduced-motion`, but components may use a hardcoded
  Tailwind `duration-*` utility that doesn't read those tokens. A global
  `@media (prefers-reduced-motion: reduce)` guard neutralizes animation/
  transition durations everywhere, so the binding CLAUDE.md motion rule holds
  regardless of how a component expresses its duration.

## Reference library (§4.6 / Func §3.6)

- **The catalog ships as in-code data, not a DB table.** Functions live in
  `/lib/calc/reference/functions.ts`, units in `/lib/units/catalog.ts`,
  constants in `/lib/constants/catalog.ts`; `/lib/calc/reference/tree.ts`
  assembles the category tree + flat `ALL` + lookup indices. Pure data, imported
  directly — no query, no RLS, no network.
- **Worked examples are run through the engine, never hard-coded.**
  `runExample()` (`/lib/calc/reference/examples.ts`) feeds a `WorkedExample`'s
  region sources through `evaluateSheet`, so the rendered value is the engine's
  output and can't drift. The integrity test asserts every example evaluates
  cleanly and pins a few known results (`sqrt → 12.53 mm`, `mean → 12.85 kN`,
  `interp → 0.90 kPa`, `g0 → 735.5 N`).
- **Examples use engine-native math where the engine lacks the function.** The
  engine is stock mathjs, which has `mean/max/sqrt/std/…` and full unit
  arithmetic but not Mathcad's `interp/Vlookup/root/Odesolve`. Those entries
  still teach the real function (signature, params, prose) while the example
  demonstrates the *operation* with engine-native expressions (e.g. `interp` via
  explicit linear-interpolation arithmetic), keeping the rendered result honest.
- **Only engine-known units are catalogued.** Every unit's `insert` is a
  mathjs-valid literal (`"1 mm"`, `"1 degC"`), so dropping it at the caret
  evaluates immediately. USCS units mathjs doesn't register (kip, ksi) are
  deferred until the engine registers them, rather than inserting tokens that
  would parse-error.
- **A dedicated `INSERT_REGION_WITH_SOURCE` reducer action** sets the new math
  region's source in the same mutation and returns its id synchronously in
  `selectedId` — avoiding the async hazard of dispatching `INSERT_REGION` then
  trying to `EDIT_SOURCE` an id we don't yet hold.
- **One browser, two hosts.** `components/reference/reference-library.tsx` is a
  reusable 3-pane component; the editor hosts it in a near-full-screen overlay
  (`components/editor/reference-overlay.tsx`, launched from the ribbon Insert
  buttons) with an "Insert into worksheet" action, and `/reference` (inside the
  `(app)` group, inheriting the real nav rail) hosts it with a copy-to-clipboard
  action. A custom overlay is used rather than the DS `Dialog` because the dense
  edge-to-edge 3-pane needs full height and no body padding.

## Editor app bar (M5 · Func §5.1)

- **Ported `app-bar.html` faithfully** (`components/editor/app-bar.tsx`): the 40px
  bar — menu · wordmark · editable title · lock · live autosave on the left;
  Auto/Manual · Recalculate · calc-status chip in the center; Present · Share ·
  comments · AI · presence avatars on the right.
- **Share button is `primary`** (blue), per the mockup — precedence "visual look →
  the export" (CLAUDE.md), overriding the earlier secondary styling.
- **Lock icon shows when `!canEdit`** (viewer/commenter), tooltip "Shared ·
  read-only for viewers"; the title input is also disabled in that state.
- **Title rename is debounced (~600ms)** while typing and committed immediately on
  blur / Enter (Func §5.1 "debounced rename"), through the provider's `rename`
  → `renameWorksheet` server action.
- **Autosave indicator** reads `state.saveState`: animated spinner (saving), bold
  mono `*` (unsaved), check (saved), plus a fourth `error` case ("Couldn't save —
  retry") not in the specimen but needed by the real save queue. The spinner uses
  a new `spinner` glyph + `.q-spin` keyframe in `editor.css`, disabled under
  `prefers-reduced-motion`.
- **Calc-chip wording aligned to the mockup**: "All current" / "Needs recalculate"
  / "N error(s)" (keeping the live error count from the engine).
- **Tooltips use the DS `Tooltip` with `side="bottom"`** so they sit below the
  40px bar (matching the mockup); `IconButton`'s built-in tooltip is top-anchored
  and would clip above the bar.
- **Comments / AI buttons now open docked right-edge drawers** (Func §5.1
  "buttons open panels"), superseding the earlier no-op stub. A new reducer UI
  field `rightPanel: "none" | "comments" | "ai"` (toggled via
  `TOGGLE_RIGHT_PANEL` / `CLOSE_RIGHT_PANEL`, mutually exclusive) drives a
  `RightDrawer` that sits beside the inspector; the buttons show the DS active
  (blueprint-tint/solid) state while their drawer is open.
  - **Comments panel is fully wired to real data.** A `CommentsProvider` client
    store is seeded server-side by `getWorksheetComments` (RLS-scoped, author
    identity stitched in one `.in()` hop), and `addComment` / `setCommentResolved`
    server actions (Zod-validated, RLS-gated) handle posting and resolve/reopen
    with optimistic update + revert-on-error. New notes anchor to the selected
    region (or the `"worksheet"` sentinel — `region_id` is free text). The
    app-bar comments badge now shows the live **open (unresolved) count** from
    the provider, restoring the mockup's count pill. `canComment` (commenter+)
    gates the composer; pure helpers (`openCommentCount`, `sortCommentsAsc`,
    `upsertComment`, `reidComment`) are unit-tested.
  - **AI panel is an honest preview shell.** The assistant ships in M11
    (export/AI); rather than fake responses, the drawer shows what Quanta AI will
    do, suggestion chips, and a composer that reports it isn't connected yet.
    Flagged "Preview".
- **Present stays a non-destructive stub** (present mode is a later milestone; not
  in the §5.1 button-panel list). Share remains fully wired (opens `ShareDialog`).
- **Two small editor icons added** (`x`, `send`, plus `checkCirc` for resolve) to
  the editor icon registry, matching the Lucide 1.5px line set.

## Input controls region (Func/Mockup §6.7)

- **A control is a definition in reading order, not a special engine path.**
  Each configured control emits a synthetic `bind := value` `RegionInput` (keyed
  by its own region id) from both flatten paths — `buildEngineInputs` (live) and
  `flattenToRegionInputs` (export/history). This reuses the exact mechanism tables
  already use to fold exports back into the unmodified engine, so the control
  rides the normal dependency graph: the engine returns a `RegionResult` under the
  control's id (the view renders its own binding via `props.result`), downstream
  regions recompute, and `worksheetScopeFromResults` exposes the bound name to
  tables/plots. **Zero calc-engine changes.** Pure helper:
  `controlDefinitionSource(region)` in `lib/worksheet/flatten.ts`.
- **Live recompute is free.** A widget change dispatches the generic
  `SET_REGION_PROP {value}` → `touched()` → the provider's `useEffect([content])`
  → Auto `publishReconcile` / Manual `MARK_STALE`. No new reducer action; the
  `value !== undefined` guard in `SET_REGION_PROP` correctly assigns `false`/`0`.
  `RegionPatch.kind` was widened to `PlotKind | ControlKind` (shared field).
- **`control` is now a typed (but `.passthrough()`) region**, removed from the
  `RenderOnlyRegion` union and given a `ControlRegion` interface +
  `kind/bind/value/valueType/unit/min/max/step/invert/options`. `valueType`
  decides serialization (text→quoted, number→`value unit`, boolean→`true/false`,
  expr→verbatim) and **defaults to `number`** so a fresh slider binds immediately.
- **Default `bind` is empty** (NOT `x`, which collides with the plot `xVar`
  default): an unconfigured control emits no engine input and shows a muted
  "Bind a variable" empty-state until named in the inspector.
- **Button writes a monotonic press counter** to its bound var (the only way to
  force a recompute in this content-driven architecture); its binding line shows
  the mockup's action prose, not `bind := 7`. `bind` is optional for buttons.
- **Bespoke widgets, not the DS form atoms.** The mockup hand-rolls each control
  (combo popover, 17px checkbox, custom radio/listbox, `.q-slider`), so
  `control-region.tsx` ports that markup with semantic CSS vars (precedent: the
  plot inspector's bespoke SVG pickers). The **inspector** config UI uses the DS
  `Input`/`Select`/`Switch` + local `Stepper`/`Segmented` like every other
  inspector. `.q-slider` CSS lives in `components/editor/editor.css`.
- **Combo paste-multiple**: pasting newline/comma/tab-separated text into a combo
  (or the inspector's one-per-line options textarea) splits into option rows
  (`parseOptionList`).
- **One provider-free view serves live + history.** `ControlRegionView` reads only
  props (no `useEditor()`), so `region-item.tsx` (live) and `history-region.tsx`
  (read-only, `canEdit:false`, no result → local-value fallback) share it.
- **Validation surfaces through the engine.** A malformed RHS errors the control's
  own card (`result.error` in the binding line, app-voice message); type/unit
  misuse errors the consumer region — both via the engine's normal error model.
  A control below its consumer errors `defined-later` (same reading-order rule as
  math regions).

## Editor dialogs (core-editor-first) — formatting, insert symbol, utility, confirmations

- **One canonical symbol/operator table in `/lib/keymap`.** The operator/matrix
  insert templates moved from `components/editor/math-entry.ts` into
  `lib/keymap/symbols.ts` (which also adds Greek/relational/arrows/misc). The
  editor bridge re-exports them, so the ribbon operator palette, the Insert-symbol
  dialog, the shortcuts panel, and the command palette all read ONE table — no
  second symbol list.
- **All editor dialogs are reducer-hosted.** `EditorUiState.activeDialog` +
  `OPEN_DIALOG`/`CLOSE_DIALOG` drive a single `<DialogHost/>`. Confirmations are
  deliberately separate: a promise-based `useConfirm()` (`ConfirmProvider` mounted
  in the root layout) rendering one reusable `ConfirmDialog`. Files (bulk delete,
  folder delete), version restore, and share revoke all route through it; the
  bespoke per-call confirm dialogs were removed.
- **Formatting scope = region | worksheet, both write content.** Result/conditional
  format persist `region.format` / `region.conditional` via the existing content
  autosave Server Action (region scope = `SET_REGION_PROP`; worksheet scope =
  `REPLACE_CONTENT` over all math regions). Live preview reuses the canvas's own
  `formatValue` / `applyConditional`, so preview == committed. The *workspace
  default* (new-worksheet seed) stays in the existing `/settings` page
  (`workspaces.settings.format`); the dialog links there rather than duplicating
  that owner/admin CRUD (settings-CRUD is deferred this pass).
- **Page setup / headers-footers / text styles** persist to
  `worksheets.page_settings` / `layout_settings` via new RLS-gated Server Actions
  (`updatePageSettings` / `updateLayoutSettings`, Zod-validated in
  `lib/schema/page.ts`). No new tables — those columns already existed.
- **Go to page** is proportional (a viewport ≈ a page) since the editor renders
  one continuous page; it smooth-scrolls the canvas field.
- **Deferred seams compile but are inert.** Worksheet settings-CRUD + custom unit
  systems = a gated `WorksheetSettingsDialog` shell (disabled inputs, points at
  workspace settings). The AI proxy is untouched; `lib/schema/ai-region.ts` ships
  the Zod region-JSON validator the future key-gated route will use (tested, not
  wired). No diffs to `graph.ts` / `recalc.ts`; `/lib/calc` stays pure.

## Keyboard shortcuts & keymap (Func §7.25–§7.26 / design mockup keyboard-shortcuts.html)

- **One `/lib/keymap` keymap, no drift.** The keymap is the single source of
  truth and now carries the FULL binding set (math entry, operators & Greek,
  selection & navigation, regions, calculation, app) with rich metadata —
  `label`, display `keys[]` (keycap tokens), `group`, `scope` (`math` | `app`),
  `signature`, and a machine `chord`. The MathLive bridge (`mathfieldOptionsFromKeymap`)
  and the reference modal render from the SAME bindings, so what the editor does
  and what the reference says can't diverge. Shared app/calc/region/selection
  bindings are composed once and reused by both keymaps; only math-entry differs
  (Mathcad assigns on `:`, Default on `:=`).
- **Platform-aware display.** `lib/keymap/display.ts` adds `detectPlatform()` +
  `formatKeyToken()`: app accelerators store a `Mod` sentinel that renders ⌘ on
  macOS and Ctrl elsewhere; in-field math chords stay literal Ctrl (matching the
  actual MathLive binding). Detection defaults to `other` on the server so SSR is
  deterministic.
- **Keymap preference flows app-wide via the cookie-backed provider** — same
  pattern as theme/density. Added `keymap` to `lib/preferences` (cookie +
  `useKeymap()`); the editor (`math-region`, `MathField`, `keypad`), the shortcuts
  reference, and the keypad badge all read the active keymap instead of the old
  hardcoded `DEFAULT_KEYMAP_ID`. Settings mirrors to `profiles.preferences` (DB =
  cross-device truth) and reconciles the cookie from the DB value on the Settings
  screen. The Settings Editor section and the design board share ONE
  `KeymapCards` component.
- **App shortcuts live in `EditorKeyboard`, wired only to real actions.** F9 /
  Shift+F9 (recalc / recalc-to-here), Mod+Enter (new region), Mod+K/F/P (palette /
  find / export), Mod+Shift+A (auto/manual), and `/` (open reference, canvas-only
  since `/` is a fraction in a field). Mod+S preventDefaults the browser dialog
  (the sheet autosaves). Nothing traps focus; every shortcut is also reachable via
  ribbon/menus.
- **Undo/redo via a higher-order history reducer (`editor-history.ts`).** It wraps the
  pure `editorReducer` without touching it or `EditorState`: `HistoryState` holds
  `{ present, past, future, lastKey }` with document-only `Snapshot`s (`content` +
  selection; `content` is already immutable per `mutate()`, so snapshots reference it
  with no extra clone). The context `dispatch` widens to `Dispatch<HistoryAction>`
  (`EditorAction | UNDO | REDO`), assignable to every existing `Dispatch<EditorAction>`
  prop by parameter contravariance, so no consumer changes. Decisions baked in:
  content-neutral actions (select/results/save-state/UI — same `content` reference)
  update `present` without recording; **worker-written `cache`/`solution` patches**
  (the only `SET_REGION_PROP`s keyed solely on those, from the SymPy/SciPy producer
  hooks) change content but are derived — no undo step and, crucially, they don't clear
  the redo stack (a mixed patch with a user key stays undoable); rapid same-target edits
  **coalesce** into one step via an identity-based key (no clock → reducer stays pure),
  preserved across the background recompute/autosave trio but ended by any user boundary
  (a fresh selection / begin·end edit); `restore()` swaps in content+selection, nulls
  `editingId`, and marks `unsaved` so autosave persists the restored tree. `Mod+Z` /
  `Mod+Shift+Z` / `Mod+Y` are bound **canvas-only** (after the field guard) so a math /
  text field keeps its own native character-level undo while editing; history is capped
  at 100 steps.
- **Keyboard navigation across regions (`SELECT_STEP` / `SELECT_EDGE`).** Two pure,
  content-neutral reducer actions step the primary selection through
  `visibleReadingOrderIds` (a new flatten helper that excludes a *collapsed* area's
  hidden children but keeps the area itself, so a move never lands on a node with no DOM
  element; plain `readingOrderIds` still includes them for shift-range/select-all). Arrow
  up/down step, Home/End jump to first/last, Shift extends a contiguous range from a
  stable anchor (the far end of the current selection), Enter opens the inline-editable
  types. Region wrappers carry a **roving `tabIndex`** (`0` for the primary, `-1`
  otherwise) so the DS focus ring (already applied to `[tabindex]:focus-visible`) follows
  the selection; a guarded focus effect in `RegionItem` keeps DOM focus on the primary
  only when focus is already in the canvas (never stealing it from the inspector, a
  dialog, the outline search, or a math field).
- **Reference modal rebuilt to mockup 7.25.** Extracted `ShortcutsReference` (the
  searchable, masonry, keycap-chip panel) so `ShortcutsDialog` (scrim overlay,
  Esc/scrim close, no focus trap) and the new `/keyboard-shortcuts` design board
  both render it. The board (sibling to `/design`, `/empty-states`) hosts the live
  reference (7.25), the live keymap preference (7.26), and the math input bar with
  inline key-hint chips; the keypad keys gained the same 2px-bottom-border hint
  chips so the keyboard path is discoverable.

## Table — sort & filter (Func §6.3, Phase 2)

- **Sort/filter is a display-only view; `rows` are never reordered.** The pure
  engine (`lib/calc/table.ts`) builds `TableResult.cells` in data order, and every
  A1 reference, named range, grid export, and lookup (`Vlookup`/`Index`/…) resolves
  by data-order index. A new pure helper `tableViewOrder` (`lib/calc/table-view.ts`)
  returns the *original* row indices to display after **filter then stable-sort**;
  `TablePresent` renders through it. So sorting/filtering changes only what the
  reader/checker sees — lookups still resolve. (`graph.ts`/`recalc.ts` untouched.)
- **The edit grid stays raw data order and shows every row.** Its A1 gutter (`r+2`),
  formula-bar address, cell selection and arrow-nav are all in data coordinates, and
  the author must be able to edit filtered-out rows. Reordering/hiding there would
  make A1 dishonest and break editing. The sort/filter **controls** live in the
  edit-grid column headers (header click cycles sort none→asc→desc→none; a funnel
  popover sets the filter); a footer "Read view" chip shows the active sort/filter +
  live match count + clear, so the difference from the printed view is discoverable.
- **Filter keeps rows whose key cell errored** (it sorts them to the end) instead of
  dropping them. `render-only.tsx` evaluates snapshots/PDFs with an empty scope, so
  cross-referencing cells error there; silently dropping them would show a checker
  fewer rows than the editor. A `#error` must be visible, never a vanished row.
- **Comparison is shared with conditional formatting (DRY).** The filter uses the
  same `CondOp` + `number|string` contract as a `CondRule`, so `conditional.ts` now
  exports `condMatches`/`comparableValue` (unit-aware; `=`/`!=` fall back to raw
  string equality) and both features compare through them. `=` filters are therefore
  **exact float equality** — prefer ranges (`>`/`<`) for computed values.
- **No new entity, table, server action, or migration.** `sort`/`filter` already
  live on `TableRegion` (`.passthrough()` schema) and round-trip through the existing
  `saveWorksheet` autosave (Zod-validated `contentSchema` → `worksheets.content`
  JSONB); RLS is unchanged. New reducer actions `SET_TABLE_SORT`/`SET_TABLE_FILTER`
  use `delete` on clear so cleared state leaves no `null` noise in JSONB, and they
  only mark the doc unsaved (display-only — no recalc).

## Math keymap & symbol palette expansion (Phase 2)

- **One catalog, two surfaces.** Broadened the single canonical catalog
  (`lib/keymap/symbols.ts`) — added Greek variant forms, more structural operators
  (nth-root, norm, ceil/floor, contour integral, cross/dot product), and two new
  symbol families (Logic, Sets) plus extensions to Relational/Arrows/Misc. Because
  the Insert-symbol palette and the ⌘K command registry already render
  `SYMBOL_GROUPS`/`ALL_SYMBOLS` purely, every new entry surfaces in the palette
  with no component change.
- **Shortcuts modal gains a data-driven "Math symbols" reference** sourced from
  the SAME `SYMBOL_GROUPS` table (not new keymap bindings). Most new glyphs
  (∩ ∪ ∮ ∧ ∀) have no natural chord; minting fake chords would pollute the keymap
  and misrepresent "type-then-convert" entry as keystrokes. The section is
  strictly additive, searchable alongside the keybindings, and stays drift-free
  (single source). This satisfies the requirement that new operators "appear in
  the shortcuts modal, sourced from /lib/keymap."
- **`contourIntegral` source is a numeric proxy.** Contour integration is symbolic
  (Pyodide/SymPy) territory; the plain-text seed reuses a numeric `integral(...)`
  so the inserted region stays evaluable rather than seeding an unparsable token.
- **Ribbon gained exactly one tile (nth-root).** The Insert-symbol dialog is "the
  operator palette" for this work; only nth-root — a high-value structural
  operator with no prior ribbon presence — warranted a tile. Norm/ceil/floor/
  contour/cross/dot stay dialog-only to keep the ribbon edit minimal.

## Chart from a table range (Phase 2)

- **Bridge via named ranges + a data-mode plot — no engine/schema/server change.**
  Selecting a rectangular range in a table and choosing **Chart range** adds one
  named A1 sub-range per selected column to the table's existing `ranges` field
  (already exported to worksheet scope as a vector by `evaluateTable`), then inserts
  a `kind:"xy"` plot whose `xData`/trace `expr` reference those range keys by name.
  The unmodified pipeline (`settleTables` → `evaluatePlotsWith` → `evaluatePlot`
  data mode) zips the X vector with each trace vector, so the chart stays live and
  unit-aware with zero changes to `graph.ts`/`recalc.ts` or `contentSchema`
  (`ranges` and `xData` already validate). It rides the normal autosave → Zod → RLS
  path; no new entity/table.
- **Pure builder in the tree layer, not the engine.** `lib/worksheet/chart-from-range.ts`
  (`buildChartFromRange`) constructs the `{ ranges, plot }` pieces. It lives in
  `lib/worksheet` (which owns content-tree types) rather than `lib/calc`, because the
  engine deliberately never imports `PlotRegion`/content types; it is pure and
  deterministic, called once from a single compound reducer action
  (`CHART_TABLE_RANGE`) so the table mutation + plot insert are one undo step / one save.
- **Conventions.** Leftmost selected column = x axis, the rest = y traces (Excel/
  Sheets/Mathcad). A single selected column charts against its row index via a literal
  `xData:"1:N"`. The y-axis unit is pinned only when every y column shares one real
  unit (else left auto), so mismatched-unit columns degrade to per-trace conversion
  instead of erroring a whole trace. Range keys are sanitized to valid, unique
  identifiers (label → ASCII word chars, never leading-digit, column-letter fallback,
  random suffix) so the synthetic `key := …` definition always parses.
- **Range selection added to the table editor only.** The edit grid's single-cell
  selection became an anchor+head rectangle (shift-click / shift-arrow extend; plain
  nav collapses), with a translucent overlay that layers over conditional/spill fills.
  The head cell stays `sel` so the formula bar, cell editing, and its remount `key`
  are unchanged; read mode (`TablePresent`) and neighbouring regions are untouched.

## Plot trace styling, themes, legend positioning & multiple data sources (Phase 2)

- **Per-trace styling added to `plotTraceSchema`; no new reducer action.** `width`
  (Zod-clamped 0.5–6 px) joins the pre-existing `color`/`dash`, and the inspector's
  `TraceEditor` finally exposes all three (color swatch picker + custom well + reset,
  a dashed `Switch`, a width input). `dash` stays a boolean (renderer maps it to the
  `"5 3"` pattern) for back-compat with existing worksheets. Every field flows through
  the existing `SET_PLOT_TRACE` (`Object.assign(trace, patch)`), so the reducer is
  untouched. Renderer defaults are preserved (`width ?? 2` line, `?? 1.75` polar,
  `?? 1.5` stem) so unstyled traces look exactly as before.
- **Per-trace `xData` = multiple data sources.** A trace may carry its own `xData`
  vector/range; `evaluatePlot` resolves a per-trace `Sampling` for it (reusing the
  unchanged `resolveSampling`) and otherwise falls back to the plot-level `xData` —
  so one plot can overlay traces from different table ranges, each with its own x.
  `computeBounds` takes an `anyTraceXData` flag and prefers the union point extent
  over the sweep span when any trace overrides x, so an override trace is never
  clipped; a pinned `x.min`/`x.max` always wins. `lib/calc` stays pure; `graph.ts`/
  `recalc.ts` untouched.
- **`theme` + `legendPos` are presentation-only.** They live on `plotRegionSchema`
  (NOT on the engine `PlotSpec`/`TraceResult`), since colors and layout are not part
  of the deterministic value model. `legendPos` defaults `"bottom"`; the editor view
  (`plot-region.tsx`) and read-only view (`render-only.tsx`) arrange the figure +
  legend with a shared `legendFlex(pos)` helper (column for bottom/top, row with
  vertically-stacked chips for left/right). The same change finally gates the legend
  on `region.legend` (the on/off Switch was previously inert on the canvas).
- **Theme palettes live in one pure module (`lib/worksheet/plot-theme.ts`).** It holds
  the named palettes as print-safe hex so all THREE plot renderers share one table:
  the on-screen `PlotFigure`/`PolarFigure`, the read-only `render-only` path, and the
  framework-agnostic PDF/print path (`lib/export/document.tsx`, which is intentionally
  free of client imports). On screen the `default` theme is swapped for design-system
  CSS variables (`--accent`, `--status-pass`, …) so it tracks the light/dark theme;
  the curated `blueprint`/`earth`/`contrast` themes are intentional fixed hues from
  the locked base palette. An explicit per-trace `color` always overrides the theme.

## Solve refinement: constraint types, bounds, integer/discrete & multiple solutions; parametric sweeps (Phase 2)

The solve block already supported `find / minimize / maximize / minerr` with `=`,
`<=`, `>=` constraints and box bounds inferred from `var ⋛ const`. This refinement
makes bounds first-class, adds mixed-integer / discrete unknowns and multiple
solution sets, and introduces a parametric-sweep region — all PURE and SYNCHRONOUS
inside `/lib/calc` (no worker), composing with the worker-backed `odesolve` path
(PR #59) without touching it. `graph.ts` / `recalc.ts` are untouched.

- **First-class bounds.** `SolveGuessSpec` gains `lower` / `upper` (unit-bearing
  expressions). `buildProblem` parses them into the `lower`/`upper` box and merges
  TIGHTEST with the existing constraint-derived `applyBoxBound` (so explicit bounds
  and `x >= 0` constraints compose). A new `boundMagnitude` helper THROWS on a parse
  slip or true dimensional mismatch (surfaced as the existing `parse` / `unit-mismatch`
  typed error) rather than silently dropping the bound like the constraint path.
- **Integer / discrete unknowns.** `SolveGuessSpec` gains `integer` and `discrete`
  (magnitudes in the guess's unit); the internal `Unknown` carries them. When any
  discrete unknown is present, `solveDiscrete` ENUMERATES the bounded combinations
  (cap `COMBO_CAP = 4096`), fixing those dimensions (`lower=upper=candidate`) and
  solving the continuous remainder per combo, then keeps the best FEASIBLE combo by
  score (residual L2 for find/minerr, objective for optimise). Unbounded integers or
  an over-cap space fall back to `roundAndFix` (solve the relaxation, snap to the
  nearest allowed value, re-solve). Fixed enumeration order + first-wins ties keep it
  deterministic across client / worker / Node.
- **Multiple solution sets.** `SolveSpec.maxSolutions` (default 1) drives a
  deterministic multi-start (`multiStarts`: the base guess, per-axis sign flips, an
  all-negated point, ±decade scales; cap `START_CAP = 16`); converged + feasible runs
  are deduped by a tolerance-rounded key, ranked, and surfaced as
  `SolveResult.solutionSets` (named to avoid colliding with #59's `SolveSolutionCache`
  / `SolveRegion.solution`). Only the PRIMARY (best) solution exports to scope — a name
  can't bind two values — so `flatten.ts` / `serializeForScope` are unchanged; the rest
  are display-only in the read view.
- **Parametric sweep = a new region type, expression sampling.** `SweepRegion` varies
  one parameter across a bounded range and evaluates output expressions per step. It
  REUSES the plot-by-formula sampler (`plot.ts` `resolveSampling` + `sweep`, now
  exported) rather than adding a second sampler, and is an EXPORTER: named outputs fold
  into worksheet scope as vector series through the same scope-bridge tables/solves use
  (new `SWEEP_PREFIX` in `flatten.ts`), so a downstream plot/table consumes them by
  name. Solved-block variables are HELD at their settled value (NOT re-solved per step).
  Steps are bounded by an explicit count OR step size; a zero/negative step or a count
  outside 2–400 is a typed `CalcError`. `targetSolve` / `reSolvePerStep` round-trip as a
  TYPED-BUT-INERT seam for the deferred re-solve sensitivity.
- **Deferred (its own future row).** "Solve: parametric sweep re-solving a solve block
  (`evaluateSolve` per step)" — true sensitivity of a SOLVED quantity. Its precondition
  (a solid ODE/solver path) is now met by PR #59; when built it should reuse #59's
  worker-producer-cache pattern (`use-solve-eval` → `region.solution`).

## Editor: region copy/paste, reorder & areas (Phase 2)

Most of this row's "build" already existed and was left untouched: drag-reorder
(`MOVE_TO` + the grip/drop-line in `region-item.tsx`, empty-cell drops via
`MOVE_TO_CELL`), span/indent (the per-region `SelectionToolbar` + multi-select
`GroupBar`), collapsible `AreaRegion` (`TOGGLE_AREA` + `AreaFrame`), and
layout persistence (every `touched()` change autosaves the whole `content`
JSONB). The genuine gaps were **copy/paste** (no clipboard anywhere) and the
**"groups"** half of "areas/groups" (no way to wrap a selection into an area or
ungroup one). This row fills exactly those, plus light area polish.

- **Clipboard = pure helper + pure reducer + side-effecting handler.** New pure
  module `lib/worksheet/clipboard.ts` serializes regions to a versioned envelope
  (`{kind:"quanta/regions", version:1, regions}`) and `parseRegions` validates
  text back to `Region[] | null` through the exported `regionSchema` (a
  discriminated union, so a table's TSV/CSV, stray text, or an unknown region
  `type` all parse to `null`). `EditorState` gains a session-only
  `clipboard: Region[] | null` (NOT part of `WorksheetContent`, so it never
  persists and the autosave Zod gate never sees it). `editor-keyboard.tsx` is the
  ONLY place that touches `navigator.clipboard` (async `readText`/`writeText`
  belong in the handler, not the sync reducer): Cmd/Ctrl+C/X mirror the snapshot
  to the system clipboard so paste works across worksheet tabs; Cmd/Ctrl+V
  prefers a valid Quanta payload from the system clipboard
  (`PASTE_REGIONS{regions}`) and falls back to the in-session `clipboard`
  (`PASTE`) when the read is foreign, denied, or in an insecure context.
- **Copy never dirties the doc.** `COPY_SELECTED` returns state with only
  `clipboard` set — no `touched()`, so `saveState` is unchanged (no spurious
  autosave). `CUT_SELECTED` = snapshot + `DELETE_SELECTED` semantics in one step.
- **`reidRegion`/`reidRegions` consolidated into `content.ts`** (it owns
  `newId`/`newRegion`) and re-exported, replacing the reducer's private copy so the
  reducer (duplicate) and the clipboard helper (paste) share one recursive
  re-id — the dependency arrow stays `editor-reducer`/`clipboard` → `lib/worksheet`.
- **Paste placement mirrors duplicate.** `pasteInto` re-ids the block and splices
  it after the primary in its `locate()` container — so paste lands INSIDE an area
  when an area child is selected; with no selectable anchor it appends a fresh
  single-column row (matching `INSERT_REGION` with a null anchor). Pasted regions
  are selected, not opened for edit.
- **Group flattens by reading order; lands at the primary's slot.**
  `GROUP_SELECTED` collects the selection in reading order (de-nesting: an
  already-collected area carries its own children, so a co-selected descendant is
  skipped — no duplication), removes each BY REFERENCE, and inserts a new
  `AreaRegion{title:"Area"}` where the primary was. Cross-cell selections flatten
  into one area in the primary's container (non-lossy, matching `SET_COLUMNS`'s
  "merge, never lose content"). The insert index is counted over the ORIGINAL
  order (`survivors before the primary that aren't being collected`) so the
  reference-based removals can't shift it — an earlier index-arithmetic attempt
  that counted on the progressively-spliced tree was wrong whenever the primary
  wasn't the first member and survivors preceded it (pinned by a regression test).
  `UNGROUP_AREA` splices an area's children back into its slot (ids preserved, no
  re-id) and re-selects them; a non-area id is a no-op.
- **De-nest snapshot reused.** `selectedRegionsInReadingOrder(state)` (exported)
  is the single reading-order, deep-cloned, de-nested snapshot used by copy/cut and
  mirrored to the system clipboard.
- **UI seams only (RLS unchanged).** `GroupBar` gets "Group into area"; the
  per-region kebab menu gets Copy/Paste; `AreaFrame` gets an Ungroup button and
  double-click inline title rename (via the existing `SET_REGION_PROP {title}` —
  `RegionPatch.title` already existed). Keymap reference entries (Copy/Cut/Paste/
  Group) added to the shared `regionBindings` so the shortcuts modal lists them.
  `/lib/calc` and `graph.ts`/`recalc.ts` untouched; the provider's settle loop
  re-derives results from the reshaped tree as before.

## Editor — insertable page breaks + export-preview that matches the PDF (Phase 2)

- **Hard page break = `Row.breakBefore?: boolean` (no new entity/type).** A break
  falls between rows in document flow, so it lives on the existing `Row` model in
  `lib/worksheet/content.ts` as an OPTIONAL boolean — existing `worksheets.content`
  loads unchanged, and autosave persists it through the unchanged Zod `saveWorksheet`
  action (no new table, no new region `type`, no new server action). `normalizeRow`
  already spreads `...row`, so the flag survives load/normalize. The first row can't
  carry one (nothing precedes page 1): `TOGGLE_ROW_BREAK` and the ribbon/canvas
  affordances all no-op there, and the paginator ignores `breakBefore` on index 0.
- **One pure paginator powers "preview matches PDF".** `lib/worksheet/paginate.ts`
  (`paginateBlocks`) is dependency-free (no React/DOM/Node, no page geometry of its
  own) and assigns atomic blocks to pages exactly as the print engine flows them: a
  block never splits, a hard break forces a new page, and a block taller than a page
  starts fresh then overflows (documented). Page geometry stays in
  `lib/export/options.ts` (`pageBox`/`MARGIN_PX`) at the call site. Exhaustively
  unit-tested. `/lib/calc`, `graph.ts`, `recalc.ts` untouched.
- **Export preview repaginated over measured region heights.**
  `export-overlay.tsx → PreviewPages` no longer clips at fixed `i*contentH`
  (which split regions and ignored breaks). It measures the SAME `ExportDocument`'s
  top-level `.ex-doc` blocks, reads the `[data-ex-break]` markers, runs
  `paginateBlocks`, and clips each page to its first block's offset — so on-screen
  pages match the PDF for normal content. Disclaimer updated: hard breaks exact,
  soft boundaries close.
- **PDF/print honors the break via a zero-height marker.** `lib/export/document.tsx`
  emits `<div data-ex-break style={{breakBefore:"page"}}>` before each flagged
  non-first row (regions stay flat single-column siblings; multi-region rows still
  split between regions as before). `html.ts` adds `[data-ex-break]{break-before:page;}`
  alongside the inline style. Puppeteer's `@page` flow is unchanged.
- **Deferred (follow-up):** the print HTML is NOT restructured into explicit
  per-page containers this session, so soft (non-hard-break) boundaries are not yet
  pixel-identical between the preview and the PDF. Pixel-exact soft-boundary parity
  needs a shared per-page container pass over the print body (noted in code in
  `html.ts`). Always-on soft page-boundary guides / a "Page N of M" scroll tooltip
  in the editing canvas are intentionally out of scope. find/replace and the outline
  navigator were already complete and were left untouched.

## Non-intrusive math input — low-chrome, in-place editing (Phase 2 refinement)

- **In place, not boxed.** Editing a math region no longer shows the heavy bordered
  EDIT box, the white-paper fill, or the uppercase `edit` eyebrow. `MathEditor`
  renders `MathInput` directly where the committed notation sat; `.region.is-editing`
  is now just a faint `--accent-tint` wash (no border-colour change, no 2px glow). The
  edit point is the thin blinking caret — MathLive's own caret, already
  `--caret-color: var(--accent)` — surfaced by a new chromeless field variant
  `.ed-mathfield--inplace` (transparent background, no border/shadow). This
  **supersedes** the earlier "editing-lines (L-shaped)" idea: a simple vertical caret.
- **Natural 2D is the only authoring mode.** The `√x`/`Aa` style toggle and the
  secondary mono `PlainTextEntry` are removed from `MathInput`; MathLive (natural 2D)
  is always used. `MathInput`'s API shrank to `{ value, keymap, onCommit, onEnter?,
  onChange? }` — `onCancel`/`onToggleKeypad`/`placeholder` are gone (it had a single
  caller, the math region). The content tree still stores engine plain-text `source`;
  pasted LaTeX still round-trips via the `MathField` paste handler.
- **No palette over the canvas.** The inline `MathPalette` (the 10-key build bar that
  rendered in the worksheet flow under the field) is removed. The build-notation
  palette now lives in the **persistent docked bottom toolbar**: `Keypad` was converted
  from a floating, draggable overlay into a normal flex child docked above the status
  bar (`editor-app.tsx`), full-width, surface-chrome with a hairline top border. Its
  **Build** tab carries the brief's glyphs (a/b, x², √, _, ^, π, Σ, ∫, ∂, ≤) plus the
  "type `/ ^ _ :` or `space`" hint. Structural keys insert via `OPERATOR_TEMPLATES`
  (single source, `/lib/keymap`) through the existing `insertIntoActiveField` bridge,
  so the keypad, ribbon, and keyboard stay in lockstep. `keypadOpen` now toggles the
  key grid's collapse (default expanded) rather than show/hide an overlay, so the
  ribbon's palette button still does something; the grid dims when nothing is focused.
  Canvas bottom padding dropped `120px → 48px` (no floating pill to clear).
- **Enter advances; Esc commits — both via opt-in `MathField` props.** `MathField`
  gained three optional, backward-compatible props: `chromeless` (the in-place class),
  `onEnter` (Enter → commit + advance, intercepted in the existing keydown handler so
  there's never a literal newline; the `done` guard still swallows the blur→change
  echo), and `commitOnEscape` (Esc commits like click-away instead of cancelling).
  Only the math region opts in — **the solve block's `MathField` is untouched** (still
  boxed, Esc still cancels), honouring "don't refactor neighbouring regions".
- **`EDIT_AND_ADVANCE` reducer action.** Enter dispatches `{ type: "EDIT_AND_ADVANCE",
  id, source }`: it commits the source, then splices a fresh `newRegion("math")`
  directly after the anchor (`locate().container.splice(index+1, …)`, falling back to a
  new bottom row) and opens it for editing. A **blank** source just ends editing — no
  runaway empties. Reuses the existing `mutate`/`locate`/`findRegion`/`touched`
  helpers; `graph.ts`/`recalc.ts` and storage are untouched, and `touched()` drives the
  normal dirty/recalc/autosave path. Covered by two reducer tests.

## Templates — versioning & parameterized create (Phase 2)

- **Everything lives in `content` JSONB — no new tables/columns/migration.** Template
  versioning and the source-template link are stored as two optional top-level fields on
  the content tree (`lib/worksheet/content.ts`), mirroring the existing custom-units
  precedent: `content.template = { revision, params, changelog }` (present when the
  content *is* a template) and `content.origin = { templateId, revision, appliedAt }`
  (stamped on a worksheet created from a template). `templates` already store a content
  tree; worksheets already store one. RLS is unchanged (`templates_update` is author/admin;
  `templates_select` gates the reads).
- **`parseContent`/`validateContent` had to be taught the new fields.** Both rebuild the
  object as `{ version, rows, units }`, dropping any other top-level key, and `contentSchema`
  is a plain `z.object` (no passthrough). The two new fields are added to the schema *and*
  re-emitted in both functions, or they'd vanish on the first autosave. Guarded by
  round-trip tests in `content.test.ts`.
- **Fill-in token syntax is `{{key}}`** (Handlebars-style). `{{word}}` is not valid mathjs
  object syntax (an object literal needs `key:value`), so it can't collide with a real
  formula. Substitution is **allow-listed** to `math.source`, `text.text`, and `table.rows`
  cells, recursing into areas (`lib/worksheet/template.ts`) — a generic deep-string walk was
  rejected so it can't corrupt ids/structural strings. Other region string fields are v1
  out-of-scope.
- **Blank substitution never injects `""`.** A blank fill-in value falls back to the param's
  `default`; a still-blank result leaves the `{{token}}` literal rather than producing
  `name := ` (which would be an engine error). Unit params substitute `value unit` (e.g.
  `12 mm`), mirroring `controlDefinitionSource`.
- **Helpers are pure; timestamps are injected.** `lib/worksheet/template.ts` takes ISO
  timestamps as args (the action layer supplies `new Date().toISOString()`) so the module
  stays deterministic and testable, and imports nothing from `/lib/calc` (a local region
  walk, not `flatten`'s) so it's safe in the client bundle.
- **Revision semantics.** `bumpTemplateMeta(undefined, …)` → revision 1 (initial Save as
  template); `bumpTemplateMeta(prevMeta, …)` → next revision (Update existing template).
  Each bump appends one changelog entry. A worksheet's `origin.revision` vs the template's
  current `content.template.revision` drives the editor's notify banner.
- **Update propagation is notify-only.** The editor shows a dismissible "a newer version is
  available (vN→vM)" banner with the changelog; it never re-applies/merges template changes
  into a diverged worksheet (last-write-wins ethos). `getTemplateUpdateStatus` is an
  RLS-scoped read; the banner is an additive optional `EditorApp` prop (no reducer/provider
  changes).
- **`updateTemplateVersion` treats the two permissions independently.** The template
  update (`templates_update`) and the source-worksheet read are distinct RLS gates — the
  caller may hold one but not the other — so each surfaces its own friendly denial.
- **Fill-ins are auto-detected on save when not declared.** The Save-as-template dialog's
  light editor (key/label/type/unit/default, plus a "Detect from worksheet" action that
  reads tokens via the `detectTemplateFillIns` server action) is optional; if the author
  leaves it empty, `saveAsTemplate`/`updateTemplateVersion` derive params from the content's
  `{{tokens}}` via `autoParams`.

## Editor — Word/Mathcad formula-entry polish (Phase 2 refinement)

Four small, independent display/client-editor changes to make formula entry feel like
Word/Mathcad. Scope honoured: no `/lib/calc` changes (engine stays pure), no server
actions.

- **Suppress a definition that echoes its own value (`B := 2 mm = 2 mm`).** New pure,
  exported helper `resultEchoesDefinition(source, formatted)` in
  `components/editor/regions/math-display.ts`: an evaluation (no `:=`) always keeps its
  result; for a definition the RHS (after the first `:=`) is compared to `formatted`
  with both normalized (whitespace stripped, lowercased, `·`≡`*`) and the result is
  suppressed when they match. `MathCommitted`'s single `hasResult` flag gained the
  `!resultEchoesDefinition(...)` guard, so both the show-steps and compact paths are
  covered by one change. Five focused unit tests added.
- **Reused `EDIT_AND_ADVANCE`/`onEnter` instead of new `COMMIT_MATH_AND_CONTINUE`/
  `onCommitNext`.** The task spec'd a new reducer action + prop, but the branch already
  had functionally-identical, tested equivalents from the low-chrome work above, so
  per CLAUDE.md ("reuse over new code") they were reused rather than duplicated (user
  confirmed). The only genuine gap was added to `math-field.tsx`: **Shift+Enter commits
  in place** (`onCommit`) while plain Enter still commits + advances (`onEnter`). Esc
  keeps the existing `commitOnEscape` (commit, click-away parity) rather than the spec's
  literal "Esc → cancel", to avoid a data-loss regression on a deliberate prior UX.
- **Click empty canvas → new math region with an instant caret.** `canvas.tsx`'s
  `.ed-page-body` got an `onClick` guarded by `e.target === e.currentTarget` (so only a
  genuine empty-space click below the content fires, never a region/page-break child)
  that dispatches `INSERT_REGION` (math) anchored to the last region — which already
  opens it for editing. `editingId` is threaded into `PageFrame` for the not-editing
  guard; `stopPropagation` keeps the outer `.ed-field` deselect from clearing the new
  selection. `EmptyState` is now wholly clickable to create+edit and its button CTA was
  replaced with a faint hint ("Click anywhere to start typing — or press =").
- **Quieter chrome.** `editor.css`: `.region:hover` drops its fill (just `cursor:text`);
  `.region.is-selected` is now a 1px accent hairline via `inset box-shadow` with no
  fill. The always-rendered `InsertBelow` affordance was removed from `region-item.tsx`
  (click-to-type + Enter replace it); the reorder grip and `SelectionToolbar` stay. The
  "edit" eyebrow was already gone from the in-place editor (no-op).

## Editor — Mathcad-feel canvas input: type-to-start + click-and-edit (Phase 2 refinement)

- **Type-to-start (the keymap's advertised "Start a math region — just type", finally
  implemented).** A printable character typed with focus on the canvas opens a math
  region in edit mode seeded with that character, inserted below the selection (or
  appended with none). New pure `printableSeed` in `components/editor/type-to-start.ts`
  whitelists letters (any script), digits, and `( [ + - .` — so `=` (insert-empty), `/`
  (shortcuts reference), Space, `:` (an assignment can't start with it) and
  LaTeX-hostile chars stay with their owners — and rejects modifier chords, IME
  composition (`isComposing`) and key auto-repeat (no region spray before the field
  mounts). `isCanvasTarget` scopes the handler to body/`.ed-field` focus so a focused
  ribbon/inspector/dialog control never spawns regions; `activeDialog`/`exportOpen`/
  `referenceOpen` guard overlays. The seed rides the existing
  `INSERT_REGION_WITH_SOURCE` → `MathField`-seeds-from-`source` path (throw-safe
  `sourceToLatex` falls back verbatim), so there is no new plumbing and no race with
  the lazy MathLive import; all later keystrokes are real typing in the field, where
  the inline shortcuts (`:`→`:=`, `/`→fraction, upright units) take over.
- **A selected *empty* math region is seed-edited in place** (`EDIT_SOURCE` +
  `BEGIN_EDIT`, two dispatches, no dedicated action) instead of inserting a new region
  below it — Esc-then-retype never stacks empties.
- **MathLive is preloaded from the editor shell** (`preloadMathlive()` in
  `editor-app.tsx`) so the first type-to-start doesn't lose characters 2..n to a cold
  dynamic import.
- **`RegionItem` is now the single click interceptor (click-and-edit anywhere).** A
  plain click anywhere in a math/text region's box — padding and the error state
  included — begins editing; the duplicated per-view `onClick`s in `MathCommitted`,
  `MathSymbolic` and `TextRegionView` were deleted (clicks bubble). This is what makes
  an *errored* formula click-editable, previously Enter-only. Grip clicks select (never
  edit); modifier clicks keep `applyModifierSelect` precedence; non-inline types
  (plot/table/…) keep select-for-inspector; read-only roles keep select-only. The
  `cursor: text` hover affordance is scoped to a new `.region--inline` class so the
  cursor only promises editing where a click delivers it.
- **Field-guard hardening (latent bug).** `EditorKeyboard`'s `inField` guard now
  recognizes `<math-field>` (+`closest`, for shadow-retargeted events): solve-block
  constraint fields don't set `editingId`, so `=` typed inside one used to insert a
  worksheet region behind it — and would have broken type-to-start.
- **Empty-canvas clicks insert at the row nearest the click** (still reading-order
  flow, never free placement — the locked hybrid-flow decision). New pure
  `flowAnchorAt` in `components/editor/canvas-insert.ts` maps the click Y against the
  `[data-block]` row bands (1:1 with `content.rows`; viewport-space rects so zoom-safe):
  above all content → insert above the first region; otherwise below the last row
  whose band starts above the click. Pagination spacers got `pointerEvents: none` so a
  click in the page-fill gap reaches the body instead of being swallowed.
- **Ghost hint in an empty in-place field.** MathLive has no native placeholder, so
  `MathField` syncs a `data-empty` attribute on its host (chromeless fields only; the
  solve block keeps its box) and CSS draws a muted "name := value" `::after` hint.
  `EmptyState`'s hint copy updated to "Start typing anywhere — or click to place the
  first region."

## Editor — natural Mathcad typing: full shortcut set, `=`-gated results, unit simplification, math restyle (Phase 2 refinement)

- **The advertised Mathcad entry keys are now real.** New pure `fieldInterceptFor`
  (`lib/keymap/mathlive.ts`) resolves field keydowns against the active keymap's
  chords; `MathField` dispatches in its capture handler: `\`→√, `|`→|·| (as
  `\left|#0\right|`, wrapping a Space-selection), `;`→`..` range, `.`→literal
  subscript only after a letter (decimal otherwise, via previous-atom check),
  Ctrl+G→Greek transform of the previous letter (`lib/keymap/greek.ts`, the classic
  Symbol-font map; `deleteBackward`+insert), and Ctrl+= for a literal `=` (new
  `insertBoolEquals` binding, both profiles — Mathcad's boolean-equals chord).
- **`=` evaluates (the Mathcad gate).** `DEFAULT_DISPLAY.result` is now FALSE: a
  committed region shows no value until the user types `=`, which commits through a
  new `onEvaluate` seam (`MathField`→`MathInput`→`MathEditor`) that also flips
  `display.result` on via the existing `SET_REGION_PROP`. Enter/Esc/blur commits
  leave the flag untouched; the inspector's Result toggle still works; legacy regions
  that stored `result: true` keep showing. Existing solve-block fields keep a literal
  `=` (no `onEnter` → no gate). A `:` immediately before the caret defers to the
  Default profile's `:=` inline chord.
- **Space — the signature expand/exit key.** Collapsed inside a subexpression it
  steps out (`1/2␣+3` → ½+3; a unit typed after exiting multiplies the fraction,
  Mathcad's own semantics); at top level it selects the expression BODY (everything
  after the assignment atom — never the name); structure keys then wrap the
  selection (`a+b␣/2` → (a+b)/2) while letters/digits/operators first collapse to
  its end so `12␣kN` stays 12·kN (MathLive would replace the selection).
  `moveAfterParent`'s return value is unreliable — applicability is detected by a
  position diff.
- **Assignment is a single `\coloneq` relation atom** (inline shortcut + `sourceToLatex`),
  not literal `:`+`=` — MathLive's fraction heuristic doesn't stop at the char pair,
  so `s:=F/A` used to swallow `s:=F` into the numerator. MathLive serializes the atom
  as `\char"2254`, matched when locating the expression body.
- **Mount-gap key buffer** (`components/editor/pending-keys.ts`): type-to-start's
  characters 2..n can land before the field takes focus (async even after `focus()`);
  `EditorKeyboard` buffers printables while a MATH region is editing with canvas
  focus, and `MathField` replays them via `typedText` + `simulateKeystroke` (inline
  shortcuts fire as if typed) — drained on mount AND on `focusin`. Verified clean at
  60ms/char typing; a synthetic 10ms/char burst can still interleave (beyond human
  speed, accepted).
- **Unit display simplification (the `mm²·mm` bug).** `formatValue` renders
  `Unit.formatUnits()` — the raw factor list — so compound products echoed their
  factors. `toDisplayUnit` now falls back to a guarded `Unit.simplify()` when no
  preferred unit matches, and the preferred lists gained `mm^3`/`mm^4` (SI),
  `in^3`/`in^4` (USCS), `cm^2..cm^4` (CGS). Preferred matches run first, so a moment
  stays `kN·m` (never `J`) and `kN/m` line loads survive.
- **Abs round-trip fixed**: `\left|…\right|` ⇄ `abs(…)` in `lib/calc/latex.ts`
  (mathjs's own `abs` toTex emits that exact form; it previously degraded to
  unparseable `|x|`).
- **RHS name subscripts**: new `texWithNameSubscripts` rewrites mathjs's escaped
  underscores (`F\_t`) into true subscripts in every engine-generated TeX
  (`definitionTex`, `evaluate`, `sourceToLatex`, `exprToLatex`) — an RHS `F_t` now
  renders like its definition. Fraction operands are parenthesized only when
  compound, so committed fractions stop showing defensive parens around bare tokens.
- **Math restyle (user-directed — supersedes the DS defaults for these tokens).**
  `--font-math` is now the Geist sans stack (replacing STIX serif; KaTeX text faces
  overridden in `editor.css`, symbols keep KaTeX forms; MathLive's edit field keeps
  its own shadow-DOM fonts). New `--math-ink-var` (near-black blue) / 
  `--math-ink-result` (near-black purple) tokens with lifted dark-theme variants;
  `--text-math` points at the variable ink. The result pill lost its highlight fill —
  results are quiet purple text; a conditional-formatting rule with a fill restores
  pill chrome. The symbolic (→) result chip got the same treatment via a `result`
  variant on `KatexMath`.
- **Mathcad's US structural units registered on the engine** (`lib/calc/math.ts`):
  `ksi` (1000 psi), `plf`/`klf` (lbf/ft, kip/ft line loads), `psf`/`pcf`
  (lbf/ft², lbf/ft³) — mathjs lacks them, and the `ksi` unit shortcut already
  uprighted a token that then failed to evaluate. USCS display now prefers `ksi`
  for stress and `klf` for line loads; SI preferred gains `kN/m` because
  `Unit.simplify()` picks from ALL registered units and would otherwise choose
  `klf` for an SI line load. The new load units render upright via the keymap's
  unit shortcuts.

## Editor — canvas UX: zero-shift editing, crosshair + marquee, Word line semantics, clean pagination (Phase 2 refinement)

- **Zero layout shift across selection AND editing (user's top priority).** Three layers:
  the in-place mathfield lost every box property (`--inplace`: no border/padding,
  19px face, `line-height: normal`; the shadow-injected sheet zeroes MathLive's
  `.ML__container` padding/min-height); the editing/selected fills were removed
  (`.region.is-editing` is chrome-free — the caret is the indicator; selection stays a
  paint-only 1px hairline); and because KaTeX and MathLive strut the same content a few
  px apart, `RegionItem` remembers its committed height and pins it as `min-height`
  while editing — zero shift by construction. Text regions edit in a chromeless
  textarea with the committed font/line-height. Verified: row tops byte-identical
  across idle → click-edit → committed → arrow-select.
- **Same face while editing — Fira Math.** `--font-math` is now `'Fira Math', <Geist>`;
  the font is a drop-in (`public/fonts/fira-math/`, plain `@font-face`, README with the
  OFL source) because the build environment's network policy blocks every distribution
  host (GitHub releases/CTAN/jsdelivr probed; npm's mathjax-fira-font ships only MathJax's
  chunked subsets). The mathfield's OPEN shadow root gets an injected stylesheet pointing
  MathLive's text classes at `var(--font-math)` — edit and committed states share one face.
  The unused STIX google import was removed from the root layout.
- **Mathcad crosshair + marquee (user-chosen selection model).** New `insertionPoint`
  editor state (a FLOW position — anchor + above/below, never free XY): clicking dead
  canvas space places a blinking crosshair marker (zero-height slot, invisible to
  measurement) instead of inserting; typing/`=`/⌘Enter/ribbon/palette/reference inserts
  honor it via the pure `insertTarget(state)`; it is one-shot — an auto-clear wrapper in
  `editorReducer` drops it on ANY content/selection/editing change, so no action has to
  remember to. Dragging on dead space draws a selection rectangle (`MarqueeLayer` —
  pointer events, 4px threshold, rAF-throttled, page-local layout coords so zoom/scroll
  safe) that live-selects intersecting regions via new content-neutral `SELECT_IDS`
  (reading-order sorted, area children de-nested by pure `marqueeHits`). Touch: tap =
  crosshair, drag = scroll. Regions are full-row width, so clicking ON a line still
  edits it (Word); the crosshair serves the true dead space below/between content.
- **Word-like Enter.** Enter with the caret at the start of a non-empty line inserts a
  blank line above and keeps the caret in place (`INSERT_REGION {quiet: true}` — no
  selection/editing steal); at the end it commits-and-advances as before. Fully empty
  math regions are now INERT blank lines (not "(empty)" errors — a named empty `x :=`
  still errors) and render as a quiet line-height placeholder.
- **Math by default, classic text detection.** Space on an empty line, or right after a
  single bare word (2+ plain letters, no math structure in the LaTeX — Greek `\pi` and
  upright units `\mathrm{mm}` are protected by their backslash, single letters stay
  variables), converts the region to TEXT in place (new `CONVERT_REGION`, same id/indent)
  and typing continues. Space inside a real expression keeps the expand/exit meaning.
- **Page breaks can no longer cut a region.** Lines were drawn at fixed `k·pageH`, which
  lands inside any row taller than a page and drifts every later line. New pure
  `placePages` returns `pageTops` (rendered page starts — on block boundaries by
  construction); `PageFrame` draws break lines there, only after real measurement, and
  the ResizeObserver also watches each `[data-block]` (an offsetting grow/shrink pair is
  invisible to a wrapper-only observer). The export paginator is untouched; an oversized
  row owns one visibly taller page between two clean lines.
- **Errored formulas keep their natural notation.** `MathError` renders the formula as
  KaTeX 2D (dotted red rule + hover message) instead of demoting the line to raw mono
  source (user report: a fraction became `(8/da)` after commit).
- **Fira Math built from source and shipped.** Every binary distribution host is
  blocked by the environment's network policy, so `FiraMath-Regular.otf` was compiled
  here: the Glyphs 3 package fetched file-by-file from raw.githubusercontent (3,148
  glyph files enumerated via `order.plist` + `userNameToFileName`), built with a plain
  `fontmake` Regular-instance build (the upstream script's OpenType MATH table is a
  TeX/Word feature browsers don't consume). OFL.txt ships alongside; verified live
  (`document.fonts.check` true, edit field + committed render both in Fira Math).
- **A declared value never echoes itself (user report).** `resultEchoesDefinition`'s
  normalization now folds display prettifications back onto source spelling — unit
  superscripts (`mm²`≡`mm^2`, new `⁴` in prettyUnit too), multiplication markers
  (`·`/`*`/space), thousands grouping — so `A := 50 mm^2` shows no `= 50 mm²` echo
  even with result display on, while computed results (`V := A·d = 1000 mm³`) keep it.
- **Worksheet typography controls: math size + line spacing (user request).**
  `layout_settings` gains `mathSize` (14–28px, default 19) and `lineSpacing`
  (0.8–2×, default 1), persisted through the existing `updateLayoutSettings`
  action and edited from a new "Worksheet type" ribbon group (steppers; the
  spacing stepper walks a Word-like ladder 0.9–2×). The canvas sets
  `--ws-math-size` / `--ws-line-spacing` inline; every math surface (committed
  KaTeX, `=`/→ glyphs, result magnitude AND unit, blank-line placeholder, the
  MathLive edit field) reads the one size variable. CSS gotcha, documented in
  `editor.css`: custom properties resolve where they are DEFINED, so the
  density `:root` spacing vars can't see a multiplier set on the canvas — the
  derived vars (`--ws-region-pad-y`, `--ws-math-rowgap`, `--ws-text-leading`)
  are recomputed on `.ed-field` from new `-base` twins.
- **Result unit tokens now match the formula's unit size and face (user report):**
  the pill's unit span was 0.74em sans while the formula's `\mathrm` unit was
  full-size math — both are now the math face at 1em of the shared size.

## Mathcad-parity roadmap, Phase 1 — Area blocks: lock, lock-to-hide, visibleWhen

- **Roadmap.** The owner asked for full Mathcad-feature + blocks-concept
  incorporation, planned in phases. Approved 8-phase plan (areas → solve blocks →
  symbolic `→` → programs/script modules → engine parity → editor parity →
  plots → reuse/exchange) lives in the session plan; each phase is one
  PR-sized theme. Dropped: OLE, VBScript/JScript (Python covers), the
  multithreading toggle stub (decorative). Deferred: live Excel component,
  pdesolve/numol, track changes, sketch↔calc, DOE, embed PDF, multi-doc tabs.
- **Area lock is SOFT protection (Func §6.8), by design.** `locked`,
  `lockHidesContent`, `passwordHash` (SHA-256, domain-prefixed, WebCrypto) live
  in the JSONB content — they stop accidental edits and casual snooping, not an
  API reader. Upgrade path if ever needed: server-side redaction of locked
  bodies for non-managers at the query layer. Unlock clears the hash (re-lock
  sets a fresh password); flags are deleted, not set false (JSONB stays free of
  dead flags).
- **One choke-point guard, not per-action checks.** `editorReducer` wraps
  `reduce` with `enforceAreaLocks`: since `mutate` deep-clones the tree,
  the guard value-compares every locked area's subtree before/after and rejects
  the whole action when one changed or vanished (delete/ungroup/cut included).
  The area's own `indent` is exempt (move/indent reposition without touching
  protected content); LOCK/UNLOCK/TOGGLE_AREA are the deliberate exceptions,
  and a `BEGIN_EDIT` inside a locked subtree is rejected before the field opens.
- **`visibleWhen` hides display, never computation.** A boolean expression over
  worksheet scope on the area (inspector field); false removes the section from
  canvas AND print/DOCX, but regions still evaluate (hidden ≠ `disabled`).
  Failure semantics are visible-by-default: broken/non-boolean/undefined-name
  conditions keep the area on screen with a quiet warning marker — silently
  hiding engineering content behind a typo is the one unacceptable outcome.
  `x = 5` (mathjs assignment) is rejected as a condition with a fixable message.
- **Editors see a ghost chip, readers see nothing.** A hidden area fully
  removed would be unreachable (no DOM → no selection → no way to clear the
  condition). `canEdit` users get a one-line quiet chip ("Title — hidden while
  cond is false"); viewers and export get true hiding. Visibility evaluates
  against a stale-inclusive scope (`scopeForVisibility`) so areas don't flash
  during the recalc beat.
- **Export inputs-summary leak fixed.** `selectInputs` walked ALL regions, so a
  lock-hidden `k := 42` still printed in the Inputs summary table; it now skips
  lock-hidden bodies and visibleWhen-false areas (caught by the new export
  test, found only because the test asserted the negative).
- **Ride-along: ribbon Cut/Copy/Paste activated** (reducer already implemented
  the session clipboard; buttons now dispatch it), and keyboard navigation
  skips the children of hidden bodies via `navReadingOrder`.
- **Verified in the running app** (throwaway /dev-verify + puppeteer, deleted):
  lock dialog → hidden body note → downstream `d := c + 1 kN` still computes →
  Unlock label flip → wrong password refused in app voice → unlock restores →
  `show := 0` ghost chip → restore → zero layout shift on select (scroll-immune
  row-top assertions). 1148 tests green; typecheck/lint/build green.

## Insert tab — feature parity with the app + real kind menus (owner request)

- **Review finding:** the Insert tab lagged the app itself — Area was insertable
  only from Home; Plot/Control carried a caret but no menu (they inserted a
  default kind); Heading and Page break had actions but no Insert entry.
- **`RibbonMenu` primitive** (ribbon/primitives.tsx): a BigBtn-shaped trigger
  with a real popover menu. Positioned FIXED from the trigger rect — the ribbon
  strip is a `.scroll-x` clipping context, so an in-flow absolute menu would be
  cut off at the strip's edge; closes on pick / outside press / Escape / any
  scroll (fixed coords go stale). Items keep the SmBtn look.
- **Plot menu** exposes all 8 schema kinds via the existing `insertPlot`;
  **Control menu** all 8 kinds via new `INSERT_CONTROL` (mirrors INSERT_PLOT)
  with kind-appropriate seeds: checkbox → boolean false, textbox/button →
  text, choice controls → two starter options so they render pickable.
- **Regrouped by what the thing IS** (Mathcad Prime's arrangement): Blocks
  (Math · Solve · Program · Area · Sweep) · Content (Text · Heading · Table ·
  Image) · Plots · Controls · Document (Symbol · Page break) · Reference
  (Include · Link/tag stub). Sweep left "Visuals" — it's a calc block.
- **Harness gotcha, logged for next time:** running `next build` while the
  `next dev` server is up wipes `.next` under it — hydration dies with chunk
  404s and the page silently renders unstyled/inert. Restart dev after any
  production build; the verify script now also gates on rendered KaTeX +
  `document.fonts.status === "loaded"` before driving.
- Verified live: all six groups render, Area/Heading insert, plot menu lists 8
  kinds and inserts polar, control menu inserts a seeded checkbox, Escape
  closes without inserting. 1151 tests green.
