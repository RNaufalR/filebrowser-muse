# Version history — feasibility audit and decision (doc Phase 6)

Decision: **DEFERRED.** Version history is *not* implemented in
Phase 6. This document is the required feasibility audit: it compares
the design options against this codebase's actual storage reality,
shows why the limited design sketched in the execution plan cannot
be guaranteed safe here today, and lists the prerequisites that
would make a future implementation honest.

## Options vs. this codebase's reality

| Approach | Needs | Reality here |
|----------|-------|--------------|
| Filesystem snapshots (ZFS/btrfs) | CoW filesystem under the data root | Data roots are arbitrary user directories on arbitrary filesystems, accessed through afero. No snapshot capability can be assumed or invoked portably. |
| CoW / reflink copies | `FICLONE` support + non-abstracted FS access | afero abstracts the FS precisely so scopes can be virtualised (BasePathFs, scoped wrappers). Reflink is not expressible through that abstraction and is not portable. |
| Content-addressed store | Hashing every write + dedup index + GC | Viable in principle, but it is a new storage subsystem (index consistency, GC, quota) — a project of its own, not a hook. |
| DB + blob store | Blob directory + metadata DB | The storm/bolt DB holds small records; multi-MB blobs belong on disk. Placement is the problem (see below). |
| Provider-native versioning (S3/GCS) | Object-storage backend | There is none; the only backend is the local FS via afero. |
| Pre-write snapshot copies (the plan's limited design) | One choke point for writes, atomic writes, a safe blob location, locking | **None of the four prerequisites fully holds** — detailed below. |

## Why the limited design fails its own safety bar here

The plan's sketch: hook the resource write path, snapshot the
pre-write content into a non-dot directory inside the scope (the
trash pattern), keep JSON metadata, cap retention at 10 versions and
64 MiB, restore via copy with a recovery snapshot first. Auditing the
write surface shows four independent blockers:

### 1. There is no single write path — coverage would be misleading

Writes reach file content through at least four distinct handlers,
with different semantics:

- `PUT /api/resources` (`resourcePutHandler`) — editor saves,
  existing files only;
- `POST /api/resources?override=true` (`resourcePostHandler`) —
  fallback uploads, truncate-and-write in place;
- **TUS**: `tusPostHandler` truncates the target with `O_TRUNC` *at
  session creation* (`http/tus_handlers.go`), content arrives later
  via PATCH chunks — a "pre-write snapshot" hook would have to live
  in session creation, and sessions that are never completed still
  produce a "version" event;
- `PATCH /api/resources` rename with an existing destination
  (`resourcePatchHandler`) — silently overwrites the destination.

Add hook-driven writes (command runner, when enabled) and any
out-of-band modification of the data root (another program, a shell,
a sync tool), which no in-app hook can ever see. A version list that
covers *most* writes but silently misses others is worse than none:
users would trust it exactly when it matters (after an overwrite the
system didn't observe). The plan itself names this failure mode as a
deferral trigger.

### 2. Writes are not atomic and there is no write locking

`files.FileInfo.Write` streams content directly to the final path
(no temporary file + rename). The resource handlers take no per-path
lock (the only mutex-protected store in the codebase is the trash
store from fork Phase 3). Consequences:

- A snapshot taken while another write to the same file is in flight
  can capture **torn content** — half old, half new — and present it
  as a restorable version.
- The required guarantee "two concurrent writes do not corrupt the
  version list" cannot be honestly given without introducing locking
  across *all* write paths, including TUS chunk assembly. That is a
  files-layer refactor, not a Phase 6 unit.

### 3. There is no safe place for the blobs

The trash pattern (a store inside the served tree) does not transfer:

- **Inside the owner's scope**: version blobs become part of every
  recursive surface — global search, the duplicate finder and folder
  sizes all walk the whole tree. At large scope sizes this class of
  full-tree enumeration has already caused a production incident in
  this fork (the Phase 2 tree-picker collapse at a home-sized root).
  Worse, the scope owner can browse, move or delete the blob
  directory, so versions are not tamper-resistant even against the
  user they protect — and a restore endpoint would have to carefully
  re-validate paths the user can manipulate.
- **Outside every scope** (e.g. under the config directory): scoped
  users can no longer reach their own version store through the
  scoped FS at all, so listing/restore needs a parallel storage
  service with its own permission model, configuration surface and
  quota accounting. That is precisely the "separate architectural
  project" the plan describes.

### 4. Cost is real even with the caps

The 64 MiB skip threshold and 10-version cap bound the worst case,
but every editor save of a 60 MiB file still doubles write I/O and
disk usage on a storage backend that is, by design, "whatever
directory the admin pointed at" — including nearly-full disks, where
a failed snapshot must never be allowed to fail (or corrupt) the
user's actual write. Error semantics for that interaction need
design, not a hook.

## Prerequisites for a future safe implementation

1. A dedicated version store **outside** served scopes, with its own
   configuration, quota and admin surface.
2. A single write gateway (or per-path locking) in the files layer
   covering PUT/POST/TUS/rename-overwrite uniformly, so coverage can
   be stated truthfully — including an explicit statement about
   out-of-band writes.
3. Atomic write-then-rename for resource writes, so snapshots are
   never torn.
4. Enumeration surfaces (search, sizes, duplicates) rooted in user
   scopes only — automatically satisfied by (1).
5. Retention, actor attribution (from the authenticated request
   context) and audit events (`version.created`, `version.restored`)
   designed with the store, plus restore creating a recovery snapshot
   through the same gateway.

Until (1)–(3) exist, shipping the in-scope snapshot design would
mean claiming a safety property the system cannot keep. **Deferred,
with the design space and blockers documented above** (KI-24).
