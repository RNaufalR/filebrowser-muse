/**
 * Model for the safe archive preview (doc Phase 5).
 *
 * Mirrors the JSON returned by GET /api/archive (http/archive.go).
 * The endpoint reads only ZIP central-directory metadata; entry
 * contents are never fetched by the client either — this module is
 * pure presentation logic over that metadata.
 */

export interface ArchiveEntry {
  name: string;
  isDir: boolean;
  compressedSize: number;
  uncompressedSize: number;
  modified: string;
  isSymlink: boolean;
  unsafePath: boolean;
}

export interface ArchiveListing {
  path: string;
  entries: ArchiveEntry[];
  totalEntries: number;
  totalFiles: number;
  totalDirs: number;
  totalCompressed: number;
  totalUncompressed: number;
  truncated: boolean;
  suspiciousRatio: boolean;
}

/**
 * Presentation order for the entry list: directories first (so the
 * folder structure reads top-down), then files, each group ordered by
 * full entry name. Returns a copy; the server's order is untouched.
 */
export function sortArchiveEntries(entries: ArchiveEntry[]): ArchiveEntry[] {
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/** Number of entries carrying at least one warning flag. */
export function countFlaggedEntries(listing: ArchiveListing): number {
  return listing.entries.filter((e) => e.isSymlink || e.unsafePath).length;
}
