# Built-in Function Audit & Phased Implementation Plan — Quanta vs Mathcad Prime / BlockPad

## Context

Quanta aims to be a Mathcad Prime × BlockPad hybrid. The goal of this task is a feature audit of Quanta's **built-in function library** and **programming facility** against both reference products, followed by a phased implementation plan. Mathcad Prime's programming implementation (structured programs with local assignment, loops, error handling) is notably more robust than Quanta's current state. Breaking changes are acceptable.

## External baseline (verified against PTC docs/marketing + BlockPad site)

### Mathcad Prime — ~400 built-in functions, categories:
- **Trig / Hyperbolic**: sin cos tan cot sec csc + inverses; sinh…; atan2; angle
- **Log/Exp**: exp, ln, log(x,[b])
- **Rounding/Parts**: ceil/floor/round/trunc + unit-aware Ceil/Floor/Round/Trunc; mantissa/exp parts
- **Complex**: Re, Im, arg, conj (bar), csgn, signum
- **Number theory/Combinatorics**: gcd, lcm, mod, combin, permut, factorial(!)
- **Piecewise**: if(), step Φ, Kronecker δ, sign, sinc(?)
- **Bessel & special** (~40): J0 J1 Jn Y0 Y1 Yn I0 I1 In K0 K1 Kn, Ai Bi + derivatives, spherical js ys, scaled variants; erf, erfc, Γ(gamma incl. incomplete), lnGamma, ibeta, Hermite/Laguerre/Legendre/Chebyshev/Jacobi polynomials, fhyper/mhyper
- **Vector/Matrix**: rows cols length last max min, augment stack submatrix, identity diag geninv rank tr, norm1/norm2/norme/normi, eigenvals eigenvecs eigenvec genvals genvecs, svd/svd2, lu qr cholesky, lsolve, matrix, CreateMesh/CreateSpace, Re/Im element-wise, vec2str etc.
- **Sorting/Lookup**: sort csort rsort reverse; lookup hlookup vlookup match
- **Statistics**: mean median mode gmean hmean var Var stdev Stdev cvar corr kurt skew hist histogram
- **Probability distributions**: d/p/q/r × ~17 distributions (norm, unif, t, chisq, F, exp, gamma, beta, binom, nbinom, pois, geom, hypergeom, lnorm, logis, cauchy, weibull) + rnd, cnorm
- **Curve fitting & smoothing (24)**: line slope intercept stderr medfit, linfit genfit expfit lgsfit logfit pwrfit sinfit, regress loess interp, lspline pspline cspline bspline linterp, predict, ksmooth medsmooth supsmooth, localmax/localmin(?)
- **Solving**: root(2/4-arg), polyroots, lsolve; solve blocks: Find, Minerr, Minimize, Maximize, odesolve; ODE: rkfixed Rkadapt Bulstoer Stiffb Stiffr Adams BDF Radau statespace; PDE: numol pdesolve relax multigrid
- **Fourier/Waves**: fft ifft FFT IFFT cfft icfft CFFT ICFFT, wave/iwave (wavelets)
- **Strings**: concat, num2str, str2num, str2vec, vec2str, strlen, search, substr, error(), IsString
- **File access**: READPRN WRITEPRN APPENDPRN, READEXCEL WRITEEXCEL, READFILE, READBMP/WRITEBMP + image channel fns, READWAV/WRITEWAV/GETWAVINFO
- **Type checks/Units**: IsArray IsScalar IsString IsNaN, SIUnitsOf, UnitsOf(?) — unit-stripping helpers
- **Coordinate transforms**: xy2pol pol2xy, cyl2xyz xyz2cyl, sph2xyz xyz2sph
- **DoE (28)**: fullfact fractfact ccd boxbenh(?) doelabel randomize quadeff effects … (Prime "Design of Experiments" category)
- **Finance**: cnper crate cumint cumprn fv fvadj fvc ipmt irr mirr nper npv pmt ppmt pv rate
- **Image processing** category (Prime): read/write + channel ops
- **System vars**: TOL CTOL ORIGIN

### Mathcad Prime — programming palette (the robustness bar)
Program block; **local assignment ←**; **if / else if / also if / else**; **for** (range/vector iteration); **while**; **break**; **continue**; **return**; **try / on error**; nesting to arbitrary depth; recursion; programs are expressions assignable to variables or **function bodies**; full units/matrix/string support inside programs.

