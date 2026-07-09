/**
 * Worksheet data registry — the synchronous seam behind READPRN / READEXCEL /
 * WRITEPRN (same pattern as program-registry.ts: the app layer populates it
 * BEFORE recalculation, the engine reads it synchronously during, so the calc
 * pipeline stays pure and identical on client, worker, and Node export).
 *
 * The app layer parses worksheet attachments (CSV/PRN text, Excel sheets via
 * the existing `xlsx` dependency) into plain 2-D number/string arrays and
 * binds them here under the attachment's name. WRITEPRN output lands in a
 * separate outbox the app can persist/export after the pass. This module
 * deliberately imports nothing from ./math — no cycles.
 */

export type DataTable = unknown[][];

const inbox = new Map<string, DataTable>();
const outbox = new Map<string, DataTable>();

/** Bind (or replace) a named data table for READPRN/READEXCEL to read. */
export function setDataTable(name: string, table: DataTable): void {
  inbox.set(name, table);
}

/** Remove one table, or every table (worksheet switched). */
export function clearDataTable(name?: string): void {
  if (name === undefined) inbox.clear();
  else inbox.delete(name);
}

/** Replace the whole inbox (attachments changed). */
export function syncDataTables(tables: Map<string, DataTable>): void {
  inbox.clear();
  for (const [name, table] of tables) inbox.set(name, table);
}

/** The engine-side read — undefined when the name isn't bound. */
export function getDataTable(name: string): DataTable | undefined {
  return inbox.get(name);
}

/** Names currently readable (for error hints and the insert UI). */
export function dataTableNames(): string[] {
  return [...inbox.keys()];
}

/** WRITEPRN's landing zone; the app drains it after an evaluation pass. */
export function putOutputTable(name: string, table: DataTable): void {
  outbox.set(name, table);
}

/** Drain the outbox (returns and clears it). */
export function takeOutputTables(): Map<string, DataTable> {
  const out = new Map(outbox);
  outbox.clear();
  return out;
}
