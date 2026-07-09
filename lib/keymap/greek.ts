/**
 * Mathcad's Ctrl+G Greek transform — type a Latin letter, press Ctrl+G, and it
 * becomes the corresponding Greek symbol (`p` → π, `W` → Ω). The mapping is the
 * classic Symbol-font/Mathcad correspondence; entries are LaTeX commands so the
 * field renders true Greek and `latexToSource` round-trips them to the plain
 * names mathjs accepts (`\alpha` → `alpha`).
 */
const GREEK_BY_LATIN: Record<string, string> = {
  a: "\\alpha",
  b: "\\beta",
  c: "\\chi",
  d: "\\delta",
  e: "\\epsilon",
  f: "\\phi",
  g: "\\gamma",
  h: "\\eta",
  i: "\\iota",
  j: "\\varphi",
  k: "\\kappa",
  l: "\\lambda",
  m: "\\mu",
  n: "\\nu",
  p: "\\pi",
  q: "\\theta",
  r: "\\rho",
  s: "\\sigma",
  t: "\\tau",
  u: "\\upsilon",
  v: "\\varsigma",
  w: "\\omega",
  x: "\\xi",
  y: "\\psi",
  z: "\\zeta",
  D: "\\Delta",
  F: "\\Phi",
  G: "\\Gamma",
  L: "\\Lambda",
  P: "\\Pi",
  Q: "\\Theta",
  S: "\\Sigma",
  U: "\\Upsilon",
  W: "\\Omega",
  X: "\\Xi",
  Y: "\\Psi",
};

/**
 * The Greek LaTeX command for a Latin letter, or `null` when there is no
 * counterpart (`o` — LaTeX has no \omicron — and uppercase letters whose Greek
 * form matches the Latin glyph: Α, Β, Ε…), exactly as Mathcad leaves them.
 */
export function greekForLatin(ch: string): string | null {
  return GREEK_BY_LATIN[ch] ?? null;
}
