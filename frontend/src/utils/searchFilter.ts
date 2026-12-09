import { categoryOf } from "@/utils/fileTypes";
import type { TypeFilter } from "@/stores/preferences";

/**
 * Client-side filtering for the global search page (doc Phase 3).
 *
 * The backend search parser only understands `type:`/`case:` terms,
 * so the global page filters the recursive listing of the user's own
 * scope in the browser. Every filter here is combinable, and because
 * the input data comes from the scoped recursive endpoint, results
 * can never leave the user's scope.
 */

export const MB = 1024 * 1024;
export const DAY = 24 * 60 * 60 * 1000;

export type SizeFilter = "any" | "lt1" | "b1to10" | "b10to100" | "gt100";
export type DateFilter = "any" | "last7" | "last30" | "lastYear" | "olderYear";

export interface SearchFilters {
  query: string;
  type: TypeFilter | "all";
  size: SizeFilter;
  date: DateFilter;
  /** Raw user input, e.g. "pdf", ".pdf" or "PDF". */
  extension: string;
}

/** Normalise user input to a lower-case extension with a leading dot. */
export function normalizeExtension(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return "";
  return trimmed.startsWith(".") ? trimmed : `.${trimmed}`;
}

export function matchesExtension(
  entry: RecursiveEntry,
  normalizedExt: string
): boolean {
  if (!normalizedExt) return true;
  // Folders have no extension; an extension filter excludes them.
  if (entry.isDir) return false;
  return entry.name.toLowerCase().endsWith(normalizedExt);
}

export function matchesSize(entry: RecursiveEntry, size: SizeFilter): boolean {
  if (entry.isDir || size === "any") return true;
  switch (size) {
    case "lt1":
      return entry.size < MB;
    case "b1to10":
      return entry.size >= MB && entry.size < 10 * MB;
    case "b10to100":
      return entry.size >= 10 * MB && entry.size < 100 * MB;
    case "gt100":
      return entry.size >= 100 * MB;
    default:
      return true;
  }
}

export function matchesDate(
  entry: RecursiveEntry,
  date: DateFilter,
  now: number
): boolean {
  if (date === "any") return true;
  const age = now - +new Date(entry.modified);
  switch (date) {
    case "last7":
      return age <= 7 * DAY;
    case "last30":
      return age <= 30 * DAY;
    case "lastYear":
      return age <= 365 * DAY;
    case "olderYear":
      return age > 365 * DAY;
    default:
      return true;
  }
}

export function filterSearchEntries(
  entries: RecursiveEntry[],
  filters: SearchFilters,
  now: number = Date.now()
): RecursiveEntry[] {
  const q = filters.query.toLowerCase();
  const ext = normalizeExtension(filters.extension);
  return entries.filter((entry) => {
    if (q && !entry.name.toLowerCase().includes(q)) return false;
    if (filters.type !== "all") {
      const category = categoryOf({ isDir: entry.isDir, name: entry.name });
      if (category !== filters.type) return false;
    }
    return (
      matchesExtension(entry, ext) &&
      matchesSize(entry, filters.size) &&
      matchesDate(entry, filters.date, now)
    );
  });
}