### BlockPad
Excel-style function set (Sqrt, Max, Vlookup, text/logic/lookup functions), calculus and numerical solving functions, units intelligence in all formulas, named values, matrices, custom functions saved to libraries, tables/spreadsheet frames with unit-aware cells.

## What Quanta's own specs require (docs audit — done)

- **Canonical category list** (Matrix G4, `docs/quanta-feature-coverage-matrix.md:332-347`): Math & trig · Statistics & probability · Data analysis · Curve fitting & smoothing · Interpolation · Signal & image processing · Differential equations · Solving & optimization · Linear algebra · Lookup & data · String · Date & time · File I/O · DoE · Programming · Engineering (~16 categories).
- **Programming gaps flagged by spec** (Matrix G10): try/on-error ✚, script modules ✚, custom libraries ✚. Loops/conditionals marked done.
- **Shipped reference tree** (`lib/calc/reference/tree.ts:11-37`) has only 9 categories, ~69 entries; missing: data analysis, curve fit/smoothing, interpolation, signal/image, diff-eq, file I/O, DoE.
- **DECISIONS.md**: functions registered via `registerLibraryFunctions` in `lib/calc/functions/index.ts` (UPPERCASE Excel-style names, no TODAY/NOW for determinism); program regions = structured `ProgramStatement[]` tree with assign / if / for / while / return, interpreter in `lib/calc/program.ts`, loop cap 100k; symbolic producer rides autosave; pdesolve/numol still stubbed (tracker TODO).

## Current Quanta state (from code audit)

### Function library (done)
- One shared mathjs instance (`lib/calc/math.ts:19`, `create(all, {})` — full mathjs passthrough, no allow/deny list). Registration order: `registerMatrixFunctions` → `registerIteratorFunctions` → `registerProgramDispatcher` → `registerLibraryFunctions` (`math.ts:35-54`).
- Engine-native families (UPPERCASE Excel-style to avoid shadowing mathjs):
  - **Math** (`functions/math.ts`): ROUNDUP ROUNDDOWN MROUND CEILING FLOOR INT QUOTIENT SUMSQ SUMPRODUCT — unit-aware.
  - **Stats** (`functions/statistical.ts`): COUNT COUNTA COUNTIF SUMIF AVERAGEIF GEOMEAN HARMEAN LARGE SMALL.
  - **Logical** (`functions/logical.ts`): IF IFS SWITCH IFERROR IFNA AND OR NOT XOR (lazy IF-family via rawArgs).
  - **Text** (`functions/text.ts`): LEN LEFT RIGHT MID UPPER LOWER PROPER TRIM SUBSTITUTE FIND SEARCH CONCAT TEXTJOIN REPT VALUE.
  - **Date** (`functions/date.ts`): DATE YEAR MONTH DAY WEEKDAY EDATE EOMONTH DAYS DATEDIF DATEVALUE (serial numbers; no TODAY/NOW by design).
  - **Iterators** (`iterators.ts`): summation, product, integral (Simpson 1000 panels), `__quantaRange` — unit-aware, 100k iteration cap.
  - **Matrix** (`matrix.ts`): eigenvalues, lsolve (overridden to general solve), lusolve; rest via mathjs (det/inv/transpose/identity… unit-aware).
- **Lookups** (`lookups.ts` LOOKUP_FUNCTIONS): Vlookup Hlookup Index Match Interp — **table-cell scope only** (`table.ts:369`), NOT usable in worksheet math regions. `linterp` unimplemented (Interp refuses extrapolation).
- **Solving**: root/polyroots/minimize/odesolve are catalogued in the reference but NOT callable — find/minerr/minimize/maximize/odesolve exist only as solve-block region algorithms (`solve.ts:37`); odesolve/pdesolve/numol via Pyodide worker (`worker/python/numeric.ts`), pdesolve/numol stubbed.
- **CAS**: simplify/factor/expand/solve/diff/integrate/substitute/limit/series/dsolve/gradient/assume are symbolic-region routers to SymPy worker only (`symbolic.ts:23-36`), not numeric callables.
- **Reference catalog** (`reference/functions.ts`, ~69 entries) documents functions the engine doesn't implement (root, polyroots, Odesolve, interp in regions, "Re" engineering entry is just a formula snippet) — acknowledged drift.
- Registration choke points: `lib/calc/functions/index.ts:37-39` (`registerLibraryFunctions`), `lib/calc/math.ts:54`.

