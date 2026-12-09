# Storage Provider Capability Matrix — Phase 7.2

Statuses: **SUPPORTED** (implemented and contract-tested in this
phase), **PARTIAL** (works with documented semantic differences),
**UNSUPPORTED** (not available; features must degrade), **NOT
VERIFIED** (plausible but no test evidence — never presented as
supported).

"Local" = the reference provider (`afero.OsFs` + `files.ScopedFs`).
"SFTP" = the provider implemented in this phase (`storage/provider`,
afero `sftpfs` behind `BasePathFs`, contract-tested against an
in-process OpenSSH-protocol SFTP server on localhost). "S3" and
"WebDAV" were evaluated but **not implemented** in this phase (see
Decision).

| Capability | Local | S3-compatible | WebDAV (as backend) | SFTP |
|---|---|---|---|---|
| Listing | SUPPORTED | PARTIAL — no physical directories; "folders" are key prefixes, listing is prefix scan | PARTIAL — PROPFIND depth varies per server | SUPPORTED (contract test) |
| Streaming read | SUPPORTED | SUPPORTED (SDK streams) | PARTIAL (server-dependent) | SUPPORTED (contract test) |
| Range read | SUPPORTED (`Seek` + `ServeContent`) | SUPPORTED (Range GET) | PARTIAL (Range support varies) | SUPPORTED (`ReadAt`/`Seek`, contract test) |
| Write | SUPPORTED | SUPPORTED (PUT; multipart for large) | SUPPORTED (PUT) | SUPPORTED (contract test) |
| Atomic rename | SUPPORTED (same-filesystem `os.Rename`) | UNSUPPORTED — rename is copy+delete, non-atomic, two failure windows | PARTIAL — MOVE semantics server-dependent | PARTIAL — protocol rename is a single server op, but overwrite-of-existing-target and cross-directory behaviour are server-dependent; **no atomicity guarantee is claimed** |
| Copy | SUPPORTED (stream copy via `fileutils`) | PARTIAL (server-side copy exists but is a different API) | PARTIAL (COPY server-dependent) | PARTIAL — no protocol copy; stream copy through client (bandwidth cost), same as local `fileutils` behaviour |
| Delete (single) | SUPPORTED | SUPPORTED | SUPPORTED | SUPPORTED (contract test) |
| Recursive delete | SUPPORTED (`os.RemoveAll`) | PARTIAL (batched key deletes) | PARTIAL (recursive DELETE server-dependent) | PARTIAL — **`sftpfs.RemoveAll` is a no-op returning nil**; the provider implements recursive delete itself (walk + remove, deepest first) and contract-tests that the data is actually gone |
| Symlink | SUPPORTED (incl. ScopedFs escape guard) | UNSUPPORTED — no symlink concept | UNSUPPORTED/PARTIAL (no portable semantics) | PARTIAL — protocol can create/read links server-side, but the local ScopedFs escape guard **cannot** evaluate remote targets; provider relies on lexical BasePathFs confinement (see security doc) |
| Metadata (size, mtime) | SUPPORTED (+ POSIX mode bits) | PARTIAL — mtime is object metadata; mode bits do not exist; ETag is **not** a content checksum in general | PARTIAL (getlastmodified; mode bits absent) | PARTIAL — size+mtime SUPPORTED (contract test); mode bits best-effort via `Chmod`, server-dependent |
| Multipart / resumable upload | PARTIAL — no multipart, but hand-rolled TUS works because files are seekable | SUPPORTED natively (different mechanism than TUS; TUS-over-S3 is a separate design) | UNSUPPORTED in general | PARTIAL — TUS-style seek+append+truncate works at the Fs level (contract test covers seek/write/truncate), but the HTTP TUS layer keys registrations by local `RealPath()` and is **not** wired to this provider (see Deferred) |
| Locking | UNSUPPORTED (no per-path locks today — audit §3.6) | UNSUPPORTED (no standard lock) | PARTIAL (LOCK/UNLOCK exist; server support varies) | UNSUPPORTED (no portable lock in the protocol as used) |
| Native versioning | UNSUPPORTED (KI-24 stands) | PARTIAL — bucket versioning exists but is provider configuration, not an application feature | UNSUPPORTED in general | UNSUPPORTED |
| Trash / recycle | PARTIAL — frontend rename into `cloudvm-trash/` (KI-08), works on any Fs that supports rename+listing | NOT VERIFIED (would ride on rename=copy+delete semantics) | NOT VERIFIED | PARTIAL — the same frontend rename pattern works because rename+listing are supported; not separately contract-tested end-to-end |

## Decision (Phase 7.2)

- **Local filesystem** — reference provider; formalized, unchanged
  behaviour. Implemented and tested.
- **SFTP** — the one remote provider implemented this phase.
  Empirical feasibility, verified 2026-12-09 in this environment:
  `github.com/spf13/afero/sftpfs v1.15.0` resolves and downloads via
  the configured GOPROXY; its dependency graph is small
  (`github.com/pkg/sftp`, `github.com/kr/fs`,
  `golang.org/x/crypto` — the latter already in this module's graph),
  which justifies the addition. It is testable end-to-end against a
  real SFTP protocol server running in-process on localhost (no
  external account, no user data).
- **S3-compatible** — **DEFERRED with evidence**: the afero S3 backend
  (`github.com/spf13/afero/s3fs`) is not obtainable — it has no
  published module versions and the package is absent from the main
  afero module (`go get github.com/spf13/afero/s3fs@latest` →
  "does not contain package"). Writing a new S3 `afero.Fs` from the
  AWS SDK would be a large new dependency and a large new codebase —
  explicitly out of bounds for this phase ("no heavy dependency
  without justification"). A future phase should evaluate maintained
  S3 afero implementations or an SDK-native provider, plus a local
  S3-compatible test server.
- **WebDAV as a backend** — **DEFERRED**: no maintained afero WebDAV
  backend was verified obtainable, server behaviour varies widely
  (audit F1 also notes this codebase exposes no WebDAV at all), and
  credential/redirect semantics need per-server testing this phase
  cannot honestly claim.
