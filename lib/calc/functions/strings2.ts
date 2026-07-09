/**
 * Mathcad-named string family (num2str / str2num / strlen / substr / search /
 * str2vec / vec2str) — the Prime vocabulary alongside the UPPERCASE Excel text
 * family (text.ts). PURE, SYNCHRONOUS, locale-independent.
 *
 * One deliberate deviation from Prime, recorded in DECISIONS.md: positions are
 * 1-BASED (substr's start, search's result), matching the app-wide convention
 * (Index/Match/FIND/MID are 1-based here), not Mathcad's ORIGIN-0. `search`
 * returns 0 — not Mathcad's −1 — when the substring is absent, so `if search(…)`
 * reads naturally as "found".
 */
import { asText, fail, isUnitLike, toNumber } from "./shared";

type Fn = (...args: unknown[]) => unknown;

export function makeStrings2Functions(): Record<string, Fn> {
  /** Value → its engine-string form ("12 kN", "3.5", "true"). */
  const num2str = (x: unknown): string => asText(x);

  /** Numeric text → number; "12 kN"-style quantity text is a domain error (numbers only). */
  const str2num = (s: unknown): number => {
    const text = asText(s).trim();
    const n = Number(text);
    if (text === "" || !Number.isFinite(n)) {
      fail("domain", `str2num can't read "${text}" as a number.`, "Pass plain numeric text like \"12.5\" or \"3e4\".");
    }
    return n;
  };

  const strlen = (s: unknown): number => asText(s).length;

  /** substr(S, start, n) — n characters from 1-based start (clamped to the text). */
  const substr = (s: unknown, start: unknown, n: unknown): string => {
    const text = asText(s);
    const from = Math.trunc(toNumber(start, "substr", "start position"));
    const count = Math.trunc(toNumber(n, "substr", "length"));
    if (from < 1) fail("domain", "substr: the start position is before the text.", "Use a start of 1 or more.");
    if (count < 0) fail("domain", "substr: the length can't be negative.", "Use a length of 0 or more.");
    return text.slice(from - 1, from - 1 + count);
  };

  /** search(S, sub, [start]) — 1-based position of sub at/after start; 0 when absent. Case-sensitive. */
  const search = (s: unknown, sub: unknown, start: unknown = 1): number => {
    const text = asText(s);
    const needle = asText(sub);
    const from = Math.max(1, Math.trunc(toNumber(start, "search", "start position")));
    const at = text.indexOf(needle, from - 1);
    return at === -1 ? 0 : at + 1;
  };

  /** String → vector of character codes (Mathcad str2vec). */
  const str2vec = (s: unknown): number[] => Array.from(asText(s), (ch) => ch.codePointAt(0) ?? 0);

  /** Vector of character codes → string (Mathcad vec2str). */
  const vec2str = (v: unknown): string => {
    const arr = Array.isArray(v)
      ? v
      : v && typeof (v as { toArray?: unknown }).toArray === "function"
        ? (v as { toArray(): unknown[] }).toArray()
        : null;
    if (!arr) fail("domain", "vec2str needs a vector of character codes.", "Pass a vector like str2vec produces.");
    return arr
      .flat()
      .map((c) => {
        if (isUnitLike(c)) fail("unit-mismatch", "vec2str: character codes can't carry units.", "Use plain numbers.");
        const n = Math.trunc(toNumber(c, "vec2str", "character code"));
        if (n < 0 || n > 0x10ffff) fail("domain", `vec2str: ${n} isn't a character code.`, "Use codes between 0 and 1114111.");
        return String.fromCodePoint(n);
      })
      .join("");
  };

  return { num2str, str2num, strlen, substr, search, str2vec, vec2str };
}
