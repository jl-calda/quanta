import { describe, expect, it } from "vitest";
import { printableSeed, type SeedKeyEvent } from "./type-to-start";

const key = (k: string, mods: Partial<SeedKeyEvent> = {}): SeedKeyEvent => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...mods,
});

describe("printableSeed", () => {
  it("accepts letters, digits, and expression starters", () => {
    for (const k of ["a", "Z", "F", "3", "0", "(", "[", "-", "+", "."]) {
      expect(printableSeed(key(k))).toBe(k);
    }
  });

  it("accepts non-Latin letters (Greek keyboard layouts)", () => {
    expect(printableSeed(key("π"))).toBe("π");
    expect(printableSeed(key("Ω"))).toBe("Ω");
  });

  it("rejects keys owned by other canvas handlers", () => {
    // `=` inserts an empty region, `/` opens the shortcuts reference, Space is
    // reserved (page scroll today, empty-region→text later).
    for (const k of ["=", "/", " "]) {
      expect(printableSeed(key(k))).toBeNull();
    }
  });

  it("rejects LaTeX-hostile characters and a leading colon", () => {
    for (const k of [":", "\\", "{", "}", "^", "_", "$", "%", "&", "~", "|", '"']) {
      expect(printableSeed(key(k))).toBeNull();
    }
  });

  it("rejects modifier chords (app accelerators, Option-chars)", () => {
    expect(printableSeed(key("a", { metaKey: true }))).toBeNull();
    expect(printableSeed(key("a", { ctrlKey: true }))).toBeNull();
    expect(printableSeed(key("a", { altKey: true }))).toBeNull();
  });

  it("rejects IME composition and key auto-repeat", () => {
    expect(printableSeed(key("a", { isComposing: true }))).toBeNull();
    expect(printableSeed(key("a", { repeat: true }))).toBeNull();
  });

  it("rejects non-printable keys", () => {
    for (const k of ["Enter", "ArrowDown", "Backspace", "Dead", "Process", "F9", "Escape", "Tab"]) {
      expect(printableSeed(key(k))).toBeNull();
    }
  });
});