### Programming (done)
- AST `ProgramStatement` (`lib/calc/program.ts:39-49`): **assign, if/else-if/otherwise, for (numeric range only), while, return**; arbitrary nesting; implicit last-line result; MAX_ITERATIONS=100k loop cap; typed errors.
- Programs compile to closures; parameterized programs become engine-wide callable functions via `__quantaProgram` dispatcher (`program-registry.ts`) + synthetic assignments in `lib/worksheet/flatten.ts` (settleTables fixpoint, closures injected by name → recursion works structurally but is untested and depth-unbounded).
- Units flow through programs (tested); matrices/strings pass through but conditions/loop-bounds accept only number/boolean/Unit (`toBool`/`toNumber` `program.ts:346-362`).
- **Missing vs Mathcad Prime**: `break`, `continue`, `on error`/try, `for x ∈ vector`, recursion depth cap, string/complex conditions.
- Editing UI = plain indented-text textarea (`components/editor/inspector.tsx` ~L1920, grammar in `lib/worksheet/program-text.ts`); read view renders Mathcad-style bracket (`components/editor/regions/program-region.tsx`). No structured palette; no break/continue/on-error keywords in the grammar.
- Zod schema for statements: `lib/worksheet/content.ts:583-637` (z.lazy recursive). Breaking schema changes accepted.

### Region kinds / integration
- Regions: math, text, table, plot, area, control, solve, program, sweep (+image/include). No script/Python region.
- Solve blocks (`solve.ts`): find/minerr/minimize/maximize with Newton/LM/Nelder-Mead, linear fast path, multistart, bounds/integer/discrete; odesolve via worker (scipy solve_ivp, cached trajectory); **pdesolve/numol stubbed**; symbolic `→` operator intentionally absent; sweep re-solve-per-step inert seam.

## Gap matrix (Quanta vs Mathcad Prime vs BlockPad)

| Area | Mathcad Prime | BlockPad | Quanta today | Gap severity |
|---|---|---|---|---|
| Programming palette | full (←, if/also-if/else, for incl. vectors, while, break, continue, return, try/on-error, recursion) | n/a (custom functions only) | assign/if/for(range)/while/return | **HIGH** — break/continue/on-error/vector-for missing |
| Trig/log/exp/rounding | full | full | full (mathjs + UPPERCASE family) | low |
| Special functions (Bessel, erf, Γ, Airy, orthogonal polys) | ~40 fns | none | erf/gamma maybe via mathjs only | **HIGH** for engineers (heat transfer, vibrations) |
| Probability distributions | d/p/q/r × ~17 | some | none (mathjs random only) | **HIGH** (reliability, load factors) |
| Statistics | full (var/stdev pop+sample, skew, kurt, corr, hist) | Excel-like | partial (COUNT/SUMIF/GEOMEAN/…, mathjs mean/std) | medium |
| Curve fitting/smoothing (24) | linfit/genfit/regress/loess/splines/ksmooth… | minimal | none | **HIGH** (test-data reduction) |
| Interpolation | linterp, cspline/pspline/lspline+interp, predict | yes | Interp (linear, table-only, no extrapolation) | **HIGH** |
| Solving fns callable inline | root, polyroots, lsolve | numerical solving fns | solve blocks only; lsolve yes | **HIGH** (root/polyroots are bread-and-butter) |
| FFT/signal | fft family, wavelets | no | none engine-side (mathjs may ship fft) | medium |
| Matrix ops | augment/stack/submatrix/rank/tr/norms/svd/qr/cholesky/geninv | matrices | mathjs core + eigenvalues/lsolve | medium |
| Sorting | sort/csort/rsort/reverse | yes | mathjs sort only | low-medium |
| Lookup | lookup/match (+vlookup via tables) | Vlookup etc. | table-cell scope only | medium (promote engine-wide) |
| Strings | concat/num2str/str2num/strlen/substr/search/error() | text fns | Excel UPPERCASE set | low (aliases needed) |
| Type checks / units | IsArray/IsScalar/IsString/IsNaN, UnitsOf | – | none | medium |
| Coordinate transforms | xy2pol etc. | – | none | low |
| Date/time | minimal | yes | good (Excel-style, deterministic) | ahead of Prime |
| File I/O | READPRN/READEXCEL/images/wav | CSV/Excel-ish | table import/export only | low-medium (needs storage design) |
| DoE (28 fns) | yes | no | none | low (late phase) |
| Finance | ~15 fns | some | none | low |
| ODE/PDE | odesolve + rkfixed/Rkadapt/…; numol/pdesolve | no | odesolve done; pde/numol stubs | medium |
| Symbolic | Prime: limited (muPad gone); keywords | no | SymPy worker (12 keywords) — ahead of BlockPad, ≈ Prime | ahead / on par |

