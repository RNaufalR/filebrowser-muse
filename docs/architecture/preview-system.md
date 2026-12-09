# Preview System

State after doc Phase 5 (2026-12-09), verified from the code on
branch `muse/modern-filebrowser`. Runtime rendering is not covered:
no browser is available in this environment (KI-16), so behaviour
claims are code-level plus unit/source-contract tests.

## How a file reaches a preview

1. The listing/resource API returns a `FileInfo` whose `type` is
   derived server-side in `files/file.go` (extension table, with
   optional header-based detection when `TypeDetectionByHeader` is
   enabled — the server MIME-guesses from the first bytes instead of
   trusting the extension alone).
2. `Preview.vue` branches on that type plus a few extension checks
   (PDF, EPUB, CSV, ZIP).
3. Bytes are served by `GET /api/raw` (`http/raw.go`, `withUser`,
   requires `Perm.Download`): `Content-Disposition: inline` when
   `inline=true`, plus `Content-Security-Policy: script-src 'none'`,
   `X-Content-Type-Options: nosniff` and range support via
   `http.ServeContent`. Served content therefore cannot run scripts
   in the app's origin even if a preview embeds it.
4. The global CSP (`http/headers.go`) includes
   `frame-ancestors 'self'`: same-origin embedding of previews
   (including the PDF `<object>`) is allowed, cross-origin framing
   is not. This was verified against the PDF branch: the object is
   same-origin, so the Phase 1 header does not break it.

## Format matrix

| Format | Renderer | Limits | Dependencies | Notes |
|---|---|---|---|---|
| Images (jpg/png/gif/webp/…) | `ExtendedImage` (zoom/pan) | thumbnails via `/api/preview` | `vue-lazyload` | metadata bar added in Phase 5 (below) |
| TIFF/DNG/RAW-ish (tif/dng/cr2/nef) | `ExtendedImage` + UTIF decode | full file fetched by XHR | `utif` | pre-existing |
| Audio | native `<audio>` | — | — | subtitles n/a |
| Video | VideoPlayer (video.js) | — | `video.js` + plugins | subtitles via `/api/subtitle` |
| PDF | browser-native viewer in `<object>` | browser's own streaming | none | see decision below |
| EPUB | vue-reader | — | `epubjs`, `vue-reader` | progress persisted locally |
| CSV | `CsvViewer` | **5 MiB** hard cap (`CSV_MAX_SIZE` in Preview.vue) | `csv-parse` | pagination/search/sort added in Phase 5 |
| ZIP | `ArchiveViewer` | 512 MiB archive, 2000 entries listed | Go `archive/zip` | metadata-only, see `archive-security.md` |
| Text/code/Markdown | Editor view (Ace) + rendered Markdown | editor limits | `ace-builds`, `marked`, DOMPurify | not part of Preview.vue |
| Everything else (`blob`) | no-preview fallback | — | — | offers download / open-file |

## PDF decision: keep the native viewer, defer PDF.js

The native viewer already provides page navigation, zoom,
fit-to-width and text search, and streams pages progressively —
at zero bundle cost.

`pdfjs-dist` was evaluated (figures are npm registry metadata
estimates, the package was **not** installed): the published
package is roughly **30–37 MB unpacked**; the production runtime
alone (`build/pdf.min.mjs` + `build/pdf.worker.min.mjs`) is
roughly **2.4–3 MB of JavaScript before gzip (~0.9–1 MB gzipped)**,
plus per-page canvas rendering code we would have to write and
maintain. What it would buy over the native viewer is page
thumbnails and a fully self-controlled UI. That does not justify
~1 MB gzipped on every load for a self-hosted file manager today.

Implemented instead: an always-available open-in-new-tab action for
PDFs, a fallback bar under the embed, and a real fallback body
inside the `<object>` for browsers that cannot embed PDFs.
**Page thumbnails are therefore NOT available and are not claimed.**
Revisit PDF.js if a concrete requirement (thumbnails, uniform
cross-browser rendering, in-app text extraction) outweighs the
bundle cost; record the measured numbers then.

## Image metadata & EXIF (Phase 5)

`ImageMetaBar` under the image preview shows: format (from the
server type/extension), file size, natural dimensions (loaded from
the full file, skipped above 64 MiB) and, for JPEG only, EXIF data
from `utils/exif.ts` — a small dependency-free TIFF reader
(orientation, make, model, capture date).

Privacy rules, enforced in the parser, not just the UI:

- GPS **coordinates are never read**. The parser only detects that
  a non-empty GPS IFD exists and returns `hasGPS`; the UI shows a
  "contains location data" badge without values.
- No image bytes leave the device; EXIF is fetched with a 256 KiB
  ranged request against the user's own server.
- The original file is never modified; orientation is displayed,
  not applied (browsers already honour it via
  `image-orientation: from-image`).
- Non-JPEG formats show only what is known (format/size/dimensions);
  no EXIF is invented for PNG/WebP.

## CSV (Phase 5)

The parser remains `csv-parse` (a real quoted-field parser: quotes,
`""` escapes and embedded newlines are handled; pinned by tests).
First row is the header; delimiter is user-selectable
(comma/semicolon/both/tab). The **5 MiB cap stays**: raising it
without a streaming parser would put unbounded data in the JS heap.
Within the cap, the loaded dataset now supports 100-row
pagination, cross-cell search and copy-sorting by column
(numeric-aware, non-mutating).

XLSX is **not** CSV: it is a ZIP-based binary format and is not
previewed (see Office below).

## Office formats (DOCX/XLSX/PPTX): DEFERRED

No preview is offered and no mock preview exists. Options assessed:

| Option | Assessment |
|---|---|
| Browser-side parsers (e.g. docx/xlsx JS libs) | Large bundles, partial fidelity, spreadsheets libs alone are ~1 MB+; documents are processed in the page's memory with no isolation. |
| Server-side conversion (LibreOffice headless) | Best fidelity, but a heavy native dependency and a converter that processes untrusted files. **Not installed automatically.** |
| External viewer services | Rejected: sends user files to third parties. |

If server conversion is ever adopted, deployment requirements are:
dedicated unprivileged service account, process isolation (separate
container/VM or equivalent sandbox), CPU/RAM/wall-clock limits per
conversion, input size caps, a private temp directory with
guaranteed cleanup, macros disabled, and output treated as
untrusted content served with the same `script-src 'none'`
posture as `/api/raw`. Until those exist, Office files fall back
to the no-preview/download path.

## Preview registry: deliberately not abstracted (yet)

Preview dispatch lives in one `v-if` chain in `Preview.vue` plus
the server type table in `files/file.go`. With ~9 branches in a
single component, a registry/adapter layer would add indirection
without removing duplication — the branches share almost no logic
beyond the URL helpers. The branch set is pinned by
`preview-branches.test.ts`; if branches start being contributed
independently (or a second consumer of the mapping appears),
extract a `type → component` registry then.

## Unsupported / not claimed

- PDF page thumbnails, in-app PDF text search UI, rotation.
- Video/PDF server-generated thumbnails (items 29–30), image
  slideshow and EXIF display controls beyond the metadata bar
  (item 32 remainder).
- Archive extraction of any kind from the preview (item 34 is
  inspection only); tar-family archive listing.
- Office document previews (item set above).
