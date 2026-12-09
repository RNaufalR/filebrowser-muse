# Storage Provider Security — Phase 7.4

Threat model per provider. Controls marked **[implemented]** exist in
`storage/provider` and are covered by tests named in §5; controls
marked **[required]** are prerequisites for any future deployment
wiring and are not claimed today.

## 1. All providers

- No credential is ever written to the audit log, the application
  log, an API response, or browser storage. The provider layer holds
  credentials only in memory in its config struct; `SFTPConfig` has a
  redacting `String()`/format implementation so accidental `%v`
  logging shows `Password: ***`. **[implemented + tested]**
- No permission/scope bypass: providers only *construct* confined
  filesystems; rules, permissions and share checks remain in the
  handlers exactly as before. A provider bug must fail closed
  (construction error), never fall back to a wider scope.
  **[implemented]**
- Path traversal: lexical confinement via `BasePathFs` on every
  provider; the local provider additionally has the ScopedFs symlink
  guard. Contract tests attempt `../` escapes against both
  implemented providers. **[implemented + tested]**
- Cross-user isolation follows from per-user scoped construction —
  the same mechanism the server has always used — and is covered by
  the contract test running two scopes side by side. **[tested]**

## 2. SFTP (implemented provider)

- **Host key verification is mandatory and fail-closed.** The config
  requires `HostKeyFingerprint` (SSH SHA256 fingerprint, as shown by
  `ssh-keyscan`/`ssh-keygen -lf`). The dial callback computes the
  presented key's fingerprint and rejects any mismatch; there is no
  auto-trust / trust-on-first-use path and no way to configure the
  check away. **[implemented + tested: wrong fingerprint and wrong
  password are both rejected in tests]**
- Credentials: password or private key (PEM bytes or key file path).
  Key passphrases are supported via the config; secrets are never
  logged (see §1). **[implemented]**
- Transport: SSH encrypts the channel; there is no plaintext mode to
  configure. Host/port are validated (non-empty host, 1–65535 port)
  before dialing. **[implemented]**
- Timeouts/lifecycle: dial uses `net.DialTimeout` with the configured
  timeout (default 10 s). Each `ScopedFs` call dials a fresh
  connection — simple and leak-free at the provider layer, at a
  per-call cost; a deployment **must** add pooling/reconnect policy
  **[required]**.
- Symlink policy (explicit): the local ScopedFs escape guard cannot
  evaluate remote symlink targets (it resolves host paths), so the
  SFTP provider ships **lexical confinement only** and declares
  `SymlinkGuard: false`. Deployments that allow untrusted symlink
  creation inside a scope **must** additionally confine the account
  server-side (e.g. OpenSSH `ChrootDirectory` + `ForceCommand
  internal-sftp`) **[required]**. This is a real, documented
  downgrade versus local — not a silent one.
- No shell: the provider opens only SFTP sessions; it never requests
  a shell or executes remote commands. **[implemented by
  construction]**
- Known limitation: `pkg/sftp` request cancellation is
  connection-bound (design doc §3); a hung server can hold an
  operation until TCP failure. The dial timeout bounds connection
  setup, not individual packets.

## 3. S3-compatible (deferred — requirements recorded)

From the Phase 7 brief, binding on any future implementation:
credentials server-side only, never in frontend/browser/API
responses; TLS required for remote endpoints; endpoint validation
against SSRF (allowlist or strict parsing + private-range policy);
bucket+prefix scoping per deployment/user; public access off by
default; signed URLs short-lived; failed multipart uploads must be
cleaned up (lifecycle rule + abort); **ETag is not a content
checksum** (multipart ETags are composite) — integrity checks must
use explicit checksums; no secret in logs.

## 4. WebDAV as backend (deferred — requirements recorded)

TLS for remote connections; credentials must not leak across
redirects (strip auth on cross-host redirect); strict URL/path
encoding for special characters; bounded recursion depth for PROPFIND
listings; ETag/locking semantics are per-server and must be probed,
not assumed; treat server variance as the default, capability-probe
at connect time.

## 5. Test evidence (this phase)

In `storage/provider`:
`TestContractLocal`, `TestContractSFTP` (includes traversal attempts,
scope isolation, recursive-delete-actually-deletes),
`TestSFTPRejectsWrongHostKeyFingerprint`,
`TestSFTPRejectsWrongPassword`, `TestSFTPConfigRedactsSecrets`
(password and key material absent from formatted config and from
error strings on failed dial).
