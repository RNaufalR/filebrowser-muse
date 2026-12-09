# Deployment Readiness — muse/modern-filebrowser

Static + local-test audit only. No production database, data, or process was
touched. Companion: `FINAL_GIT_AUDIT.md`, `BACKUP_ROLLBACK_PLAN.md`,
`STAGING_DEPLOYMENT_PLAN.md`.

## Database compatibility (Bolt / storm)

- Storage layer unchanged (`storage/bolt`, asdine/storm v3). No migration
  framework exists upstream and none was added.
- **Only one additive schema change since `877abba6`:**
  `share.Link.Created int64` (`json:"created,omitempty"`, Phase 6).
  - New binary reading old records: missing field decodes as `0`; the UI
    renders `0` as "—" (creation time unknown). Safe.
  - Old binary reading new records: unknown field ignored by the codec.
    Safe — a rollback binary remains able to open a database written by
    the modernized binary.
- `TokenVersion` (users) and `MaxDownloads`/download counter (shares) were
  introduced **before** the audit baseline (older Phases 1–3, already in
  production cloudvm.3) and are not changed by this branch.

## API compatibility

- Routes added, none removed or re-shaped:
  `GET /api/archive` (Phase 5), `GET /api/admin/overview` (Phase 8).
- Existing endpoints keep their contracts; Phase 6 only changed internals
  (hash entropy for *new* shares, purge correctness, rate limiting,
  `Cache-Control: no-store` on public share responses).
- Legacy shares created with 48-bit hashes keep working (KI-22); only new
  shares receive 128-bit hashes.

## Configuration & runtime assumptions

- No new required environment variables or config keys. The server runs
  with the same flags/config as cloudvm.3.
- Audit log path behaviour unchanged (Phase 3 semantics; keep it outside
  the served root where possible).
- Static assets are embedded/served exactly as before; the frontend build
  output is a drop-in replacement.
- Reverse-proxy/TLS assumptions unchanged: the app still serves plain HTTP
  on its bind address and expects TLS termination upstream (as with the
  current tunnel setup). Security headers added in Phase 1 are compatible
  with same-origin embedding (`frame-ancestors 'self'`).
- Startup/shutdown behaviour unchanged. TUS in-memory registrations and
  the 3-minute TTL cleanup are unchanged — a restart drops in-flight TUS
  sessions, exactly as in the current production build.

## Storage wiring limitations (Phase 7, status PARTIAL — unchanged)

Local filesystem remains the only deployment-wired provider, constructed
exactly as before (now via `storage/provider` local reference). The SFTP
provider is implemented and contract-tested at the provider layer only.
Blocking consumers for any remote-root wiring (from
`docs/architecture/storage-audit.md`): `files.FileInfo.RealPath()`
(TUS/preview cache keys), `disk.UsageWithContext`, command `FullPath`,
share-owner path matching, `CaseInsensitiveFs` probe, `settings.MakeUserDir`.
Do not deploy this branch with a remote root.

## Verdict inputs

- All automated tests that can run in this environment pass (see final
  report). Browser E2E is BLOCKED (no browser executable in the VM).
- Rollback is designed but **not yet rehearsed** in an isolated
  environment (`BACKUP_ROLLBACK_PLAN.md`).
- Conclusion: suitable to publish to GitHub and to deploy to an isolated
  staging environment; **not** cleared for production until staging smoke
  tests (the E2E substitute) pass and rollback has been rehearsed.
