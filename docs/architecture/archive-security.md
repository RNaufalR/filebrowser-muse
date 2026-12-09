# Archive Preview Security

Threat model and enforced limits for `GET /api/archive`
(`http/archive.go`), added in doc Phase 5. The endpoint exists so a
user can inspect a ZIP archive's contents before deciding to
download it. It is an *inspection* feature: extraction is out of
scope and no extract action exists in the UI.

## What the endpoint does — and never does

Does:

- Authenticates with the standard JWT flow (`withUser`) and resolves
  the path through the user's scoped filesystem and rule checker
  (`files.NewFileInfo` with `Checker: d`), exactly like the resource
  and raw handlers.
- Opens the archive read-only and parses the ZIP **central
  directory** with `archive/zip`, reading only `FileHeader` records.

Never:

- Opens, reads, decompresses or executes any entry's contents.
- Writes anything to disk (no temp files, no extraction).
- Follows symlinks (the scoped filesystem confines the archive file
  itself; entry symlinks are only *flagged*).
- Recurses into nested archives.

Because only headers are parsed, classic payload attacks (malicious
file contents, script execution, macro execution) have no surface
here. The remaining risks are metadata-driven and are bounded
below.

## Enforced limits

| Limit | Value | Where |
|---|---|---|
| Archive file size | 512 MiB | `maxArchiveBytes`, checked from file metadata before opening; oversize → HTTP 413 |
| Entries returned | 2000 | `maxArchiveEntries`; totals still cover all headers and the response sets `truncated: true` |
| Metadata processed | central directory only | `zip.NewReader` parses the end-of-central-directory and header records; entry data is never touched |
| Aggregate compression ratio flag | > 100:1 | `suspiciousRatio: true` — advisory warning only, since nothing is decompressed |
| Request scope | caller's user scope + rules | `NewFileInfo` checker + scoped FS; out-of-scope paths fail (404 in tests) |
| Auth | valid JWT required | `withUser`; missing token → 401 |

## Entry-name handling

Entry names are attacker-controlled strings. They are returned to
the UI as data (rendered as text, never as HTML or as a path) and
are flagged `unsafePath` when they would escape an extraction root:

- absolute paths (`/…`, `\…`),
- drive-letter forms (`C:…`),
- any `..` path segment,
- any backslash (a separator on Windows extractors, inert but
  suspicious in a POSIX filename).

Symlink entries (mode bit from external attributes) are flagged
`isSymlink` so the UI can warn; the preview has no code path that
could follow them.

## Decompression bombs

A bomb's danger materialises only when something decompresses it.
This endpoint decompresses nothing, so the residual risk is a user
downloading and extracting the archive elsewhere. The aggregate
ratio flag (total uncompressed ÷ total compressed over all
headers) surfaces that risk before download. Per-entry ratios are
visible in the listing itself (both sizes are shown per entry).

## Malformed archives

Non-ZIP input, corrupt central directories and missing files
produce clean 400/404 responses (`not a valid zip archive`), never
panics: `archive/zip` errors are mapped, and the handler performs
no unchecked indexing of archive data.

## Test evidence (`http/archive_test.go`)

- `TestArchiveListsCentralDirectory` — valid archive, totals,
  sizes, no false flags.
- `TestArchiveFlagsUnsafeEntryNames` — `../`, absolute, nested
  `a/../../b`, drive-letter and backslash names flagged; a normal
  name is not.
- `TestArchiveFlagsSymlinkEntries` — `ModeSymlink` entries flagged,
  regular entries not.
- `TestArchiveTruncatesEntryList` — 2003 entries → 2000 returned,
  `truncated: true`, totals still 2003.
- `TestArchiveFlagsSuspiciousCompressionRatio` — 16 MiB of zeros
  (deflates to ~16 KiB) flagged.
- `TestArchiveRejectsCorruptAndNonZip` — corrupt ZIP → 400, non-ZIP
  extension → 400, missing file → 404.
- `TestArchiveRejectsOversizedArchive` — sparse 512 MiB + 1 file →
  413 before parsing.
- `TestArchiveRequiresAuthAndScope` — no token → 401; archive
  outside the user scope is not listed.

## Deferred

- tar / tar.gz / tar.xz … listing: streaming formats have no
  central directory; a metadata-only listing would require reading
  (and decompressing) the entire stream. Needs its own resource
  design (byte budget, early termination) before implementation.
- Extraction (safe-extract workflow with destination checks) is a
  separate feature and must reuse the `unsafePath` model defined
  here, plus the existing raw-download traversal defences in
  `http/raw.go`.
