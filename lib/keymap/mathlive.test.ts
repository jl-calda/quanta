import { describe, expect, it } from "vitest";
import { getKeymap } from "./keymaps";
import { fieldInterceptFor, mathfieldOptionsFromKeymap, type FieldKeyEvent } from "./mathlive";

const key = (k: string, mods: Partial<FieldKeyEvent> = {}): FieldKeyEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

describe("mathfieldOptionsFromKeymap — Mathcad keymap", () => {
  const config = mathfieldOptionsFromKeymap(getKeymap("mathcad"));

  it("maps a single `:` to the \\coloneq assignment atom", () => {
    // One relation atom (not literal `:`+`=`) so MathLive's fraction
    // heuristic stops at the assignment when `/` is typed after it.
    expect(config.inlineShortcuts[":"]).toBe("\\coloneq");
  });

  it("includes curated engineering unit shortcuts", () => {
    expect(config.inlineShortcuts.kN).toBe("\\mathrm{kN}");
    expect(config.inlineShortcuts.MPa).toBe("\\mathrm{MPa}");
  });

  it("leaves `/` and `\\` to MathLive's native fraction/root entry", () => {
    const keys = config.keybindings.map((k) => k.key);
    expect(keys).not.toContain("ctrl+/");
    expect(keys).not.toContain("ctrl+r");
  });

  it("routes Ctrl+G through the field intercept (not a MathLive keybinding)", () => {
    expect(config.keybindings.map((k) => k.key)).not.toContain("ctrl+g");
    expect(fieldInterceptFor(getKeymap("mathcad"), key("g", { ctrlKey: true }))).toBe("insertGreek");
  });

  it("binds the ∑ / ∏ / ∫ operator shortcuts to insert their templates", () => {
    const keys = config.keybindings.map((k) => k.key);
    expect(keys).toContain("ctrl+shift+s");
    expect(keys).toContain("ctrl+shift+p");
    expect(keys).toContain("ctrl+shift+i");
    const sum = config.keybindings.find((k) => k.key === "ctrl+shift+s")!;
    expect(sum.command).toEqual(["insert", expect.stringContaining("\\sum")]);
  });
});

describe("mathfieldOptionsFromKeymap — Default keymap", () => {
  const config = mathfieldOptionsFromKeymap(getKeymap("default"));

  it("maps the `:=` chord (not a bare colon)", () => {
    expect(config.inlineShortcuts[":="]).toBe("\\coloneq");
    expect(config.inlineShortcuts[":"]).toBeUndefined();
  });

  it("binds explicit fraction chords", () => {
    const keys = config.keybindings.map((k) => k.key);
    expect(keys).toContain("ctrl+/");
  });

  it("still carries the unit shortcuts", () => {
    expect(config.inlineShortcuts.mm).toBe("\\mathrm{mm}");
  });
});

describe("fieldInterceptFor — Mathcad keymap", () => {
  const mathcad = getKeymap("mathcad");

  it("maps the Mathcad entry keys to their actions", () => {
    expect(fieldInterceptFor(mathcad, key("\\"))).toBe("insertSqrt");
    expect(fieldInterceptFor(mathcad, key("|"))).toBe("insertAbs");
    expect(fieldInterceptFor(mathcad, key(";"))).toBe("insertRange");
    expect(fieldInterceptFor(mathcad, key("."))).toBe("insertLiteralSubscript");
    expect(fieldInterceptFor(mathcad, key("="))).toBe("insertEvaluate");
    expect(fieldInterceptFor(mathcad, key(" "))).toBe("expandSelection");
    expect(fieldInterceptFor(mathcad, key("g", { ctrlKey: true }))).toBe("insertGreek");
    expect(fieldInterceptFor(mathcad, key("=", { ctrlKey: true }))).toBe("insertBoolEquals");
  });

  it("leaves inline shortcuts and native keys to MathLive", () => {
    expect(fieldInterceptFor(mathcad, key(":"))).toBeNull(); // := inline shortcut
    expect(fieldInterceptFor(mathcad, key("/"))).toBeNull(); // native fraction
    expect(fieldInterceptFor(mathcad, key("^"))).toBeNull();
    expect(fieldInterceptFor(mathcad, key("a"))).toBeNull(); // typed text
    expect(fieldInterceptFor(mathcad, key("Enter"))).toBeNull();
  });

  it("ignores chords with meta/alt (app accelerators, Option-chars)", () => {
    expect(fieldInterceptFor(mathcad, key("\\", { metaKey: true }))).toBeNull();
    expect(fieldInterceptFor(mathcad, key("|", { altKey: true }))).toBeNull();
  });
});

describe("fieldInterceptFor — Default keymap", () => {
  const def = getKeymap("default");

  it("keeps plain keys conventional", () => {
    expect(fieldInterceptFor(def, key("\\"))).toBeNull();
    expect(fieldInterceptFor(def, key("."))).toBeNull();
    expect(fieldInterceptFor(def, key(" "))).toBeNull();
    expect(fieldInterceptFor(def, key("="))).toBe("insertEvaluate");
  });

  it("uses explicit chords for structures", () => {
    expect(fieldInterceptFor(def, key("r", { ctrlKey: true }))).toBe("insertSqrt");
    expect(fieldInterceptFor(def, key("|", { ctrlKey: true }))).toBe("insertAbs");
    expect(fieldInterceptFor(def, key(";"))).toBe("insertRange");
  });
});
