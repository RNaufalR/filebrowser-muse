# Storage Migration — Phase 7.7 (DEFERRED)

No migration tooling is built in this phase, and no user data was
migrated anywhere. Moving a live scope between providers (e.g. local
→ SFTP) by hand-copying files is possible for an operator, but the
application provides no assisted migration, and none may be claimed.

Any future migration mechanism is accepted only if it provides, per
the Phase 7 brief:

1. **Dry-run first**, reporting object count and total estimated size
   before any byte moves.
2. **Conflict and metadata report**: name collisions, metadata that
   cannot be represented on the target (mode bits → S3/SFTP
   differences per the capability matrix), symlink handling decision
   per link.
3. **Per-object verification** where the target offers a trustworthy
   checksum (explicit content hashes — *not* S3 ETags), and per-object
   failure reporting; a copy that "completed" is not proof of a
   correct migration.
4. **No automatic source deletion**, ever; source retirement is a
   separate, manual, operator decision after verification.
5. **Documented recovery**: how to roll back to the source provider
   (which remains intact) at every stage, and how partial results on
   the target are identified and discarded.
6. Idempotent/resumable behaviour for large trees (KI-07 scale:
   hundreds of thousands of entries), with bounded memory — streaming,
   never whole-tree manifests in RAM.

Prerequisites: deployment wiring for remote providers
(`storage-provider-design.md` §5) must exist first; migration onto a
provider that cannot serve a deployment is meaningless.
