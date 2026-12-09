# Sharing management (doc Phase 6)

Status: **implemented and tested** on branch `muse/modern-filebrowser`
(Phase 6). No push, no deploy; the running instance is unchanged.

## What already existed (audit, not rebuilt)

- Share model `share/share.go`: `Link{Hash, Path, UserID, Expire,
  PasswordHash, Token, MaxDownloads, Downloads}` on a storm/bolt
  store (`share/storage.go`).
- Handlers `http/share.go`: create/list/get/delete with ownership
  already enforced server-side — the list returns only the caller's
  shares (`FindByUserID`) unless admin (`All`), and delete returns
  403 for another user's share. Phase 6 *proved* this with tests
  rather than assuming it (`http/share_ownership_test.go`).
- Public access `http/public.go`: constant-time bypass-token compare,
  bcrypt password check, owner permission re-check, scoped-FS rebase
  with symlink confinement, download cap (410 when exhausted).
- `shareResponse` never serialised `PasswordHash` or the bypass
  `Token` — a regression test already guarded that
  (`TestSharePostHandlerDoesNotLeakSecrets`).
- A basic settings page (`frontend/src/views/settings/Shares.vue`)
  and the download-cap feature from fork Phase 3.

## Gaps found and fixed in Phase 6

| # | Finding | Fix | Evidence |
|---|---------|-----|----------|
| 1 | Share hash was 6 bytes of `crypto/rand` = 48 bits — brute-forceable space for a bearer credential | 16 bytes (128 bits) in `sharePostHandler` | `TestSharePostHandlerIssuesHighEntropyHash` |
| 2 | No creation timestamp existed, so "created" could not be shown | `Link.Created` (unix seconds, server clock at issuance) exposed via `shareResponse` | share handler tests assert `Created` ≈ now; legacy shares report 0 and render "—" |
| 3 | Malformed `expires` on create returned 500 | Now 400 | handler code + existing tests green |
| 4 | Expired-link purge removed items while ranging, so two adjacent expired links could leave one behind in listings (access itself was still blocked by `GetByHash`) | Single filter pass in `share/storage.go` (`purgeExpired`) used by `All`/`FindByUserID`/`Gets` | `TestPurgeExpiredRemovesAdjacentExpiredLinks` |
| 5 | Public share password auth had **no brute-force protection** | Per-IP+share limiter, same parameters as login (10 failures / 5 min → 429); password-less first loads never counted; success resets | `TestPublicSharePasswordRateLimit` |
| 6 | Public responses had no cache directive; a revoked share could be resurrected from a cache | `Cache-Control: no-store` on all `withHashFile` responses | `TestPublicShareResponsesAreNotCacheable` |
| 7 | **Audit log recorded raw share hashes** (bearer credentials) in paths for share downloads and deletions | Redaction to a stable `sha256:` pseudonym; `token`/`auth` query values redacted | `TestRedactAuditPath`, `TestAuditMiddlewareRedactsShareDownload` |
| 8 | Public share metadata access was not classified in the audit log | New `share.access` action (status distinguishes success) | middleware test |
| 9 | Management page showed only path + relative duration; single delete fired its API call without awaiting it | Full rework (below) | Vitest for status logic; typecheck |

Verified already-safe (no change): password hashing is bcrypt
(`getSharePasswordHash`, cost default); bypass token is 96 bytes of
`crypto/rand`; expiry is evaluated against server time in the store;
a share whose target was deleted or moved fails with 404 and leaks
nothing (`TestPublicShareRevokeAndDeletedTarget`); revocation takes
effect immediately because every public request re-loads the link
from the store (same test).

## The management page

`frontend/src/views/settings/Shares.vue` (same page, reworked):

- **Summary strip** — active shares, expiring within 7 days,
  password-protected, download-cap reached. Every number is derived
  by `frontend/src/utils/shareStatus.ts` from the list response only;
  no access metrics are shown because the backend does not record
  per-share views (downloads *are* recorded and shown per share).
- **Table** — path, created (absolute), expiry (absolute + relative;
  "Permanent" when unset), status chip (`active` / `expiring` /
  `exhausted` / `expired`), password indicator (lock icon only —
  never a hash or password), downloads as `n / cap` (`∞` when
  unlimited), owner username for admins, copy-link and revoke.
- **Bulk revoke** — checkbox selection, confirmation prompt,
  sequential per-item execution (`runBulk`), and honest reporting:
  full success shows a success toast; any failure shows the partial
  count and the paths that failed. Succeeded items are removed from
  the list immediately.
- Status semantics: expired shares are deleted by the backend on
  first access/listing after expiry, so the `expired` state exists
  only to render a stale list honestly; `exhausted` means
  `downloads >= maxDownloads > 0`, after which the public download
  handler answers 410.

## Access audit (what is actually observed)

With Phase 6 the audit log records `share.create`, `share.delete`,
`share.access` (public metadata view) and `share.download`, all with
redacted paths (see `docs/architecture/security-design.md` for the
log's trust model). Boundaries, stated plainly:

- An audit entry's `username` for these events is the share *owner*
  only where a JWT was presented; anonymous public accesses are
  attributed to an IP, not a person.
- Requests are logged with their response status, so failed attempts
  (401/404/429) are visible — but a share link opened in a browser
  also loads the SPA shell outside `/api/*`, which the audit log
  does not cover.
- The log is a local file with **manual rotation only** (see
  `KNOWN_ISSUES.md` KI-06); it is not tamper-proof and must not be
  presented as a compliance-grade trail.

## Residual limitations

- Shares issued before Phase 6 keep their 48-bit hashes until they
  are deleted and recreated (KI-22). There is no forced migration:
  silently invalidating users' distributed links would be worse.
- The share password limiter is in-memory per process, like the
  login limiter (KI-23): a restart resets the counters.
- Creation time is absent (0) for legacy shares.
