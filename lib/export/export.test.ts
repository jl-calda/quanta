import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseContent, type SymbolicCache, type WorksheetContent } from "@/lib/worksheet/content";
import { symbolicCacheHash, SYMBOLIC_PLACEHOLDER } from "@/lib/worksheet/symbolic-cache";
import { ExportDocument } from "./document";
import { evaluateForExport } from "./evaluate";
import { selectInputs } from "./inputs";
import { buildXlsx } from "./xlsx";
import { buildDocx } from "./docx";
import { exportOptionsSchema, DEFAULT_EXPORT_OPTIONS, type ExportOptions } from "./options";
import { isExportAllowed } from "./run";

/* A small worksheet: two leaf inputs, one derived result, a heading, a table. */
function fixture(): WorksheetContent {
  return parseContent({
    version: 1,
    rows: [
      {
        id: "r1",
        columns: 1,
        cells: [
          {
            regions: [
              { id: "h1", type: "text", text: "Design inputs", heading: 2, indent: 0 },
              { id: "m1", type: "math", source: "F_t := 14.5 kN", indent: 0, tag: "applied force" },
              { id: "m2", type: "math", source: "phi := 0.67", indent: 0 },
              // `display.result` on: this region had `=` typed (results are
              // gated off by default), so the export shows its value.
              {
                id: "m3",
                type: "math",
                source: "N_Rd := phi * F_t",
                indent: 0,
                display: { name: true, formula: true, substituted: false, result: true },
              },
              {
                id: "t1",
                type: "table",
                indent: 0,
                header: ["Mark", "Force"],
                cells: [
                  ["A1", "14.5"],
                  ["A2", "18.5"],
                ],
              },
            ],
          },
        ],
      },
    ],
  });
}

const OPTS: ExportOptions = { ...DEFAULT_EXPORT_OPTIONS, format: "html" };

describe("evaluateForExport", () => {
  it("computes every math region deterministically", () => {
    const results = evaluateForExport(fixture());
    expect(results.get("m1")?.formatted).toContain("kN");
    // N_Rd = 0.67 * 14.5 kN = 9.715 kN
    const nrd = results.get("m3")?.formatted ?? "";
    expect(nrd).toMatch(/9\.7/);
    expect(results.get("m3")?.error).toBeUndefined();
  });
});

/* A worksheet with one symbolic (SymPy) region, optionally carrying a cache. */
const SYM_SOURCE = "y := simplify((x^2-1)/(x-1))";
function symbolicFixture(cache?: SymbolicCache): WorksheetContent {
  return parseContent({
    version: 1,
    rows: [
      {
        id: "r1",
        columns: 1,
        cells: [{ regions: [{ id: "s1", type: "math", source: SYM_SOURCE, indent: 0, ...(cache ? { cache } : {}) }] }],
      },
    ],
  });
}

describe("evaluateForExport — symbolic cache", () => {
  it("reads a fresh cache so the symbolic result is the rendered value", () => {
    const cache: SymbolicCache = { v: 1, hash: symbolicCacheHash(SYM_SOURCE), tex: "x + 1", value: "x + 1", computedAt: "2026-06-20T00:00:00Z" };
    const r = evaluateForExport(symbolicFixture(cache)).get("s1");
    expect(r?.tex).toBe("x + 1");
    expect(r?.status).toBe("current");
    expect(r?.error).toBeUndefined();
  });

  it("degrades a stale or absent cache to a non-blank placeholder, not the engine error", () => {
    const stale: SymbolicCache = { v: 1, hash: "deadbeef", tex: "x + 1", value: "x + 1", computedAt: "2026-06-20T00:00:00Z" };
    for (const content of [symbolicFixture(stale), symbolicFixture()]) {
      const r = evaluateForExport(content).get("s1");
      expect(r?.tex).not.toBe("");
      expect(r?.formatted).toBe(SYMBOLIC_PLACEHOLDER);
      expect(r?.error).toBeUndefined();
    }
  });

  it("leaves ordinary numeric regions byte-identical", () => {
    // N_Rd = 0.67 * 14.5 kN = 9.715 kN — the overlay must not touch it.
    expect(evaluateForExport(fixture()).get("m3")?.formatted ?? "").toMatch(/9\.7/);
  });
});

