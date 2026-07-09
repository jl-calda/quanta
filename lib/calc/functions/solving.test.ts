import { describe, expect, it } from "vitest";
import { evaluate } from "../evaluate";
import { math } from "../math";
import type { Unit } from "../math";

const val = (src: string): unknown => {
  const r = evaluate(src);
  expect(r.ok, r.ok ? "" : r.error.message).toBe(true);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

/** Evaluate with a scope (for the guess form). */
const scoped = (src: string, scope: Record<string, unknown>): unknown =>
  math.parse(src).evaluate(scope);

const nums = (v: unknown): number[] =>
  ((v as { toArray(): unknown[] }).toArray() as unknown[]).map((z) =>
    typeof z === "number" ? z : (z as { re: number }).re,
  );

describe("root", () => {
  it("solves a bracketed root", () => {
    expect(val("root(x^2 - 2, x, 1, 2)")).toBeCloseTo(Math.SQRT2, 9);
    expect(val("root(cos(x) - x, x, 0, 1)")).toBeCloseTo(0.7390851332, 9);
  });

  it("solves from a guess defined in scope", () => {
    expect(scoped("root(x^2 - 2, x)", { x: 1.5 })).toBeCloseTo(Math.SQRT2, 8);
  });

  it("carries the guess's unit into the answer", () => {
    const d = scoped("root(d^2 - 200 mm^2, d)", { d: math.unit("10 mm") });
    expect((d as Unit).toNumber("mm")).toBeCloseTo(Math.sqrt(200), 6);
  });

  it("reports a same-sign bracket in the app's voice", () => {
    const r = evaluate("root(x^2 + 1, x, -1, 1)");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain("same sign");
  });

  it("asks for a guess when the unknown is undefined", () => {
    const r = evaluate("root(x^2 - 2, x)");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain("guess");
  });
});

describe("polyroots", () => {
  it("finds the real roots of x^2 - 3x + 2 (ascending coefficients)", () => {
    const roots = nums(val("polyroots([2, -3, 1])"));
    expect(roots[0]).toBeCloseTo(1, 9);
    expect(roots[1]).toBeCloseTo(2, 9);
  });

  it("finds complex roots of x^2 + 1", () => {
    const v = val("polyroots([1, 0, 1])") as { toArray(): unknown[] };
    const parts = v.toArray().map((z) => z as { re: number; im: number });
    expect(parts[0].im).toBeCloseTo(-1, 9);
    expect(parts[1].im).toBeCloseTo(1, 9);
    parts.forEach((p) => expect(p.re).toBeCloseTo(0, 9));
  });

  it("handles a cubic with a repeated factor", () => {
    // (x-1)^2 (x+2) = x^3 - 3x + 2 → coefficients [2, -3, 0, 1]
    const roots = nums(val("polyroots([2, -3, 0, 1])")).sort((a, b) => a - b);
    expect(roots[0]).toBeCloseTo(-2, 6);
    expect(roots[1]).toBeCloseTo(1, 3);
    expect(roots[2]).toBeCloseTo(1, 3);
  });

  it("degrades degree when the leading coefficient is zero", () => {
    const roots = nums(val("polyroots([6, -5, 1, 0])")).sort((a, b) => a - b);
    expect(roots).toHaveLength(2);
    expect(roots[0]).toBeCloseTo(2, 9);
    expect(roots[1]).toBeCloseTo(3, 9);
  });

  it("rejects unit-bearing coefficients", () => {
    const r = evaluate("polyroots([2 kN, 1, 1])");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe("unit-mismatch");
  });
});
