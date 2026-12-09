# Storage Architecture Audit — Phase 7.0/7.1

Audit date: 2026-12-09. Baseline: branch `muse/modern-filebrowser`,
HEAD `49380685` (Phase 6 final), tracked tree clean (only long-standing
untracked build artifacts `filebrowser-cloudvm{,2,3}`). Baseline tests
re-run sequentially before any change: `go test ./... -count=1` — all
packages ok; frontend Vitest **146/146**. This audit describes the code
as it actually is, not as earlier summaries assumed.

## 1. The one real abstraction: `afero.Fs` per user

There is exactly one storage abstraction for user file content, and it
is the third-party `github.com/spf13/afero` filesystem interface:

- `users.User.Fs` is an `afero.Fs` (`users/users.go:30`, field `Fs`,
  excluded from JSON). It is constructed lazily in `User.Clean`
  (`users/users.go:99`):

  ```go
  u.Fs = files.NewFs(afero.NewOsFs(), scope, followExternalSymlinks)
  ```

  where `scope = filepath.Join(serverRoot, user.Scope)`.
- `files.NewFs` (`files/scoped.go:43`) returns either a bare
  `*afero.BasePathFs` (when the operator enabled
  `FollowExternalSymlinks`) or the project's own `files.ScopedFs`.
- `files.ScopedFs` (`files/scoped.go`) wraps `*afero.BasePathFs` and,
  before every dereferencing operation, resolves the on-disk target
  with `filepath.EvalSymlinks` + `os.Lstat`/`os.Readlink` and refuses
  (`os.ErrPermission`) any symlink whose real target escapes the
  scope. **This guard is inherently local-OS**: it stats real paths on
  the host. It cannot be applied to a remote filesystem whose "real
  paths" are not local paths (see provider design).

Metadata about users, shares, settings and auth is **not** in the
filesystem abstraction at all: it lives in a Bolt DB via the `storage`
package (`storage/storage.go`, `storage/bolt/`), which is a different
"storage" concept (record storage, not file-content storage).

## 2. Operation → handler → storage path map

All paths below are `user.Fs` (afero) unless marked otherwise.

| Operation | Entry points | Storage path actually used |
|---|---|---|
| List directory | `GET /api/resources`, details panel, picker | `files.NewFileInfo` → `Fs.Stat`, `readDir` (`files/file.go:477`) via `Fs.Open`+`Readdir`; rules checker per entry |
| Recursive list | `GET /api/resources/recursive`, folder sizes, Recent, global search data | repeated `NewFileInfo` recursion / `afero.Walk` (`search/search.go:29`) — KI-07 scaling risk |
| Read file (streaming) | `GET /api/raw` (download & inline) | `Fs.Open`, then `http.ServeContent` (`http/raw.go:230`) — range support comes from `ServeContent` + `Seek` on the file |
| Range read | same as above; preview media | relies on `afero.File` implementing `io.Seeker` (true for OsFs; capability-dependent elsewhere) |
| Write file (editor save, upload fallback) | `PUT/POST /api/resources` | `Fs.OpenFile` with `O_CREATE|O_TRUNC|O_WRONLY`; non-atomic, no per-path lock |
| Create directory | `POST /api/resources` (trailing slash) | `Fs.MkdirAll` |
| Rename / move | `PATCH /api/resources` | `Fs.Rename` for files; `fileutils` copy+remove fallback in some paths |
| Copy | `PATCH /api/resources?action=copy` | `fileutils.Copy/CopyDir/CopyFile` (`fileutils/`) — stream copy through the same `afero.Fs`, no provider-native copy |
| Delete (single) | `DELETE /api/resources` | `Fs.Remove` |
| Delete recursive | `DELETE /api/resources` on dirs, bulk delete | `Fs.RemoveAll` — **for OsFs this is `os.RemoveAll`; semantics are implementation-defined per afero backend** (see §4) |
| File metadata | listings, details panel, properties | `Fs.Stat`/`LstatIfPossible` → `os.FileInfo`: size, mtime, **mode bits** (a local-FS concept surfaced to the UI) |
| Checksums | properties dialog (`?checksum=`) | `Fs.Open` + stream hash (`files/file.go:170`) |
| Upload (resumable) | `POST/HEAD/PATCH/DELETE /api/tus` | hand-rolled TUS (`http/tus_handlers.go`): `Fs.OpenFile` + `Seek` + `Write` + `Truncate` (lines 106, 245–273); registration cache is **in-memory, keyed by `file.RealPath()`**, 3-minute TTL |
| Import from URL | `POST /api/import` (Phase 3) | `Fs.OpenFile(O_CREATE|O_EXCL)` + stream copy (`http/import.go:88`) |
| Archive preview | `GET /api/archive` (Phase 5) | `Fs.Open`; uses `io.ReaderAt` when available, **otherwise reads the whole file into RAM** (`http/archive.go:144`) — safe only because of the 512 MiB cap and central-directory-only parsing |
| Share access | `GET /api/public/share`, public download | `http/public.go:93` **re-scopes** the owner's Fs: `files.NewFs(d.user.Fs, sharePath, …)` — nested BasePathFs/ScopedFs layering on the same backend |
| Thumbnails / previews | `GET /api/preview` | reads via user Fs; cache is `diskcache.FileCache` over `afero.NewOsFs()` rooted at a local cache dir (`cmd/root.go:180`); cache key includes `file.RealPath()` (`http/preview.go:158`) |
| Disk usage | `GET /api/usage` | `file.RealPath()` → `disk.UsageWithContext` on the **host filesystem** (`http/resource.go:526`) — meaningless for any non-local backend |
| Command working dir | `GET /api/command` (disabled by default, KI-04) | `d.user.FullPath(path)` (`http/commands.go:89`) — a real local path |
| Share owner matching | share admin checks | `filepath.Clean(owner.FullPath(link.Path))` string comparison (`http/share.go:123,135`) |
| Case-insensitivity probe | rule matching (`http/data.go:57`) | `server.CaseInsensitiveFs` probes `afero.NewOsFs()` at `server.Root` (`http/http.go:30`, `files/case.go`) |
| User home provisioning | signup/proxy/hook auth with `CreateUserDir` | `settings.MakeUserDir` creates dirs via `afero.NewBasePathFs(afero.NewOsFs(), serverRoot)` (`settings/dir.go:37`) — hard-coded local |
| Audit log | all `/api/*` (Phase 3/6) | `os.OpenFile` direct (`http/audit.go:49`), path from `FB_AUDIT_LOG` or CWD — server-side file, deliberately outside user scopes (KI-06) |
| Trash (Phase 3) | frontend `utils/trash.ts` | **no backend trash code**: the frontend renames into `cloudvm-trash/` through the normal PATCH API (KI-08) |

