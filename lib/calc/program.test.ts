import { describe, expect, it } from "vitest";
import { compileProgram, evaluateProgram, type ProgramSpec } from "./program";
import { callProgram, clearProgram, setProgram } from "./program-registry";
import { math } from "./math";
import type { Unit } from "./math";

/** A factorial(n): result := 1; if n > 1 { for i in 2..n { result := result*i } }; return result. */
function factorial(): ProgramSpec {
  return {
    name: "factorial",
    params: ["n"],
    body: [
      { kind: "assign", target: "result", expr: "1" },
      {
        kind: "if",
        branches: [
          {
            cond: "n > 1",
            body: [
              {
                kind: "for",
                var: "i",
                from: "2",
                to: "n",
                body: [{ kind: "assign", target: "result", expr: "result * i" }],
              },
            ],
          },
        ],
      },
      { kind: "return", expr: "result" },
    ],
  };
}

const mag = (value: unknown, unit?: string): number => {
  if (value && typeof (value as Unit).toNumber === "function") {
    const u = value as Unit;
    return u.toNumber(unit ?? u.formatUnits());
  }
  return Number(value);
};

describe("evaluateProgram — value programs", () => {
  it("runs a no-parameter program with a loop and a conditional to a value", () => {
    const spec: ProgramSpec = {
      name: "total",
      params: [],
      body: [
        { kind: "assign", target: "s", expr: "0" },
        {
          kind: "for",
          var: "k",
          from: "1",
          to: "5",
          body: [
            {
              kind: "if",
              branches: [{ cond: "mod(k, 2) == 0", body: [{ kind: "assign", target: "s", expr: "s + k" }] }],
              otherwise: [{ kind: "assign", target: "s", expr: "s + 0" }],
            },
          ],
        },
        { kind: "return", expr: "s" },
      ],
    };
    const result = evaluateProgram(spec);
    expect(result.status).toBe("value");
    expect(result.value).toBe(6); // 2 + 4
  });

  it("evaluates a while loop", () => {
    const spec: ProgramSpec = {
      name: "countdown",
      params: [],
      body: [
        { kind: "assign", target: "x", expr: "10" },
        { kind: "assign", target: "c", expr: "0" },
        { kind: "while", cond: "x > 0", body: [
          { kind: "assign", target: "x", expr: "x - 3" },
          { kind: "assign", target: "c", expr: "c + 1" },
        ] },
        { kind: "return", expr: "c" },
      ],
    };
    expect(evaluateProgram(spec).value).toBe(4); // 10,7,4,1 → 4 steps
  });

  it("uses the worksheet scope and carries units through control flow", () => {
    const spec: ProgramSpec = {
      name: "clampLoad",
      params: [],
      body: [
        {
          kind: "if",
          branches: [{ cond: "P > cap", body: [{ kind: "return", expr: "cap" }] }],
          otherwise: [{ kind: "return", expr: "P" }],
        },
      ],
    };
    const result = evaluateProgram(spec, { P: math.unit("12 kN"), cap: math.unit("10 kN") });
    expect(result.status).toBe("value");
    expect(mag(result.value, "kN")).toBeCloseTo(10);
  });

  it("reports an empty program", () => {
    expect(evaluateProgram({ name: "x", params: [], body: [] }).status).toBe("empty");
  });

  it("surfaces a typed parse error instead of throwing", () => {
    const result = evaluateProgram({ name: "x", params: [], body: [{ kind: "return", expr: "1 +" }] });
    expect(result.status).toBe("error");
    expect(result.error?.kind).toBe("parse");
  });

  it("bounds a runaway loop with a domain error", () => {
    const spec: ProgramSpec = {
      name: "spin",
      params: [],
      body: [{ kind: "while", cond: "true", body: [{ kind: "assign", target: "n", expr: "1" }] }],
    };
    const result = evaluateProgram(spec);
    expect(result.status).toBe("error");
    expect(result.error?.kind).toBe("domain");
  });
});

describe("evaluateProgram / compileProgram — function programs", () => {
  it("reports a parameterised program as a callable function (not a value)", () => {
    const result = evaluateProgram(factorial());
    expect(result.status).toBe("function");
    expect(result.name).toBe("factorial");
    expect(result.params).toEqual(["n"]);
    expect(result.value).toBeUndefined();
  });

  it("compiles to a closure that runs the loop + conditional", () => {
    const compiled = compileProgram(factorial());
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.run([0], {})).toBe(1); // n <= 1 → 1
    expect(compiled.run([5], {})).toBe(120);
    expect(compiled.run([6], {})).toBe(720);
  });

  it("binds parameters over the outer scope without leaking", () => {
    const spec: ProgramSpec = {
      name: "withBase",
      params: ["n"],
      body: [{ kind: "return", expr: "n + base" }],
    };
    const compiled = compileProgram(spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.run([2], { base: 100 })).toBe(102);
  });
});

