# Backup & Rollback Plan — File Browser modernization

Design only. Nothing in this plan has been executed against production,
and rollback has **not** been rehearsed in an isolated environment yet —
that rehearsal is a staging-phase task (`STAGING_DEPLOYMENT_PLAN.md`).

## What to back up (before any future deployment)

| Item | Source of truth | Notes |
|---|---|---|
| Database | `fb.db` (Bolt) in the install directory | Stop the process or copy via a quiesced moment; Bolt is single-writer |
| User configuration | Inside `fb.db` (users, settings) | Covered by the DB backup |
| Storage data | The served root tree | Files are never rewritten by the modernization itself; back up per existing user practice |
| Environment configuration | Start script / service definition (bind address, root, port) | Version it next to the binary |
| Secrets | Secure vault only | Never in the repository, never in this plan |
| Application binary | The currently running binary (cloudvm.3) | Keep the previous binary beside the new one, as was done for cloudvm.1→.2→.3 |
| Static assets | Embedded in the binary | No separate asset backup needed |

Pre-deployment checklist: DB backup checksum recorded, previous binary
preserved and executable, start script copied, backup stored outside the
served root.

## Rollback procedure (designed)

1. Stop the modernized process.
2. Restore the previous binary (cloudvm.3) in place of the new one.
3. Restore the start script if it was changed (the modernization requires
   no start-script changes, so normally skip).
4. Database: the only schema delta is additive (`Link.Created`), and the
   old binary ignores unknown fields — start the old binary on the
   existing DB first. Only if startup fails, restore the pre-deployment
   DB backup (accepting loss of changes made since deployment).
5. Start the old binary with the original flags; verify `/login` returns
   200 locally and through the tunnel, and that a known share still
   resolves.
6. Storage data needs no rollback: no file content or layout was changed
   by the new binary (trash folder semantics identical).

## Failure modes considered

- New binary fails to start → step 1–2 restores service in minutes.
- DB written by new binary unreadable by old → covered by step 4 fallback.
- Share links: hashes are unchanged for existing shares; links keep
  working on either binary. Shares *created* by the new binary use
  128-bit hashes — the old binary treats the hash as an opaque ID, so
  they also keep working after rollback.
- JWT sessions: `TokenVersion` semantics identical; users may be asked to
  log in again after a binary swap. Acceptable.

## Verification after rollback

Local HTTP 200 on `/login`, admin login succeeds, root listing renders,
one public share resolves, audit log continues appending.
