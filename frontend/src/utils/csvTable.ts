/**
 * Pure helpers for the CSV viewer's loaded dataset (doc Phase 5).
 *
 * They operate on rows already parsed and already in memory — the
 * 5 MiB preview cap in Preview.vue is the memory guard and is not
 * changed here. Sorting always works on a copy: the parsed source
 * rows are never mutated, so toggling sort off restores the exact
 * original order and data.
 */

export const CSV_PAGE_SIZE = 100;

/** Case-insensitive substring match across every cell of a row. */
export function filterCsvRows(rows: string[][], query: string): string[][] {
  const q = query.trim().toLowerCase();
  if (q === "") return rows;
  return rows.filter((row) =>
    row.some((cell) => (cell ?? "").toLowerCase().includes(q))
  );
}

function compareCells(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  if (a !== "" && b !== "" && Number.isFinite(na) && Number.isFinite(nb)) {
    return na - nb;
  }
  return (a ?? "").localeCompare(b ?? "", undefined, { numeric: true });
}

/** Returns a sorted copy; the input array is left untouched. */
export function sortCsvRows(
  rows: string[][],
  column: number,
  dir: "asc" | "desc"
): string[][] {
  const factor = dir === "asc" ? 1 : -1;
  return [...rows].sort(
    (ra, rb) => factor * compareCells(ra[column] ?? "", rb[column] ?? "")
  );
}

export interface CsvPage {
  rows: string[][];
  page: number; // 1-based, clamped into range
  totalPages: number;
}

export function paginateCsvRows(
  rows: string[][],
  page: number,
  perPage: number = CSV_PAGE_SIZE
): CsvPage {
  const totalPages = Math.max(1, Math.ceil(rows.length / perPage));
  const clamped = Math.min(Math.max(1, page), totalPages);
  const start = (clamped - 1) * perPage;
  return {
    rows: rows.slice(start, start + perPage),
    page: clamped,
    totalPages,
  };
}