describe("break / continue", () => {
  it("break exits a for loop early", () => {
    const spec: ProgramSpec = {
      name: "firstOver",
      params: [],
      body: [
        { kind: "assign", target: "found", expr: "0" },
        {
          kind: "for",
          var: "i",
          from: "1",
          to: "100",
          body: [
            {
              kind: "if",
              branches: [
                {
                  cond: "i * i > 20",
                  body: [{ kind: "assign", target: "found", expr: "i" }, { kind: "break" }],
                },
              ],
            },
          ],
        },
        { kind: "return", expr: "found" },
      ],
    };
    expect(evaluateProgram(spec).value).toBe(5); // 5² = 25 > 20, loop stops there
  });

  it("break exits a while loop and yields the running value", () => {
    const spec: ProgramSpec = {
      name: "w",
      params: [],
      body: [
        { kind: "assign", target: "x", expr: "0" },
        {
          kind: "while",
          cond: "true",
          body: [
            { kind: "assign", target: "x", expr: "x + 1" },
            { kind: "if", branches: [{ cond: "x >= 7", body: [{ kind: "break" }] }] },
          ],
        },
        { kind: "return", expr: "x" },
      ],
    };
    expect(evaluateProgram(spec).value).toBe(7);
  });

  it("continue skips the rest of the loop pass", () => {
    const spec: ProgramSpec = {
      name: "sumOdd",
      params: [],
      body: [
        { kind: "assign", target: "s", expr: "0" },
        {
          kind: "for",
          var: "i",
          from: "1",
          to: "10",
          body: [
            { kind: "if", branches: [{ cond: "mod(i, 2) == 0", body: [{ kind: "continue" }] }] },
            { kind: "assign", target: "s", expr: "s + i" },
          ],
        },
        { kind: "return", expr: "s" },
      ],
    };
    expect(evaluateProgram(spec).value).toBe(25); // 1+3+5+7+9
  });

  it("break in a nested loop only exits the inner loop", () => {
    const spec: ProgramSpec = {
      name: "nested",
      params: [],
      body: [
        { kind: "assign", target: "count", expr: "0" },
        {
          kind: "for",
          var: "i",
          from: "1",
          to: "3",
          body: [
            {
              kind: "for",
              var: "j",
              from: "1",
              to: "10",
              body: [
                { kind: "if", branches: [{ cond: "j > 2", body: [{ kind: "break" }] }] },
                { kind: "assign", target: "count", expr: "count + 1" },
              ],
            },
          ],
        },
        { kind: "return", expr: "count" },
      ],
    };
    expect(evaluateProgram(spec).value).toBe(6); // 3 outer × 2 inner
  });

  it("rejects break outside a loop as a typed parse error", () => {
    const result = evaluateProgram({ name: "bad", params: [], body: [{ kind: "break" }] });
    expect(result.status).toBe("error");
    expect(result.error?.kind).toBe("parse");
    expect(result.error?.message).toContain("break");
  });

  it("rejects continue outside a loop as a typed parse error", () => {
    const result = evaluateProgram({
      name: "bad",
      params: [],
      body: [{ kind: "if", branches: [{ cond: "true", body: [{ kind: "continue" }] }] }],
    });
    expect(result.status).toBe("error");
    expect(result.error?.kind).toBe("parse");
  });
});

