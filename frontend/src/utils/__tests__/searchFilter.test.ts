import { describe, expect, it } from "vitest";
import {
  filterSearchEntries,
  matchesExtension,
  normalizeExtension,
  type SearchFilters,
} from "@/utils/searchFilter";

/**
 * Advanced-search filters (doc Phase 3): extension filter, filter
 * combination, and the scope guarantee — filtering is pure over the
 * scoped recursive listing, so nothing outside the input set (the
 * user's scope) can ever appear in the output.
 */

const NOW = Date.parse("2026-12-09T00:00:00Z");
const recent = "2026-12-08T00:00:00Z"; // 1 day before NOW
const old = "2025-01-01T00:00:00Z"; // > 1 year before NOW

const entry = (
  path: string,
  size = 0,
  modified: string = recent,
  isDir = false
): RecursiveEntry => ({
  path,
  name: path.split("/").pop()!,
  size,
  modified,
  isDir,
});

const ENTRIES: RecursiveEntry[] = [
  entry("/docs", 0, recent, true),
  entry("/docs/Report.PDF", 2 * 1024 * 1024),
  entry("/docs/notes.txt", 500),
  entry("/photos/cat.jpg", 5 * 1024 * 1024),
  entry("/photos/old.png", 200 * 1024 * 1024, old),
  entry("/backup/archive.zip", 50 * 1024 * 1024, old),
];

const base: SearchFilters = {
  query: "",
  type: "all",
  size: "any",
  date: "any",
  extension: "",
};

const run = (filters: Partial<SearchFilters>) =>
  filterSearchEntries(ENTRIES, { ...base, ...filters }, NOW).map((e) => e.path);

describe("normalizeExtension", () => {
  it("adds a leading dot and lower-cases", () => {
    expect(normalizeExtension("pdf")).toBe(".pdf");
    expect(normalizeExtension(".PDF")).toBe(".pdf");
    expect(normalizeExtension("  Zip ")).toBe(".zip");
    expect(normalizeExtension("")).toBe("");
  });
});

describe("matchesExtension", () => {
  it("matches case-insensitively and excludes folders", () => {
    expect(matchesExtension(ENTRIES[1], ".pdf")).toBe(true);
    expect(matchesExtension(ENTRIES[2], ".pdf")).toBe(false);
    expect(matchesExtension(ENTRIES[0], ".pdf")).toBe(false);
    expect(matchesExtension(ENTRIES[0], "")).toBe(true);
  });
});

describe("filterSearchEntries", () => {
  it("returns everything for empty filters (empty state handled by caller)", () => {
    expect(run({})).toHaveLength(ENTRIES.length);
    expect(run({ query: "no-such-name" })).toEqual([]);
  });

  it("filters by extension alone", () => {
    expect(run({ extension: "pdf" })).toEqual(["/docs/Report.PDF"]);
    expect(run({ extension: ".zip" })).toEqual(["/backup/archive.zip"]);
  });

  it("combines query + extension + size + date", () => {
    expect(
      run({ query: "cat", extension: "jpg", size: "b1to10", date: "last7" })
    ).toEqual(["/photos/cat.jpg"]);
    // same combination but the file is too old -> nothing
    expect(run({ extension: "png", date: "last7" })).toEqual([]);
    expect(run({ extension: "png", date: "olderYear" })).toEqual([
      "/photos/old.png",
    ]);
  });

  it("combines with the type category filter", () => {
    expect(run({ type: "archive" })).toEqual(["/backup/archive.zip"]);
    expect(run({ type: "image", extension: "png" })).toEqual([
      "/photos/old.png",
    ]);
  });

  it("never returns entries outside the provided (scoped) input set", () => {
    const scoped = ENTRIES.filter((e) => e.path.startsWith("/docs"));
    const out = filterSearchEntries(scoped, { ...base, query: "" }, NOW).map(
      (e) => e.path
    );
    expect(out.every((p) => p.startsWith("/docs"))).toBe(true);
    expect(out).not.toContain("/photos/cat.jpg");
  });
});
