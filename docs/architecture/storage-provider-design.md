# Storage Provider Design — Phase 7.3

Implemented in `storage/provider`. This design formalizes the seam
that already existed (audit §5): providers produce a scoped
`afero.Fs`; everything above the seam is unchanged.

## 1. Interface shape

One small interface, capabilities as data — not a giant interface
that forces providers to fake operations they lack:

```go
type Provider interface {
    Name() string
    Capabilities() Capabilities
    // ScopedFs returns a filesystem confined to scope (a path in the
    // provider's own namespace) for one user. followExternal mirrors
    // the server setting; providers that cannot honour it must say so
    // in Capabilities and degrade explicitly.
    ScopedFs(scope string, followExternal bool) (afero.Fs, error)
}
```

Deliberately *not* separate Go interfaces for streaming/range/
multipart/versioning: the application consumes `afero.Fs` +
`afero.File`, whose optional interfaces (`io.Seeker`, `io.ReaderAt`,
`io.WriterAt`) are already the capability surface the handlers probe.
Splitting storage into five interfaces would duplicate that model and
force a handler rewrite. Instead, the differences that matter to
features are declared in `Capabilities` and checked explicitly:

```go
type Capabilities struct {
    SeekableFiles     bool // range reads, TUS-style resume, fast archive scan
    AtomicRename      bool // rename is atomic within a scope
    Symlinks          bool // links can exist at all
    SymlinkGuard      bool // out-of-scope symlink targets are refused (ScopedFs)
    NativeCopy        bool // provider-side copy (vs client stream copy)
    ModeBits          bool // POSIX mode bits are meaningful
    DiskUsage         bool // host-style total/used figures exist
    NativeVersioning  bool // provider keeps versions (never claimed today)
    HardLinkFreePaths bool // RealPath()/FullPath() strings are meaningful
}
```

Rules:

- A capability is `true` only where a contract test proves it.
- UI/API features check capabilities and degrade with an accurate
  message; they never render controls for capabilities that are
  absent (no mock support).
- Local: all true except `NativeCopy` (copies stream through
  `fileutils`, by design) and `NativeVersioning`.
- SFTP: `SeekableFiles` true (proven), `AtomicRename` false,
  `Symlinks` true but `SymlinkGuard` false (lexical confinement
  only), `ModeBits` true-but-best-effort → recorded false to avoid
  over-claiming, `DiskUsage` false, `HardLinkFreePaths` false.

## 2. Errors, paths, scope

- Providers return errors wrapped from the underlying backend;
  handlers keep translating with the existing `errToStatus` mapping
  (`os.ErrNotExist` → 404, `os.ErrPermission` → 403, …). Backends
  that surface foreign error types must map them at the provider
  boundary — sftpfs already surfaces `os`-flavoured errors via
  `pkg/sftp` status mapping in the tested paths.
- Path normalization stays where it already lives: handlers clean
  request paths (`path.Clean("/"+p)`), BasePathFs confines lexically,
  ScopedFs guards symlinks (local only). Providers do not invent a
  second normalization layer.
- Scope and authorization remain backend concerns *above* the
  provider: rules, permissions and share re-scoping are untouched.

## 3. Streaming, cancellation, concurrency

- Nothing in the provider layer buffers whole files: reads/writes are
  `io.Copy` streams end to end. (The one pre-existing exception,
  archive inspection's RAM fallback, is documented in the audit and
  bounded by the Phase 5 size cap.)
- SFTP connections are dialed with a bounded timeout
  (`SFTPConfig.Timeout`, default 10 s) over `net.DialTimeout`;
  request-level cancellation for long SFTP transfers is limited by
  the underlying `pkg/sftp` client (an in-flight packet waits for its
  response or connection failure) — recorded honestly in
  `storage-security.md`, not papered over.
- Concurrency: providers add no locking; the application's existing
  last-writer-wins semantics (audit §3.6) are unchanged and remain a
  documented limitation for every provider, local included.

## 4. The local provider is the reference — literally

`LocalProvider.ScopedFs` performs the exact construction the server
has always used — `files.NewFs(afero.NewOsFs(), scope, follow)` — and
`users.User.Clean` now calls it. Behaviour is unchanged by
construction, and the full pre-existing test suite plus the new
contract tests run against it.

## 5. What is intentionally NOT done in this phase

- **Deployment wiring for remote providers.** Selecting SFTP as a
  server's live root is *not* wired into `cmd`. Prerequisites, each
  found in the audit: `RealPath()`/`FullPath()` string consumers
  (TUS cache keys — adaptable; preview cache keys — adaptable; disk
  usage — must degrade; command working dir — must be disabled;
  share owner matching — needs an Fs-relative comparison),
  `filepath.Abs(server.Root)`, `MakeUserDir` provisioning,
  `CaseInsensitiveFs` probing, and per-user connection lifecycle
  management (the provider currently dials per `ScopedFs` call; a
  server needs pooling/reconnect policy). Until those land, SFTP is a
  tested provider-layer component, **not** a deployment option, and
  nothing in the UI or docs may claim otherwise.
- **Migration tooling** — deferred, see `storage-migration.md`.
- **Version history** — still deferred per Phase 6 / KI-24; the
  capability flag exists so a future provider with native versioning
  can be described honestly, and it is `false` everywhere today.
