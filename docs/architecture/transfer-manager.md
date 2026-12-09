# Transfer Manager — Architecture (doc Phase 4)

This document records the audited upload lifecycle, the transfer
manager built on top of it in doc Phase 4, and the capability
differences between the two transports. It only describes behaviour
that exists in the code on `muse/modern-filebrowser`.

## Audited lifecycle (before Phase 4)

Enqueue path: `Upload.vue` (file/folder picker) and drag & drop in
`FileListing.vue` → conflict preflight (`checkConflict`,
`frontend/src/utils/upload.ts`, against the destination listing;
recursive only for nested/folder uploads) → `ResolveConflict.vue`
(override / skip / rename for copy-move / decide individually) →
`handleFiles` → `useUploadStore().upload(...)`.

The old store (`frontend/src/stores/upload.ts`) kept only aggregate
counters. Up to 5 transfers ran concurrently (`UPLOADS_LIMIT`); each
file went through `files.post`, which dispatches to TUS when
applicable or to an XHR POST on `/api/resources` otherwise; directory
entries were plain POSTs. Progress was accumulated in a non-reactive
`rawProgress` and folded into reactive counters once per second.
There was **no per-item status, no pause, no per-file cancel, no
retry control, no history and no persistence**; abort was global
only, and an in-flight XHR upload could not be aborted at all.

## Server TUS lifecycle (`http/tus_handlers.go`)

- `POST /api/tus/<path>` creates the file, enforces `Perm.Create`,
  returns 409 when the target exists without `override=true`
  (which truncates and requires `Perm.Modify`), and registers the
  upload in an **in-memory** cache keyed by real path.
- The registration TTL is **3 minutes** (`http/upload_cache_memory.go`),
  touched every 2 s while a PATCH is streaming. On expiry the partial
  file is **deleted** through the uploader's scoped filesystem.
- `HEAD` returns `Upload-Offset` = the actual on-disk file size and
  `Upload-Length` from the registration; 404 once the registration
  is gone. This is true protocol-level resume.
- `PATCH` requires the offset to equal the current file size,
  appends, bounds the write to the declared length, and completes
  the registration at full length.
- `DELETE` terminates an upload and removes the partial file; it
  requires `Perm.Delete`. A user who can create but not delete
  cannot terminate — their partial is removed by TTL expiry instead.
- Consequence: server-side sessions do **not** survive a server
  restart, and an idle registration dies after ~3 minutes. A pause
  longer than that cannot resume; the client surfaces this as a
  failed/needs-attention state instead of silently restarting.

## The Phase 4 transfer manager

### Layers

1. **Drivers** — `frontend/src/api/transfer.ts`. One driver per file:
   - `TusTransferDriver`: wraps a single `tus.Upload`. `pause()` =
     `abort()` (no termination; server keeps partial + registration).
     `start()` again = resume; tus-js-client verifies the offset with
     HEAD before sending. `cancel()` = `abort(true)` (DELETE).
     The auth header is refreshed from the auth store on every start.
   - `ResourcesTransferDriver`: wraps one `XMLHttpRequest` POST.
     `supportsPause = false`; cancel aborts the request.
   - `createFileTransfer` picks the transport with the same rules as
     `files.post` (TUS if supported/applicable, resources otherwise).
2. **Queue store** — `frontend/src/stores/upload.ts`. Owns the item
   state machine, scheduling (still max 5 concurrent; tus
   `parallelUploads` stays 1), automatic retries, offline/online
   handling, aggregate counters for the header bar, and persistence.
3. **Panel** — `frontend/src/components/prompts/UploadFiles.vue`.
   Per-item status, accessible progressbar, per-item speed/ETA,
   transport-appropriate controls, re-select recovery flow, and a
   throttled `aria-live` announcer (terminal transitions only).

### Status model

`queued → preparing → uploading → completed | failed | cancelled |
paused | retrying | needs-attention`

- `paused`: only reachable for TUS items (explicit user pause or an
  offline event). Pausing frees the scheduler slot.
- `retrying`: a retryable failure (network, 408, 429, 5xx) waiting
  out exponential backoff (1 s → 2 s → 4 s, capped 30 s). At most 3
  automatic retries after the transport's own retries are exhausted;
  a TUS retry resumes the same server upload rather than re-POSTing.
- `needs-attention`: 401 (session expired — sign in, then resume),
  409 (conflict created after preflight), a missing File after
  reload, or a driver that could not be created.
- Directory entries run the same lifecycle minus progress (their
  size is unknown, so no percentage is ever shown for them).

### Honest numbers

Speed and ETA come from timestamped progress samples (≥2 samples
spanning ≥0.5 s, 6 s window; `frontend/src/utils/transferProgress.ts`).
When the data does not support a number, the UI shows nothing rather
than an estimate. Percentages are shown only when the total size is
known.

### Persistence and recovery

`localStorage["cloudvm.transfers.v1"]` stores **metadata only**: id,
name, destination path, type, transport, overwrite flag, byte counts,
timestamps, status, and the source file's name/size/lastModified
identity. No tokens, cookies, or file contents are ever stored
(the store never sees credentials; drivers read the JWT from the
auth store at request time).

After a reload, unfinished items are restored as `needs-attention`
with `hasFile = false`. The recovery flow asks the user to re-select
the file; the selection is accepted only when name, size and
lastModified all match the persisted identity. The transfer then
restarts **from byte zero** — the previous server session does not
survive a reload, and the UI says so (`transfers.interrupted`).
Terminal items are restored as history, capped at 50 entries, and
can be cleared.

### Fingerprint decision

`storeFingerprintForResuming` remains **false**, deliberately.
Enabling it would persist upload URLs keyed by file fingerprint in
browser storage so a later page load could look them up — but the
server registration is a 3-minute in-memory TTL entry that deletes
the partial file on expiry, so a recovered URL is almost always
dead, and persisting upload URLs extends the lifetime of a
capability URL beyond the page session for no working benefit.
Resume is therefore a within-session feature, verified against the
server offset on every resume.

### Capability matrix

| Capability | TUS | Resources fallback |
|---|---|---|
| Progress (bytes/%) | yes | yes |
| Pause | yes (server keeps partial) | **no** |
| Resume after pause | yes (HEAD offset check) | **no** — retry restarts at 0 |
| Cancel | yes (DELETE; needs delete perm, else TTL cleanup) | yes (XHR abort) |
| Automatic retry | internal (server-configured) + store-level resume | store-level, restart at 0 |
| Resume after page reload | no (by design, see above) | no |
| Conflict preflight | shared `checkConflict` flow for both transports | |

### Known limits

- Downloads are **not** in the queue: they are plain browser
  navigations (`window.open` on `/api/raw`) with no client-side
  byte stream to observe or control. The unified queue covers the
  transfers the client actually transports (uploads). See KI-12.
- A TUS cancel by a user without delete permission relies on the
  server's TTL eviction to remove the partial file.
- Conflict decisions are still made at enqueue time; a 409 raised
  mid-transfer lands in `needs-attention` rather than reopening the
  conflict dialog against a half-written state.
