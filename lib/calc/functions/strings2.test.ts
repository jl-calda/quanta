import { describe, expect, it } from "vitest";
import { evaluate } from "../evaluate";

const val = (src: string): unknown => {
  const r = evaluate(src);
  expect(r.ok, r.ok ? "" : r.error.message).toBe(true);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

describe("Mathcad string family", () => {
  it("num2str renders values (units included) as text", () => {
    expect(val('num2str(12.5)')).toBe("12.5");
    expect(val("num2str(12 kN)")).toBe("12 kN");
    expect(val("num2str(true)")).toBe("true");
  });

  it("str2num parses plain numeric text and rejects the rest", () => {
    expect(val('str2num("12.5")')).toBe(12.5);
    expect(val('str2num("3e4")')).toBe(30000);
    const r = evaluate('str2num("12 kN")');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe("domain");
  });

  it("strlen / substr / search use 1-based positions", () => {
    expect(val('strlen("Quanta")')).toBe(6);
    expect(val('substr("Quanta", 2, 3)')).toBe("uan");
    expect(val('substr("Quanta", 5, 10)')).toBe("ta"); // length clamps
    expect(val('search("steel plate", "plate")')).toBe(7);
    expect(val('search("steel plate", "beam")')).toBe(0); // absent → 0
    expect(val('search("aXaXa", "X", 3)')).toBe(4); // start position honoured
  });

  it("str2vec / vec2str round-trip character codes", () => {
    expect((val('str2vec("AB")') as number[]).slice()).toEqual([65, 66]);
    expect(val("vec2str([81, 65])")).toBe("QA");
    expect(val('vec2str(str2vec("M16 bolt"))')).toBe("M16 bolt");
  });
});