describe("try / on error", () => {
  it("returns the try value when nothing fails", () => {
    const spec: ProgramSpec = {
      name: "ok",
      params: [],
      body: [
        { kind: "onerror", try: [{ kind: "assign", target: "x", expr: "2 + 3" }], fallback: [{ kind: "return", expr: "-1" }] },
        { kind: "return", expr: "x" },
      ],
    };
    expect(evaluateProgram(spec).value).toBe(5);
  });

  it("runs the fallback when the try body fails, with err bound to the message", () => {
    const spec: ProgramSpec = {
      name: "guarded",
      params: [],
      body: [
        {
          kind: "onerror",
          try: [{ kind: "assign", target: "x", expr: "1 m + 1 s" }],
          fallback: [{ kind: "return", expr: "LEN(err) > 0" }],
        },
      ],
    };
    expect(evaluateProgram(spec).value).toBe(true);
  });

  it("does not leak locals assigned before the failure", () => {
    const spec: ProgramSpec = {
      name: "noLeak",
      params: [],
      body: [
        { kind: "assign", target: "x", expr: "1" },
        {
          kind: "onerror",
          try: [
            { kind: "assign", target: "x", expr: "99" },
            { kind: "assign", target: "boom", expr: "1 m + 1 s" },
          ],
          fallback: [],
        },
        { kind: "return", expr: "x" },
      ],
    };
    expect(evaluateProgram(spec).value).toBe(1); // the failed try's x := 99 rolled back
  });

  it("catches error() raised deliberately", () => {
    const spec: ProgramSpec = {
      name: "deliberate",
      params: [],
      body: [
        {
          kind: "onerror",
          try: [{ kind: "return", expr: 'error("too big")' }],
          fallback: [{ kind: "return", expr: "-1" }],
        },
      ],
    };
    expect(evaluateProgram(spec).value).toBe(-1);
  });
});

describe("for … in vector (over)", () => {
  it("iterates a vector element-wise", () => {
    const spec: ProgramSpec = {
      name: "total",
      params: [],
      body: [
        { kind: "assign", target: "s", expr: "0" },
        { kind: "for", var: "x", over: "V", body: [{ kind: "assign", target: "s", expr: "s + x" }] },
        { kind: "return", expr: "s" },
      ],
    };
    expect(evaluateProgram(spec, { V: [3, 4, 5] }).value).toBe(12);
    expect(evaluateProgram(spec, { V: math.matrix([1, 2, 3]) }).value).toBe(6);
  });

  it("iterates unit-bearing vectors and inline literals", () => {
    const spec: ProgramSpec = {
      name: "maxLoad",
      params: [],
      body: [
        { kind: "assign", target: "m", expr: "0 kN" },
        {
          kind: "for",
          var: "P",
          over: "[4 kN, 9 kN, 6 kN]",
          body: [{ kind: "if", branches: [{ cond: "P > m", body: [{ kind: "assign", target: "m", expr: "P" }] }] }],
        },
        { kind: "return", expr: "m" },
      ],
    };
    expect(mag(evaluateProgram(spec).value, "kN")).toBeCloseTo(9);
  });

  it("supports break inside a vector loop", () => {
    const spec: ProgramSpec = {
      name: "firstNeg",
      params: [],
      body: [
        { kind: "assign", target: "hit", expr: "0" },
        {
          kind: "for",
          var: "x",
          over: "[5, 3, -2, 8]",
          body: [
            { kind: "if", branches: [{ cond: "x < 0", body: [{ kind: "assign", target: "hit", expr: "x" }, { kind: "break" }] }] },
          ],
        },
        { kind: "return", expr: "hit" },
      ],
    };
    expect(evaluateProgram(spec).value).toBe(-2);
  });

  it("rejects a scalar iterable with a domain error", () => {
    const spec: ProgramSpec = {
      name: "bad",
      params: [],
      body: [{ kind: "for", var: "x", over: "5", body: [{ kind: "return", expr: "x" }] }],
    };
    const result = evaluateProgram(spec);
    expect(result.status).toBe("error");
    expect(result.error?.kind).toBe("domain");
  });
});

describe("recursion", () => {
  it("caps runaway recursion through the dispatcher with a clear error, then recovers", () => {
    setProgram("spin", () => callProgram("spin", []));
    expect(() => callProgram("spin", [])).toThrowError(/recursed more than 500 levels/);
    clearProgram("spin");
    // The depth counter unwound — a healthy program still runs.
    setProgram("ok", (n) => Number(n) + 1);
    expect(callProgram("ok", [41])).toBe(42);
    clearProgram("ok");
  });

  it("a compiled program can recurse through the outer scope (factorial)", () => {
    const spec: ProgramSpec = {
      name: "fact",
      params: ["n"],
      body: [
        { kind: "if", branches: [{ cond: "n <= 1", body: [{ kind: "return", expr: "1" }] }] },
        { kind: "return", expr: "n * fact(n - 1)" },
      ],
    };
    const compiled = compileProgram(spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    // Simulate the flatten bridge: the closure sees itself by name in scope.
    const self = (...args: unknown[]) => compiled.run(args, scope);
    const scope: Record<string, unknown> = { fact: self };
    expect(compiled.run([6], scope)).toBe(720);
  });
});
