/**
 * File access family — Mathcad's READPRN / READEXCEL / WRITEPRN over the
 * synchronous data registry (lib/calc/data-registry.ts). The engine never does
 * I/O: the app layer parses attachments into the registry BEFORE a pass, and
 * drains WRITEPRN's outbox after it — the functions themselves stay pure-ish
 * (registry reads are deterministic within a pass), so client, worker, and
 * Node export agree.
 */
import type { MathJsInstance } from "mathjs";
import { fail } from "./shared";
import { dataTableNames, getDataTable, putOutputTable } from "../data-registry";

type Fn = (...args: unknown[]) => unknown;

export function makeFileioFunctions(math: MathJsInstance): Record<string, Fn> {
  const nameOf = (v: unknown, fn: string): string => {
    if (typeof v !== "string" || v.trim() === "") {
      fail("domain", `${fn} needs the attachment's name as text.`, `Write ${fn}("data.csv").`);
    }
    return v.trim();
  };

  const read = (v: unknown, fn: string): unknown => {
    const name = nameOf(v, fn);
    const table = getDataTable(name);
    if (!table) {
      const known = dataTableNames();
      fail(
        "undefined",
        `${fn}: no attachment named "${name}" is loaded.`,
        known.length > 0 ? `Available: ${known.join(", ")}.` : "Attach the data file to this worksheet first.",
      );
    }
    // A single column flattens to a vector, like a table range would.
    if (table.every((r) => Array.isArray(r) && r.length === 1)) {
      return math.matrix(table.map((r) => r[0]) as number[]);
    }
    return math.matrix(table as number[][]);
  };

  /** READPRN("name") — the parsed rows of a delimited-text attachment. */
  const READPRN = (v: unknown): unknown => read(v, "READPRN");
  /** READEXCEL("name") — the parsed grid of a spreadsheet attachment. */
  const READEXCEL = (v: unknown): unknown => read(v, "READEXCEL");
  /** READFILE("name") — either of the above; the app parses by extension. */
  const READFILE = (v: unknown): unknown => read(v, "READFILE");

  /** WRITEPRN("name", M) — queue M for export after the pass; returns M. */
  const WRITEPRN = (v: unknown, M: unknown): unknown => {
    const name = nameOf(v, "WRITEPRN");
    const rows = math.isMatrix(M)
      ? ((M as { toArray(): unknown[] }).toArray() as unknown[])
      : Array.isArray(M)
        ? M
        : [[M]];
    const grid = (Array.isArray(rows[0]) ? rows : rows.map((r) => [r])) as unknown[][];
    putOutputTable(name, grid);
    return M;
  };

  return { READPRN, READEXCEL, READFILE, WRITEPRN };
}