## Architecture decisions

### D1 — Main-thread vs worker split (governing rule)
Anything callable as an **expression-level function** in a math region must be **pure synchronous TS on the main thread** (`mathjs.evaluate` can't await; Node export path must work). The Pyodide worker stays reserved for **region-level constructs** with the existing cached-result seam (odesolve pattern, `solve.ts`). **No new npm deps** — special functions implemented in-house from classical Abramowitz–Stegun / Numerical Recipes algorithms (30–150 lines each), golden-value tested against SciPy constants (generated once via the existing `vitest.pyodide.config.ts` lane, embedded as literals).

- Main TS: special functions, distributions, stats extensions, curve fitting (reuse Levenberg–Marquardt extracted from `solve.ts` → new `lib/calc/nlls.ts`), splines, smoothing, FFT wrappers (mathjs 14 ships `fft`/`ifft`/`erf`/`gamma`/`lgamma`/`corr`/`mode`/`pinv`/`eigs`/`qr` — Phase 0 probes to confirm), root/polyroots, matrix ops (SVD via one-sided Jacobi ~80 lines; Cholesky trivial), sorting, coordinate transforms, lookups (promoted), strings, type checks, finance, file-I/O readers (backed by a sync data registry).
- Worker: odesolve (exists), **pdesolve/numol (complete the stubs)**, symbolic (exists).
- **Deterministic randomness**: `rnd`/`rnorm`/… via seedable mulberry32 PRNG reset at the start of every `evaluateSheet` pass + Mathcad-style `seed(n)` — identical output on client/worker/Node export. DECISIONS.md entry.

### D2 — Naming policy (user-facing; needs owner sign-off)
**Recommended: Mathcad Prime names become the primary canonical vocabulary** (`dnorm`, `linterp`, `polyroots`, `stdev`/`Stdev` case-pairs); the existing UPPERCASE Excel library stays as aliases (zero-cost, case-sensitive scope, no collision). mathjs collision policy: same-name-same-semantics → keep mathjs; same-name-different-semantics (`fft`/`ifft` normalization, real-2ⁿ) → **Mathcad name wins** via `{override:true}` with the original captured for delegation; never override functions mathjs consumes internally (known landmine `lsolve` already handled).

### D3 — Programming AST / interpreter / schema (breaking OK, but designed additive)
- New statement kinds: `break`, `continue`, `onerror {try, fallback}`; `for` gains optional `over` (iterable expression — vector/matrix/range) alongside `from/to/step`.
- Interpreter: replace `ExecOut {returned, value}` with `{signal: "normal"|"return"|"break"|"continue", value}`; loops consume break/continue; compile-time validation rejects break/continue outside loops; `onerror` runs try-body in a cloned scope layer (failed-try locals don't leak), binds error message to `err` local.
- Recursion depth cap `MAX_PROGRAM_DEPTH = 500` in the `__quantaProgram` dispatcher (`program-registry.ts`) — single choke point for all program→program calls; typed CalcError in the app's voice.
- New engine function `error(msg)` (throws typed CalcError) — Mathcad parity, partner of on-error.
- Zod schema: add three members to `programStatementSchema` union + `over` optional; `.default([])` keeps legacy JSONB valid, no migration.
- Text grammar (`program-text.ts`): `break`/`continue` bare keywords; `try` / `on error` indented block pair; `for x in <iterable>` — top-level `..` → range, else `over`. Read view renders new kinds in the Mathcad bracket. No layout shifts (paint-only state rules respected).

### D4 — Promote lookups engine-wide
Register `LOOKUP_FUNCTIONS` via `registerLibraryFunctions` (`functions/index.ts`); delete the table-cell scope injection (`table.ts:369`) so there's one copy. Collisions checked (capital `Index` vs mathjs `index` — safe). Test: `Vlookup(16 mm, M, 2)` evaluated in a math region.

### D5 — Reference catalog scaling (anti-drift at ~400 entries)
Two tiers: curated rich entries (~120, engineer-critical) + `leanRef(...)` compact helper for the rest — all still engine-run via `runExample`. **Colocate refs with implementations**: each `lib/calc/functions/<family>.ts` exports `<FAMILY>_REFS` alongside its factory. New integrity tests: "no vaporware" (every catalog name resolves on the math instance or is on a region-construct allowlist) and "no dark matter" (every registered name has a catalog entry). New tree categories: special, probability, fitting, signal, finance, fileio.

### New file layout
```
lib/calc/functions/  special.ts distributions.ts stats2.ts fitting.ts splines.ts
                     smoothing.ts fourier.ts vector.ts strings2.ts typecheck.ts
                     finance.ts fileio.ts   (each + .test.ts + <FAMILY>_REFS)
lib/calc/nlls.ts     Levenberg–Marquardt extracted from solve.ts (shared: solve + genfit + root)
lib/calc/data-registry.ts   attachment → parsed matrix registry (program-registry pattern)
```

## Phases

**Phase 0 — Grounding (½ day).** `npm ci`; probe mathjs 14 builtins (`fft/ifft/erf/gamma/lgamma/corr/mode/pinv/eigs/qr/polynomialRoot/variance`) to confirm the split table; log naming policy + deterministic-random decisions in DECISIONS.md.

**Phase 1 — Programming robustness (highest value).** All of D3: `program.ts` (signal-based interpreter, break/continue/onerror/for-over-vector, compile-time loop validation), `program-registry.ts` depth cap, `content.ts` schema, `program-text.ts` grammar, `program-region.tsx` read view, `error(msg)`. Tests: break/continue in for/while + nested; break outside loop → parse error; onerror catches domain error without leaking try-locals; for-over-vector with Matrix/array/units; factorial recursion OK + infinite recursion → typed depth error; grammar round-trips; legacy JSONB parses. Verify: test → typecheck → build + dev-verify harness screenshot of a program using break/on-error in the running app.

**Phase 2 — Engine-wide promotion + core numerics.** D4 lookups promotion; `root` (rawArgs lazy-node, scalar Newton/bisection from solve.ts) + `polyroots` (companion matrix + `eigs`); `vector.ts` (augment/stack/submatrix/rank/tr/norms/geninv/svd/cholesky/genvals, sort/csort/rsort/reverse, xy2pol/pol2xy/cyl/sph); `strings2.ts`; `typecheck.ts` (IsArray/IsScalar/IsString/IsNaN, UnitsOf/SIUnitsOf); `stats2.ts` (var/Var/stdev/Stdev/skew/kurt/corr/gmean/hmean/hist/mode/median wrappers). Tests: unit-bearing inputs (sort a unit vector, augment unit matrices), Vlookup from math region, `root(x²−2)`≈√2, `polyroots` golden values, SVD golden values. Verify loop + reference integrity.

**Phase 3 — Special functions + probability distributions.** `special.ts` (erfc/erfinv, incomplete Γ/Β, Bessel J/Y/I/K 0/1/n, Airy Ai/Bi, lnGamma via mathjs `lgamma`); `distributions.ts` (d/p/q/r × 17 families, `rnd`, `seed`, PRNG reset hook in `recalc.ts`). Tests: SciPy golden values (1e-10 special / 1e-8 quantiles), identities (pnorm∘qnorm≈id, Bessel Wronskians), pyodide-lane cross-check. Verify loop + test:pyodide.

**Phase 4 — Curve fitting, interpolation, smoothing, FFT.** Extract LM → `nlls.ts` (solve.ts delegates, its tests untouched); `fitting.ts` (line/slope/intercept/stderr/medfit, linfit/regress via qr, genfit/expfit/lgsfit/pwrfit/logfit/sinfit via nlls, loess); `splines.ts` (lspline/pspline/cspline/bspline + Mathcad `interp(s,vx,vy,x)` coefficient-vector contract, linterp extrapolating, predict); `smoothing.ts` (ksmooth/medsmooth/supsmooth); `fourier.ts` (Mathcad-normalized 1/√N wrappers over captured mathjs fft/ifft, real-2ⁿ validation). Tests: parameter-recovery fits, spline vs closed form, fft round-trip + Parseval, unit flow (linterp with kPa/m). Verify loop.

**Phase 5 — Long tail.** `finance.ts` (fv/pv/pmt/nper/rate/npv/irr/mirr — Newton for rate/irr); `data-registry.ts` + `fileio.ts` (app layer parses worksheet attachments with existing `xlsx` dep into the sync registry pre-recalc; READPRN/READEXCEL = sync lookups; WRITEPRN queues export artifact); complete pdesolve/numol worker stubs + solve.ts cache plumbing (mirror odesolve); catalog completion (lean-tier for everything, strict integrity tests on); DoE documented as not-implemented (allowlist). Verify loop + manual smoke worksheet (program with break + genfit + dnorm + Vlookup in one sheet, export path).

**Sequencing rationale:** structural engineers get programming robustness, root/polyroots, lookups, matrix ops first (no numerics risk), then the numerics-heavy middle (distributions, fitting), long tail last.

## Verification (owner's standing loop, every phase)
typecheck → lint → test → production build, all green before commit; decisions logged in DECISIONS.md; runtime proof via throwaway `/app/dev-verify` harness + puppeteer (`/opt/pw-browsers/chromium`) with screenshots for UI-visible changes (Phase 1 program rendering, Phase 2+ function results in regions), harness deleted before commit; work committed per task on `claude/feature-audit-builtin-functions-mwdoht`, pushed, draft PR.

## Critical files
- `lib/calc/program.ts`, `lib/calc/program-registry.ts`, `lib/worksheet/content.ts`, `lib/worksheet/program-text.ts`, `components/editor/regions/program-region.tsx` — Phase 1
- `lib/calc/functions/index.ts` (registration hub), `lib/calc/lookups.ts`, `lib/calc/table.ts:369` — Phase 2
- `lib/calc/solve.ts` → `lib/calc/nlls.ts` extraction — Phase 4
- `lib/calc/reference/functions.ts`, `tree.ts` — catalog scaling, all phases
- `lib/calc/worker/python/numeric.ts` — Phase 5 PDE

## Implementation status (this branch)

- **Phase 1 ✅** break / continue / try-on error / for-over-vector / recursion cap (500) / `error()`.
- **Phase 2 ✅** lookups engine-wide (BREAKING: `Index` → `INDEX`), inline `root`/`polyroots`, matrix ops (augment/stack/submatrix/rank/tr/geninv/svds/svd/norms/cholesky/genvals), unit-aware sorts, coordinate transforms, Mathcad strings, type checks + UnitsOf/SIUnitsOf, var/Var-stdev/Stdev case pairs, cvar/skew/kurt/hist/histogram.
- **Phase 3 ✅** special functions (lnGamma, erfc/erfinv, incomplete Γ/Β, Bessel J/Y/I/K + spherical; Airy deferred) and d/p/q/r × 17 distributions + rnd/seed/cnorm with deterministic seeded randomness.
- **Phase 4 ✅** line/slope/intercept/stderr/medfit (unit-aware), linfit/genfit + named models, regress/loess/splines through the 4-arg `interp`, ksmooth/medsmooth/supsmooth (fixed-span approx.), fft/FFT/cfft/CFFT pairs (`predict` deferred).
- **Phase 5 ✅** finance (fv/pv/pmt/nper/rate/npv/irr/mirr/ipmt/ppmt), READPRN/READEXCEL/WRITEPRN over a sync data registry (app-side attachment wiring is follow-up), catalog integrity tests (no vaporware / no dark matter). **Deferred:** pdesolve/numol worker completion (SciPy wheels unfetchable in this environment — remains the pre-existing tracker TODO), DoE, image/WAV I/O.

## Phase 0 probe results (mathjs 14.9.1, verified in-repo)

Available: `fft ifft erf gamma lgamma corr mode pinv eigs qr lup lusolve polynomialRoot variance std mad quantileSeq cumsum kron expm sqrtm combinations permutations zeta sort` — all functions.
Semantics confirmed: `fft` is an **unnormalized** complex DFT (`fft([1,2,3,4]) = [10, −2+2i, −2, −2−2i]`) so Mathcad's 1/√N `fft`/`FFT` conventions need wrappers; `variance` defaults to **sample** (n−1) with `'uncorrected'` for population — maps to Mathcad `Var`(sample)/`var`(population) case pair; `polynomialRoot` handles degree ≤ 3 only, so `polyroots` uses a companion matrix + `eigs`. Not shipped by mathjs (implement in-house): Bessel/Airy, erfc/erfinv, incomplete Γ/Β, probability distributions, SVD, Cholesky.
