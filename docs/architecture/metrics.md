# Metrics Definitions (doc Phase 8)

Every number on the admin System Overview page traces to a row in
this table. Kinds: **counter** (monotonic since start), **gauge**
(current value), **event-derived** (counted from recorded audit
events), **check** (performed at request time).

| Metric | Kind | Source | Definition & limits |
|---|---|---|---|
| `version`, `commit` | gauge | `version.Version`, `version.CommitSHA` | Build-stamped values; `(untracked)`/`(unknown)` for unstamped local builds. |
| `startedAt`, `uptimeSeconds` | gauge | Recorded when `NewHandler` is constructed | Process start of the HTTP layer; uptime is wall-clock since then. |
| `users.total` | gauge | `Users.Gets` length | All stored user accounts. There is **no** presence mechanism, so "active/online users" is not derivable and is listed unavailable. |
| `shares.total` | gauge | `Share.AllIncludingExpired` length | All stored share links, including expired-not-yet-purged ones. |
| `shares.active` | gauge | Classification, server clock | Status `active` or `expiring` under the priority expired > exhausted > expiring > active — identical to `frontend/src/utils/shareStatus.ts`. |
| `shares.expiringSoon` | gauge | Classification | Expiry in (now, now+7d]. Same 7-day constant as the sharing page. |
| `shares.passwordProtected` | gauge | `PasswordHash != ""` | The hash itself is never exposed. |
| `shares.exhausted` | gauge | `MaxDownloads > 0 && Downloads >= MaxDownloads` | Download cap reached (item 53 counter). |
| `shares.expired` | gauge | `Expire != 0 && Expire <= now` | Expired links **still present in storage**. Links already purged by the lazy expiry purge are gone and uncountable (`purgedExpiredShares` is listed unavailable). |
| `disk.total`, `disk.used` | gauge | `disk.UsageWithContext(server.Root)` | Capacity of the **volume hosting the server root** — not a sum of user consumption. `null` when the call fails. Per-user distribution does not exist (no accounting; recursive walks are KI-07). |
| `provider.name`, `provider.capabilities` | gauge | `provider.NewLocal()` | The running server always serves the local reference provider (KI-11). Capabilities are the contract-tested set from `storage/provider`. |
| `health.status`, `health.checks[]` | check | Performed during the overview request | See health-checks.md. |
| `metrics.requestsByClass` | counter | `metricsMiddleware` | Completed responses by status class (2xx/3xx/4xx/5xx/other), counted from the final status written. In-memory; **resets on restart**. Includes the overview request itself if it completes after counting starts (it is counted when it finishes). |
| `metrics.authFailures` | counter | Same middleware | Responses with status 403 to `POST /api/login` — the credential check rejected the attempt. A 429 is *not* counted here (no credential check happened). |
| `metrics.rateLimitRejections` | counter | Same middleware | Responses with status 429 on `POST /api/login` or `/api/public/*` — rejections actually delivered to clients by the login or share-password limiters. Counted from final status, not from limiter internals, so the definition survives limiter refactors. Paths are matched as seen by the router (default base URL). |
| `security.*` | event-derived | Audit log tail | Counts over the last `windowEntries` parsed entries, scanning at most the final 1 MiB / 1000 entries (`windowLimit`). Only actions `auditAction` classifies exist (KI-06): `loginFailures` = login events with status 403; `loginRateLimited` = login events with 429; `shareAccesses`/`shareAccessFailures` = `share.access` events (status <400 / ≥400); `shareDownloads` = `share.download` events; `sharesCreated`/`sharesDeleted` = `share.create`/`share.delete` events; `lastEventAt` = newest recorded timestamp in the window. `null` when the audit log cannot be read. **Not** a complete access record. |

## Retention & storage

- Runtime counters: process memory only, no persistence, no
  cardinality beyond five fixed status classes and two fixed
  counters (no per-path or per-user series — cardinality abuse is
  impossible by construction).
- Audit log: append-only file, operator-managed rotation (KI-06).
  The overview only *reads* a bounded tail; it never writes.
- No time-series database was built. If historical trends are ever
  required, the honest prerequisite is an external metrics system
  scraping or receiving these counters — out of scope here.
