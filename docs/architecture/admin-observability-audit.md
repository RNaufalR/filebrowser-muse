# Admin & Observability Audit (doc Phase 8.0–8.1)

Baseline verified before any Phase 8 change: branch
`muse/modern-filebrowser`, HEAD `2ba98391` (Phase 7 final), tracked
working tree clean (only the pre-existing untracked build artifacts
`filebrowser-cloudvm{,2,3}`), `go test ./...` green and frontend
Vitest **146/146**. All Phase 0–7 changes are intact.

## What already exists (do not rebuild)

### Admin frontend

| Surface | Location | Notes |
|---|---|---|
| Settings shell + nav | `frontend/src/views/Settings.vue` | Nav entries are permission-gated (`perm.share`, `perm.admin`). |
| Profile settings | `views/settings/Profile.vue` | Includes revoke-sessions (Phase 3). |
| Share management | `views/settings/Shares.vue` | Phase 6: summary strip, status, bulk revoke. |
| Global settings | `views/settings/Global.vue` | Route meta `requiresAdmin`. |
| User management | `views/settings/Users.vue`, `User.vue` | Route meta `requiresAdmin`; backed by `/api/users`. |
| Audit page | `views/files/Audit.vue` (`/audit`) | Admin-only notice; reads the audit log **through the files API** at a deployment-specific path (`/files/cloudstorage/audit.log`). That coupling is a deployment hack, not an API — Phase 8 does not extend it; the overview derives its security summary server-side instead. |
| Root dashboard | `views/Files.vue` (old project Phase 1) | Per-folder storage/count summary for the *current user's* root listing; not an admin surface. |

### Backend API

- Router: `http/http.go` (`NewHandler`), gorilla/mux. All API handlers
  go through `handle()` (`http/data.go`), which loads settings per
  request and writes the final status.
- Auth: `withUser` / `withAdmin` wrappers in `http/auth.go`
  (`withAdmin` = valid JWT + `Perm.Admin`, else 403; invalid token
  401). Admin-only precedent: `/api/users`, `/api/settings` PUT.
- Existing data endpoints relevant to an overview:
  - `GET /api/users` (admin) — full user list.
  - `GET /api/shares` — caller's shares (admin: all).
  - `GET /api/usage` (any user, own scope) — `disk.UsageWithContext`
    on the requested directory's real path (`http/resource.go:534`).
  - `GET /health` (`http/public.go:207`) — static `{"status":"OK"}`,
    always 200. **Liveness only**: it performs no dependency check
    and must not be described as readiness.

### Logging today

- stdlib `log`: `handle()` logs `path status ip err` for status ≥ 400
  (no request correlation, no redaction layer — paths only, and only
  on errors).
- Audit log (item 64, `http/audit.go`): JSON lines, mode `0600`,
  path from `FB_AUDIT_LOG` or `./audit.log`. Actions classified by
  `auditAction` (login, create/save/move/delete, upload, download,
  share.create/delete/access/download, user.create/update/delete).
  Phase 6 redaction: share hashes become `sha256:` pseudonyms,
  `token`/`auth` query values are redacted. Limitations are KI-06:
  local file, no rotation, no tamper evidence, unobserved actions are
  absent.

### Configuration, auth/z, storage

- Settings in Bolt DB via `storage.Storage` (`Settings`, `Users`,
  `Share`, `Auth` backends); server options in `settings.Server`
  (`Root`, `BaseURL`, exec, thumbnails, …).
- Authorization is scope + rules + coarse permissions (KI-10: no
  per-folder ACL, no per-user quota).
- Storage provider: `storage/provider` (Phase 7). The running server
  always constructs the **local** reference provider
  (`provider.NewLocal()`, capabilities in `provider.go`); SFTP exists
  at the provider layer only and is **not** a deployment option
  (KI-11). The overview must therefore report provider `local` with
  its proven capabilities — never a configured-but-unwired backend.

## Observability gaps found by this audit

1. **No request correlation.** No request ID anywhere; audit entries
   and error logs cannot be tied to a specific request.
2. **No runtime metrics.** Nothing counts requests, status classes,
   auth failures or rate-limit rejections; the limiters
   (`loginAttempts` in `http/auth.go`, `shareAuthAttempts` in
   `http/public.go`) keep only their own sliding windows.
3. **No readiness signal.** `/health` is liveness-only (see above).
4. **No admin system view.** Version/uptime/user totals/share totals
   exist only scattered across endpoints; disk usage is per-user-scope
   only.
5. **Audit-derived security facts are locked in a file** the admin UI
   reaches only via a deployment-specific path hack.

## Metric classification (Phase 8.1)

### Actual (directly counted/measured from a real source)

- Process start time & uptime (recorded when `NewHandler` is built).
- Request counters by status class, login-auth failures (403 on
  `POST /api/login`), rate-limit rejections (429 on login/public
  share paths) — in-memory counters, reset on restart.
- Total users (`Users.Gets`).
- Share counts by status (`Share.AllIncludingExpired`, classified
  with the exact priority of `frontend/src/utils/shareStatus.ts`).
- Root-volume total/used bytes (`disk.UsageWithContext` on
  `server.Root`) — the volume hosting the server root, **not** a sum
  of user consumption.
- Dependency checks: settings-store read, root `stat` — performed at
  request time with a timeout.
- Version/commit (`version.Version`, `version.CommitSHA`).

### Derived (computed from actual data, definition documented)

- Audit-log security summary: counts of recorded login failures,
  share accesses (success/failed), share downloads, share
  create/delete events over a **bounded tail window** (last 1000
  parsed entries). Derived from an append-only event log that only
  contains actions `auditAction` classifies — it is *not* a complete
  access record (KI-06).
- Share "expiring soon" (expiry within 7 days — same constant as the
  frontend) and "exhausted" (downloads ≥ maxDownloads > 0).

### Not available (must be shown as unavailable, never as 0)

- Per-user storage distribution / per-user consumption (no accounting
  exists; computing it would require recursive walks — KI-07).
- Online/active-user presence (no presence mechanism; "user aktif"
  must not be faked from the user list).
- Request latency histogram/duration distribution (not instrumented;
  adding it is future work, not a Phase 8 claim).
- A standing count of *purged* expired shares (expiry purge is lazy
  and unaudited; the overview can only count expired links still
  present in storage — see metrics.md for the exact definition).
- Provider health for remote providers (none is deployment-wired,
  KI-11) and any external dependency monitoring.

## Phase 8 scope decided from this audit

- Request-ID middleware (validated inbound, generated otherwise),
  propagated to the audit log and error log.
- Small in-memory metrics registry + counting middleware.
- `GET /api/admin/overview` (admin-only) aggregating only the
  "actual"/"derived" data above, with unavailable metrics listed
  explicitly.
- Health semantics documented; `/health` stays minimal liveness;
  readiness checks live inside the admin overview.
- One new settings page (System Overview) for admins; no parallel
  user/share/audit pages.
- No new dependencies, no persistence/TSDB, no polling/real-time
  claims.
