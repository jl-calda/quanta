import { describe, expect, it } from "vitest";
import { parseProgramBody, programBodyToText } from "./program-text";
import type { ProgramStatement } from "@/lib/calc";

const factorialBody: ProgramStatement[] = [
  { kind: "assign", target: "result", expr: "1" },
  {
    kind: "if",
    branches: [
      {
        cond: "n > 1",
        body: [
          { kind: "for", var: "i", from: "2", to: "n", body: [{ kind: "assign", target: "result", expr: "result * i" }] },
        ],
      },
    ],
  },
  { kind: "return", expr: "result" },
];

describe("program-text", () => {
  it("serializes a nested body to indented text", () => {
    expect(programBodyToText(factorialBody)).toBe(
      ["result := 1", "if n > 1", "  for i in 2..n", "    result := result * i", "return result"].join("\n"),
    );
  });

  it("round-trips a nested body", () => {
    expect(parseProgramBody(programBodyToText(factorialBody))).toEqual(factorialBody);
  });

  it("parses else-if / otherwise branches", () => {
    const text = ["if x > 0", "  s := 1", "else if x < 0", "  s := -1", "otherwise", "  s := 0", "return s"].join("\n");
    const body = parseProgramBody(text);
    expect(body[0]).toEqual({
      kind: "if",
      branches: [
        { cond: "x > 0", body: [{ kind: "assign", target: "s", expr: "1" }] },
        { cond: "x < 0", body: [{ kind: "assign", target: "s", expr: "-1" }] },
      ],
      otherwise: [{ kind: "assign", target: "s", expr: "0" }],
    });
    expect(body[1]).toEqual({ kind: "return", expr: "s" });
  });

  it("parses a while loop and a for-step", () => {
    const body = parseProgramBody(["while x > 0", "  x := x - 1", "for k in 0..10 step 2", "  y := k"].join("\n"));
    expect(body[0]).toEqual({ kind: "while", cond: "x > 0", body: [{ kind: "assign", target: "x", expr: "x - 1" }] });
    expect(body[1]).toEqual({ kind: "for", var: "k", from: "0", to: "10", step: "2", body: [{ kind: "assign", target: "y", expr: "k" }] });
  });

  it("treats a bare expression line as the result", () => {
    expect(parseProgramBody("a + b")).toEqual([{ kind: "return", expr: "a + b" }]);
  });

  it("is empty for blank text", () => {
    expect(parseProgramBody("   \n  \n")).toEqual([]);
  });

  it("parses break and continue as bare keywords", () => {
    const body = parseProgramBody(
      ["for i in 1..10", "  if i > 5", "    break", "  if mod(i, 2) == 0", "    continue", "  s := s + i"].join("\n"),
    );
    expect(body[0].kind).toBe("for");
    const loop = body[0] as Extract<ProgramStatement, { kind: "for" }>;
    expect(loop.body[0]).toEqual({ kind: "if", branches: [{ cond: "i > 5", body: [{ kind: "break" }] }] });
    expect(loop.body[1]).toEqual({ kind: "if", branches: [{ cond: "mod(i, 2) == 0", body: [{ kind: "continue" }] }] });
  });

  it("parses try / on error as a block pair", () => {
    const body = parseProgramBody(["try", "  x := 1 m + 1 s", "on error", "  x := -1", "return x"].join("\n"));
    expect(body[0]).toEqual({
      kind: "onerror",
      try: [{ kind: "assign", target: "x", expr: "1 m + 1 s" }],
      fallback: [{ kind: "assign", target: "x", expr: "-1" }],
    });
    expect(body[1]).toEqual({ kind: "return", expr: "x" });
  });

  it("parses a for over a vector (no range) into the over form", () => {
    const body = parseProgramBody(["for x in V", "  s := s + x"].join("\n"));
    expect(body[0]).toEqual({ kind: "for", var: "x", over: "V", body: [{ kind: "assign", target: "s", expr: "s + x" }] });
  });

  it("round-trips break / continue / try-on-error / for-over", () => {
    const body: ProgramStatement[] = [
      {
        kind: "onerror",
        try: [
          {
            kind: "for",
            var: "x",
            over: "[1, 2, 3]",
            body: [
              { kind: "if", branches: [{ cond: "x > 2", body: [{ kind: "break" }] }] },
              { kind: "if", branches: [{ cond: "x < 0", body: [{ kind: "continue" }] }] },
              { kind: "assign", target: "s", expr: "s + x" },
            ],
          },
        ],
        fallback: [{ kind: "return", expr: "-1" }],
      },
      { kind: "return", expr: "s" },
    ];
    expect(parseProgramBody(programBodyToText(body))).toEqual(body);
  });
});
