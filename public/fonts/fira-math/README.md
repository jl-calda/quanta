# Fira Math

Quanta's rendered-math face. The font file is not vendored in this repo
(licensing hygiene + the build environment cannot reach its distribution
hosts) — drop it in to activate:

1. Download `FiraMath-Regular.otf` from https://github.com/firamath/firamath/releases
   (SIL Open Font License 1.1 — include `OFL.txt` alongside it).
2. Place it in this directory as `FiraMath-Regular.otf`.

The `@font-face` in `app/styles/tokens/typography.css` picks it up
automatically; until then math renders in the Geist sans fallback.
