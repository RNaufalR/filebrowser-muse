# Observability (doc Phase 8)

What this phase added, and — just as important — what it did not.

## Request IDs

- Middleware `requestIDMiddleware` (`http/observability.go`) runs
  outermost on the router.
- An inbound `X-Request-Id` is honoured **only** when it matches
  `[A-Za-z0-9-_]{1,64}`; anything else (spaces, slashes, control
  characters, oversized values — i.e. log-injection material) is
  discarded and replaced with a generated ID (128-bit
  `crypto/rand`, hex).
- The ID is set on the response header, stored in the request
  context, written to audit entries as `request_id`, and included in
  `handle()`'s error log lines as `[request_id=...]`.
- An ID is a correlation handle only: it is never parsed for
  identity, never accepted as a credential, and confers no access.

## Logging

- **Audit log** (pre-existing, item 64): JSON lines, classified
  actions, Phase 6 credential redaction (share hashes → `sha256:`
  pseudonyms, `token`/`auth` query values redacted). Phase 8 adds
  the `request_id` field. Redaction is single-sourced in
  `http/audit.go` (`redactAuditPath`) — Phase 8 deliberately did not
  create a second redaction implementation.
- **Error log** (stdlib `log` via `handle()`): `path status ip err`
  plus the request ID. It logs paths of failed requests only; it
  never logs headers, cookies, bodies, or tokens. The `X-Auth`
  header and `Authorization` are never written anywhere.
- No structured-logging framework was adopted: the audit log already
  is structured JSON; converting the stdlib error log wholesale was
  judged churn without new information.

## Metrics

In-memory counters in `http/observability.go`, counted by
`metricsMiddleware` from final response statuses. Definitions,
sources, and retention are in metrics.md. Properties:

- Fixed, tiny cardinality (5 status classes + 2 counters).
- Thread-safe; snapshot copies on read.
- Reset on restart — stated on the admin page itself.
- No persistence, no TSDB, no export endpoint. This is deliberate:
  the deployment model (single small server) does not justify a
  metrics pipeline, and inventing history would violate the
  no-fake-data rule.

## Observation limits (not observability-complete)

- Only requests that pass through this process's router are counted;
  static SPA shell hits outside `/api/*` appear in status classes
  but not in the audit log (audit covers classified API actions).
- The audit log omits unclassified actions and anything that happens
  outside the application (filesystem changes by other tools, etc.).
- No latency instrumentation, no tracing, no per-user series, no
  alerting. Each is listed as unavailable or future work rather than
  implied.
- The UI fetches once on load with a manual refresh. Nothing here is
  real-time and nothing claims to be.
