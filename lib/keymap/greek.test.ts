import { describe, expect, it } from "vitest";
import { greekForLatin } from "./greek";

describe("greekForLatin (Ctrl+G)", () => {
  it("maps the classic Mathcad/Symbol correspondences", () => {
    expect(greekForLatin("a")).toBe("\\alpha");
    expect(greekForLatin("p")).toBe("\\pi");
    expect(greekForLatin("q")).toBe("\\theta");
    expect(greekForLatin("w")).toBe("\\omega");
    expect(greekForLatin("D")).toBe("\\Delta");
    expect(greekForLatin("W")).toBe("\\Omega");
    expect(greekForLatin("S")).toBe("\\Sigma");
  });

  it("returns null where Greek has no distinct glyph", () => {
    expect(greekForLatin("o")).toBeNull(); // no \omicron in LaTeX
    expect(greekForLatin("A")).toBeNull(); // Α renders as Latin A
    expect(greekForLatin("K")).toBeNull();
    expect(greekForLatin("7")).toBeNull();
  });
});
