# Admin Dashboard (doc Phase 8)

## What was built

One new page — **System Overview** (`/settings/system`,
`frontend/src/views/settings/SystemOverview.vue`) — inside the
existing settings area, plus one endpoint,
`GET /api/admin/overview`. No parallel user, share, or audit pages
were created; those already exist (user management, Phase 6 share
management, the audit page) and are unchanged.

Access control is defence-in-depth, three layers:

1. Router: the route carries `meta.requiresAdmin`.
2. Navigation: the settings nav renders the entry only for
   `user.perm.admin`.
3. Backend: the handler is wrapped in `withAdmin` — non-admin token
   → 403, no token → 401 (proven by
   `TestAdminOverviewAuthorizationAndContent`). The page is useless
   without the endpoint, and the endpoint trusts nothing about the
   UI.

## Page sections and their data

| Section | Data | Source |
|---|---|---|
| System | version, commit, start time, uptime, readiness + per-check status | overview payload; health-checks.md |
| Users & Sharing | user total; share total/active/expiring/password-protected/exhausted/expired | metrics.md definitions; same classification as the sharing page |
| Storage | provider name, proven capability names, root-volume usage (or "Not available") | Phase 7 capability model; gopsutil |
| Runtime Metrics | requests by status class, auth failures, rate-limit rejections, counting-since note | in-memory counters |
| Recorded Security Events | audit-derived counts **with the window size printed on the page**, or "Not available" when the log is unreadable | bounded audit tail |
| Not Available | explicit list (per-user storage distribution, online users, request latency, purged expired shares) | rendered as unavailable, never as 0 |

## UX rules honoured

- Design-system tokens only (Phase 2 variables), visible
  `:focus-visible`, responsive grid list layout.
- Real loading state, real error state (the shared `Errors` view on
  a failed fetch), manual refresh button (≥44 px target via the
  shared button styles).
- Snapshot semantics stated on the page ("not a live feed"); **no
  polling, no charts, no placeholder statistics**.
- Full en/id i18n parity for the `overview.*` namespace.

## Deferred

- Per-user storage table (needs an accounting model — KI-07/KI-10).
- Session inventory (needs server-side sessions — KI-02).
- Historical charts (needs metric persistence — see metrics.md).
- Provider health for remote backends (needs deployment wiring —
  KI-11).