## 3. Assumptions baked into the current code

1. **Local OS paths are meaningful.** `FileInfo.RealPath()`
   (`files/file.go:209`) type-asserts the Fs to an interface exposing
   `RealPath(name)` and returns a host path; consumers include the TUS
   registration cache key, the preview cache key, disk usage, and
   `User.FullPath` (via `afero.FullBaseFsPath`). A remote backend
   breaks every one of these string consumers differently.
2. **Atomic rename within scope.** `Fs.Rename` on OsFs is
   `os.Rename`: atomic within one filesystem, `EXDEV` across devices.
   Scopes live under one server root today, so this holds locally; it
   is a *capability*, not a universal truth.
3. **Symlinks exist and can be guarded by resolving them locally.**
   ScopedFs's escape guard (see §1) is the security boundary for
   symlink attacks. A backend without local paths gets only lexical
   (BasePathFs) confinement unless the provider adds its own guard.
4. **`Seek`/`ReaderAt` are available.** Range downloads
   (`ServeContent`), TUS resume (Seek+Truncate) and fast archive
   inspection all assume seekable files.
5. **Mode bits are real.** Listings expose `os.FileMode`; permission
   display and some checks assume POSIX-ish semantics.
6. **No locking.** Concurrent writes to one path from two requests are
   last-writer-wins with possible interleaving; nothing in the stack
   serializes per-path writes. (This is also a Phase 6 versioning
   blocker, KI-24.)
7. **Server root is a local absolute path.** `cmd/root.go:200`
   `filepath.Abs(server.Root)`, `MakeUserDir`, the case probe and the
   diskcache root all treat the root as a host directory.

## 4. Notable findings

- **F1 — No WebDAV server exists in this codebase.** Earlier phase
  summaries listed WebDAV as a built-in; a full search of the backend
  finds no WebDAV handler or route. KI-11's hedge is hereby corrected:
  WebDAV is neither a storage backend nor an exposed protocol here.
- **F2 — `RemoveAll` semantics are backend-defined.** The project
  relies on afero's per-backend `RemoveAll`. At least one candidate
  backend (afero `sftpfs`, §Provider Feasibility) implements
  `RemoveAll` as a **no-op returning nil** — a silent-data-retention
  trap that any provider layer must defend against (the provider
  package implements recursive delete itself where the backend cannot
  be trusted to).
- **F3 — The share subsystem already re-scopes Fs values**
  (`http/public.go:93`), so a provider only has to produce a correctly
  scoped `afero.Fs` per user; share semantics sit above that line and
  do not change.
- **F4 — Favorites/tags/preferences are browser-local** (KI-21) and
  touch no storage backend; "favorites compatibility" is a non-issue
  for providers.
- **F5 — TUS is hand-rolled over `Fs.OpenFile`+`Seek`+`Truncate`**,
  not a library store; any backend claiming TUS support must prove
  seekable append+truncate, not just write.

## 5. Consequence for the design

The seam for a provider abstraction already exists and is narrow:
**whoever constructs `user.Fs`**. Everything above that seam (handlers,
shares, search, TUS, previews) consumes `afero.Fs` and does not need
to change for a new backend — except the §3 string-path consumers,
which are precisely the parts that must degrade or be redesigned
before a remote backend can serve a whole deployment. The provider
design (`storage-provider-design.md`) therefore formalizes the seam,
adds an explicit capability model, ships the local provider as the
reference implementation through the exact code path the server uses
today, and adds one remote provider *at the provider layer* with
contract tests — while listing full deployment wiring as a separate,
explicitly-scoped step.