describe("ExportDocument — symbolic cache", () => {
  it("renders the cached symbolic result into the PDF markup, not blank", () => {
    const cache: SymbolicCache = { v: 1, hash: symbolicCacheHash(SYM_SOURCE), tex: "x + 1", value: "x + 1", computedAt: "2026-06-20T00:00:00Z" };
    const content = symbolicFixture(cache);
    const html = renderToStaticMarkup(
      createElement(ExportDocument, { title: "Symbolic", content, results: evaluateForExport(content), options: OPTS }),
    );
    expect(html).toContain("katex"); // the result rendered as math
    expect(html).toContain("Symbolic");
  });
});

describe("selectInputs", () => {
  it("lists leaf inputs but excludes derived definitions", () => {
    const content = fixture();
    const inputs = selectInputs(content, evaluateForExport(content));
    const names = inputs.map((i) => i.name);
    expect(names).toContain("F_t");
    expect(names).toContain("phi");
    expect(names).not.toContain("N_Rd"); // depends on phi & F_t
    expect(inputs.find((i) => i.name === "F_t")?.note).toBe("applied force");
  });
});

describe("buildXlsx", () => {
  it("emits Inputs, Results, and a table sheet with matching values", () => {
    const content = fixture();
    const buf = buildXlsx({ title: "T", content, results: evaluateForExport(content), options: OPTS });
    const wb = XLSX.read(buf, { type: "buffer" });
    expect(wb.SheetNames).toContain("Inputs");
    expect(wb.SheetNames).toContain("Results");
    expect(wb.SheetNames.some((n) => n.startsWith("Table"))).toBe(true);

    const results = XLSX.utils.sheet_to_json<string[]>(wb.Sheets["Results"], { header: 1 });
    expect(results[0]).toEqual(["Name", "Formula", "Result", "Status"]);
    const nrdRow = results.find((r) => r[0] === "N_Rd");
    expect(nrdRow?.[1]).toBe("N_Rd := phi * F_t");
  });

  it("omits the Inputs sheet when the option is off", () => {
    const content = fixture();
    const buf = buildXlsx({ title: "T", content, results: evaluateForExport(content), options: { ...OPTS, inputsSummary: false } });
    const wb = XLSX.read(buf, { type: "buffer" });
    expect(wb.SheetNames).not.toContain("Inputs");
  });
});

describe("buildDocx", () => {
  it("produces a non-empty .docx buffer", async () => {
    const content = fixture();
    const buf = await buildDocx({ title: "Roof anchor", content, results: evaluateForExport(content), options: OPTS });
    expect(buf.length).toBeGreaterThan(0);
    // docx is a zip — starts with the PK signature.
    expect(buf.subarray(0, 2).toString("latin1")).toBe("PK");
  });
});

