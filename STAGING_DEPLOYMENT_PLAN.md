# Staging Deployment Plan — File Browser modernization

Plan only — staging has **not** been executed. Staging must be fully
isolated from production.

## Hard prohibitions

- No production database (`~/cloudstorage/fb.db`), no production storage
  root, no production credentials, no production domain/tunnel.
- Do not stop, replace, or share a port with the running cloudvm.3
  instance. Staging binds a different loopback port.

## Environment

- Separate directory (e.g. `~/staging/filebrowser/`), separate Bolt DB
  created fresh by the staging binary, separate storage root populated
  with synthetic files only.
- Separate admin account created for staging; credentials stored in the
  secure vault, never in this repository.
- Access via its own temporary tunnel (same pattern as production) or
  loopback-only; TLS is terminated by the tunnel/reverse proxy, as in
  production.
- Resource limits mirroring production constraints: run with the same
  memory-conscious settings used for builds; monitor RSS during smoke
  tests (the VM has ~8 GB RAM shared with other services).

## Procedure

1. Build the staging binary from `muse/modern-filebrowser` HEAD
   (sequential build, `go build -p 1`, frontend build as in CI-less
   local flow used throughout the program).
2. Start on a free loopback port with the staging root/DB.
3. Verify `GET /health` and the admin System Overview readiness checks
   report `ok`.
4. Run the smoke suite (this substitutes for the BLOCKED browser E2E —
   a human or a browser-capable agent executes it):
   login/logout, password change invalidates old session, navigate
   folders, upload (incl. pause/resume), download, rename, delete →
   trash → restore, create share (password + expiry + download limit),
   open share anonymously, revoke share → public 404, bulk revoke,
   ZIP preview, CSV preview, admin overview loads with real numbers,
   mobile viewport pass for touch targets and the details sheet.
5. Rehearse rollback per `BACKUP_ROLLBACK_PLAN.md` inside staging:
   swap back to the cloudvm.3 binary against the staging DB and repeat
   the login + share checks.
6. Record results; only then may a production decision be proposed.

## Exit criteria

All smoke items pass, rollback rehearsal passes, no new entries are
needed in `KNOWN_ISSUES.md`. Any failure returns the branch to
development — production remains on cloudvm.3 throughout.
