# Health Checks (doc Phase 8)

## Semantics

| Concept | Where | Meaning |
|---|---|---|
| **Liveness** | `GET /health` (public) | The process is up and the router answers. Returns `{"status":"OK"}` with 200, always, and **nothing else** — no version, paths, or configuration. It performs no dependency check and must never be described as readiness. |
| **Readiness** | `health` section of `GET /api/admin/overview` (admin-only) | Whether the dependencies the server actually needs pass a live check at request time. |
| **Dependency health** | `health.checks[]` | One entry per checked dependency with status `ok`, `error`, or `unknown` (check timed out — deliberately distinct from healthy). |

## Readiness checks performed

| Check | Operation | Timeout |
|---|---|---|
| `database` | `store.Settings.Get()` — a lightweight read of the settings record from the Bolt store | 2 s |
| `storageRoot` | `os.Stat(server.Root)` | 2 s |

Overall status: `ok` when every check is `ok`; `degraded` when any
check errors; `unknown` when a check times out and none errored.

## Rules honoured

- No destructive operations; both checks are reads.
- No configuration disclosure: check results are names + statuses
  only — no paths, DSNs, or settings values. The detailed view is
  admin-only; the public endpoint stays minimal.
- A provider is never declared healthy from configuration presence:
  the only storage dependency checked is the root the server really
  serves, checked by an actual `stat`. Remote providers are not
  deployment-wired (KI-11) and are therefore **not monitored** —
  claiming otherwise would be fiction.
- Checks run once per overview request (an admin pressing refresh),
  never on a background interval, so health checking cannot load the
  storage layer.
- Not monitored (explicitly): external network services, the image
  service, upload caches, SFTP/S3/WebDAV backends (not wired), and
  anything outside this process.