describe("ExportDocument", () => {
  const render = (options: ExportOptions) => {
    const content = fixture();
    return renderToStaticMarkup(
      createElement(ExportDocument, { title: "Roof anchor", content, results: evaluateForExport(content), options }),
    );
  };

  it("renders the title, KaTeX math, and the result value", () => {
    const html = render(OPTS);
    expect(html).toContain("Roof anchor");
    expect(html).toContain("katex"); // KaTeX emitted markup
    expect(html).toMatch(/9\.7/); // N_Rd result
  });

  it("includes the inputs summary only when enabled", () => {
    expect(render(OPTS)).toContain("Inputs summary");
    expect(render({ ...OPTS, inputsSummary: false })).not.toContain("Inputs summary");
  });

  it("excludes a visibleWhen-false area, keeps a true one, prints a broken one", () => {
    const areaDoc = (visibleWhen: string) =>
      parseContent({
        version: 1,
        rows: [
          {
            id: "r1",
            columns: 1,
            cells: [
              {
                regions: [
                  { id: "m0", type: "math", source: "show := 0", indent: 0 },
                  {
                    id: "ar",
                    type: "area",
                    indent: 0,
                    title: "Conditional case",
                    visibleWhen,
                    regions: [{ id: "mi", type: "math", source: "F := 22 kN", indent: 0 }],
                  },
                ],
              },
            ],
          },
        ],
      });
    const html = (content: WorksheetContent) =>
      renderToStaticMarkup(
        createElement(ExportDocument, { title: "T", content, results: evaluateForExport(content), options: OPTS }),
      );
    expect(html(areaDoc("show == 1"))).not.toContain("Conditional case");
    expect(html(areaDoc("show == 0"))).toContain("Conditional case");
    // Broken condition → visible-by-default, same as the canvas.
    expect(html(areaDoc("nonsense >"))).toContain("Conditional case");
  });

  it("prints a lock-hidden area as its title plus a hidden note, not its math", () => {
    const content = parseContent({
      version: 1,
      rows: [
        {
          id: "r1",
          columns: 1,
          cells: [
            {
              regions: [
                {
                  id: "ar",
                  type: "area",
                  indent: 0,
                  title: "Proprietary check",
                  locked: true,
                  lockHidesContent: true,
                  regions: [{ id: "mi", type: "math", source: "k := 42", indent: 0 }],
                },
              ],
            },
          ],
        },
      ],
    });
    const html = renderToStaticMarkup(
      createElement(ExportDocument, { title: "T", content, results: evaluateForExport(content), options: OPTS }),
    );
    expect(html).toContain("Proprietary check");
    expect(html).toContain("locked and hidden");
    expect(html).not.toContain("42");
  });

  it("renders a solve block with its solved value computed in Node", () => {
    const content = parseContent({
      version: 1,
      rows: [
        {
          id: "r1",
          columns: 1,
          cells: [
            {
              regions: [
                { id: "s1", type: "solve", indent: 0, algorithm: "find", guesses: [{ var: "x", value: "2" }], constraints: ["x^2 = 9"] },
              ],
            },
          ],
        },
      ],
    });
    const html = renderToStaticMarkup(
      createElement(ExportDocument, { title: "Solve", content, results: evaluateForExport(content), options: OPTS }),
    );
    expect(html).toContain("Solve block");
    expect(html).toContain("converged");
    expect(html).toMatch(/\b3\b/); // x = 3
  });

  it("adds region outlines when borders are on", () => {
    const off = render({ ...OPTS, borders: false });
    const on = render({ ...OPTS, borders: true });
    const count = (s: string) => (s.match(/1px solid #E2E5EA/g) ?? []).length;
    expect(count(on)).toBeGreaterThan(count(off));
  });
});

describe("exportOptionsSchema", () => {
  it("accepts the defaults", () => {
    expect(exportOptionsSchema.safeParse(DEFAULT_EXPORT_OPTIONS).success).toBe(true);
  });
  it("rejects an unknown format", () => {
    expect(exportOptionsSchema.safeParse({ ...DEFAULT_EXPORT_OPTIONS, format: "rtf" }).success).toBe(false);
  });
});

describe("isExportAllowed", () => {
  it("lets owners and editors export regardless of the workspace setting", () => {
    expect(isExportAllowed("owner", false)).toBe(true);
    expect(isExportAllowed("editor", false)).toBe(true);
  });
  it("gates viewers and commenters on the workspace setting", () => {
    expect(isExportAllowed("viewer", false)).toBe(false);
    expect(isExportAllowed("viewer", true)).toBe(true);
    expect(isExportAllowed("commenter", false)).toBe(false);
    expect(isExportAllowed("commenter", true)).toBe(true);
  });
  it("denies an absent or unknown role", () => {
    expect(isExportAllowed(null, true)).toBe(false);
    expect(isExportAllowed("stranger", true)).toBe(false);
  });
});
