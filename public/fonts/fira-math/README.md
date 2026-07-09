# Fira Math

Quanta's rendered-math face — a sans-serif font with full Unicode math
support (SIL Open Font License 1.1, see `OFL.txt`).

`FiraMath-Regular.otf` here was built from the upstream Glyphs source at
https://github.com/firamath/firamath (master, July 2026) with a plain
`fontmake -g src/FiraMath.glyphspackage -i "Fira Math Regular" -o otf`.
The upstream release additionally carries an OpenType MATH table (used by
TeX engines/Word, not by browser CSS); replacing this file with an official
release OTF of the same name is always safe.

The `@font-face` lives in `app/styles/tokens/typography.css`; the Geist
sans stack is the live fallback if this file is removed.
