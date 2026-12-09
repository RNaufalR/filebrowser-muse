import { describe, expect, it } from "vitest";
import {
  countFlaggedEntries,
  sortArchiveEntries,
  type ArchiveEntry,
  type ArchiveListing,
} from "@/utils/archive";

function entry(partial: Partial<ArchiveEntry>): ArchiveEntry {
  return {
    name: "file.txt",
    isDir: false,
    compressedSize: 10,
    uncompressedSize: 20,
    modified: "2026-01-01T00:00:00Z",
    isSymlink: false,
    unsafePath: false,
    ...partial,
  };
}

describe("sortArchiveEntries", () => {
  it("puts directories first, then files, each name-sorted", () => {
    const input = [
      entry({ name: "z.txt" }),
      entry({ name: "docs/", isDir: true }),
      entry({ name: "a.txt" }),
      entry({ name: "assets/", isDir: true }),
    ];
    const sorted = sortArchiveEntries(input);
    expect(sorted.map((e) => e.name)).toEqual([
      "assets/",
      "docs/",
      "a.txt",
      "z.txt",
    ]);
  });

  it("does not mutate the input array", () => {
    const input = [entry({ name: "b" }), entry({ name: "a" })];
    sortArchiveEntries(input);
    expect(input.map((e) => e.name)).toEqual(["b", "a"]);
  });
});

describe("countFlaggedEntries", () => {
  it("counts symlink and unsafe entries once each", () => {
    const listing: ArchiveListing = {
      path: "/a.zip",
      entries: [
        entry({ name: "ok" }),
        entry({ name: "link", isSymlink: true }),
        entry({ name: "../evil", unsafePath: true }),
        entry({ name: "../link", isSymlink: true, unsafePath: true }),
      ],
      totalEntries: 4,
      totalFiles: 4,
      totalDirs: 0,
      totalCompressed: 40,
      totalUncompressed: 80,
      truncated: false,
      suspiciousRatio: false,
    };
    expect(countFlaggedEntries(listing)).toBe(3);
  });
});
