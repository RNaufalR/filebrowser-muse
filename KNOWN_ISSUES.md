# Known Issues and Remaining Risks

This file records risks that are known after the Phase 0 audit and the
assigned Phase 1 security-gap work. Inclusion here means the issue was not
hidden or silently claimed as solved. Severity is a qualitative engineering
judgment, not a formal vulnerability score.

## KI-01 — Frontend Vitest baseline remains red

- **Severity:** Medium (engineering confidence)
- **Status:** **RESOLVED in doc Phase 2** (commit `ac409be8`).
- **Evidence:** The harness in `upload-conflict-resolution.test.ts` now
  installs a fresh Pinia in `beforeEach` (mirroring `main.ts`) and stubs
  `useRouter` in the vue-router mock — both were missing for
  `FileListing.vue`. Test-only change; no production behavior altered.
  Suite result after the fix: **38/38 passed, exit 0** (including the
  new accessibility contract tests).

## KI-02 — JWT design is revoke-all, not per-session

- **Severity:** High for deployments exposed to token theft
- **Status:** Partially mitigated.
- **Evidence:** `http/auth.go` issues self-contained HS256 JWTs. `TokenVersion`
  and `POST /api/revoke-sessions` revoke all earlier tokens for a user, and
  password changes now use the same mechanism. There is no server-side session
  table or token identifier registry.
- **Impact:** A copied token cannot be revoked individually. Client logout
  does not invalidate a copied token. There is no per-device list, refresh
  token rotation/reuse detection, or server-enforced idle timeout.
- **Workaround:** Keep token lifetime short, use HTTPS/trusted networks,
  and use revoke-all after suspected disclosure or password change.
- **Future work:** A dedicated auth migration should design opaque server-side
  sessions or an equivalent token registry, hashed session identifiers,
  rotation, idle/absolute expiry, migration and rollback.

## KI-03 — Login limiter is local and resettable

- **Severity:** Medium
- **Status:** Mitigated for a single process; architectural limitation remains.
- **Evidence:** The limiter added in `http/auth.go` is an in-memory map keyed
  by TCP peer IP plus attempted username, allowing 10 failures in 5 minutes.
- **Impact:** Restart clears counters. Multiple replicas do not share limits.
  A reverse proxy can make many clients share one peer IP unless deployment
  architecture supplies a trustworthy client identity to the application.
  Attackers can rotate IPs or usernames.
- **Workaround:** Run one instance where possible, add proxy/network rate
  limits for exposed deployments, and monitor login failures.
- **Future work:** If multi-instance deployment becomes a requirement, move
  counters to shared storage with explicit privacy/retention rules and use a
  trusted client-IP strategy.

## KI-04 — Command execution remains dangerous if an operator enables it

- **Severity:** Critical when enabled; low in the intended disabled posture
- **Status:** Disabled by default; not removed or sandboxed.
- **Evidence:** `disableExec` defaults to true. Tests verify disabled hooks do
  not create a marker and the interactive handler rejects a user when
  `EnableExec` is false. The inherited runner can still execute configured
  commands as the service account when deliberately enabled.
- **Impact:** Misconfiguration, excessive permissions or a compromised admin
  workflow can become host code execution. There is no sandbox, allowlisted
  job model, CPU/memory limit or isolated worker.
- **Workaround:** Keep execution disabled, command lists empty, and service
  privileges minimal.
- **Future work:** Either retire the standard-build feature or redesign it as
  a narrowly allowlisted, isolated job system with a separate threat review.

## KI-05 — Authentication hook is a separate code-execution integration

- **Severity:** High when configured without review
- **Status:** Documented; behavior unchanged.
- **Evidence:** `auth/hook.go` invokes an administrator-configured command in
  the login path and passes credentials through environment variables. This
  path is distinct from the file-operation runner's `EnableExec` gate.
- **Impact:** Selecting hook auth is equivalent to trusting additional code
  with login credentials and process privileges.
- **Workaround:** Avoid hook auth unless required; protect its configuration
  and executable as privileged code; run with least privilege.
- **Future work:** Re-evaluate whether hook auth should be isolated, removed,
  or kept behind an explicit build/operator control.

## KI-06 — Audit log is local evidence, not tamper-proof observability

- **Severity:** Medium
- **Status:** Implemented with limitations.
- **Evidence:** `http/audit.go` writes JSON lines to `audit.log` in the server
  working directory by default or to `FB_AUDIT_LOG`. It opens the file with
  mode `0600`, but does not hash-chain, sign, ship or rotate records.
  Phase 6 added credential redaction: share hashes appear only as
  `sha256:` pseudonyms and `token`/`auth` query values are redacted —
  redaction protects confidentiality, it does not add tamper evidence.
- **Impact:** An attacker with host/service-account access may alter logs.
  A poor deployment layout can place the default file inside a served root.
  The recorded username for non-login requests is extracted from an unverified
  token payload for attribution only; it is not an authorization decision.
  Actions not matched by `auditAction` are absent.
- **Workaround:** Set `FB_AUDIT_LOG` outside every user scope, restrict and
  rotate it with OS tooling, and ship it to a trusted log system if required.
- **Future work:** Phase 8 added validated request IDs propagated to audit
  entries (`request_id`) and error logs, building on the existing redaction
  (see `docs/architecture/observability.md`). Still open: retention/rotation
  guidance enforcement and optional remote shipping without secrets.

## KI-07 — Recursive operations do not scale safely to every large tree

- **Severity:** Medium to High depending on root size
- **Status:** Partially improved; open.
- **Evidence:** The move/copy picker was changed before this program to lazy
  loading. However folder sizes, global search data, recursive listing and
  duplicate discovery can still walk large trees. The actual home-root test
  environment previously contained roughly 256,000 entries, and recursive
  responses were tens of megabytes.
- **Impact:** Authorized operations can consume CPU, RAM, bandwidth and time,
  and can make a phone/browser UI unresponsive.
- **Workaround:** Use scoped folders, avoid recursive reports on huge roots,
  and impose proxy/resource limits operationally.
- **Future work:** Phase 3 should add bounded/paginated/cancellable backend
  operations, caching with invalidation rules, and documented large-tree
  fixtures/measurements before expanding recursive features.

## KI-08 — Recycle bin semantics are pragmatic, not a full trash subsystem

- **Severity:** Medium
- **Status:** Implemented by project Phase 3 with limitations.
- **Evidence:** Deleted material is moved to `cloudvm-trash/` at the served
  root and metadata is encoded in entry names. A dot-prefixed trash folder
  could not be used for hideDotfiles users because the checker rejects hidden
  paths.
- **Impact:** There is no dedicated retention policy, quota accounting,
  transactional metadata store, or complete conflict model. The trash folder
  requires frontend filtering rather than a separate storage domain.
- **Workaround:** Review trash contents, empty it deliberately, and include it
  in backup/retention decisions.
- **Future work:** Phase 3/6 should define a metadata-backed trash model with
  retention, permissions, collision behavior and storage accounting tests.

## KI-09 — Sharing lacks roles, file requests and version history

- **Severity:** Medium
- **Status:** Partially addressed in doc Phase 6 (see
  `docs/architecture/sharing-management.md`): a real management page
  (summary, status, bulk revoke), 128-bit share hashes, creation
  timestamps, public-auth rate limiting, `no-store` public responses,
  audit-log credential redaction and tested cross-user isolation.
- **Still missing:** Per-share role model beyond the owner's permissions,
  upload-only or file-request links, user/domain restrictions,
  share-to-specific-user workflows (plan items 54–55), and file version
  history/restore (item 49 — feasibility-audited and deferred, KI-24).

## KI-22 — Legacy shares keep 48-bit hashes until recreated

- **Severity:** Medium
- **Status:** Open (accepted; no forced migration).
- **Evidence:** Phase 6 raised newly issued share hashes to 128 bits
  (`d2c7c3bc`), but shares created earlier keep their 6-byte hashes and
  remain valid until deleted. Owners can rotate a link by deleting and
  recreating the share.
- **Impact:** Pre-Phase-6 links have a smaller brute-force space than
  new ones. Silently invalidating distributed links was judged worse.

## KI-23 — Share password limiter is in-memory and per-process

- **Severity:** Low
- **Status:** Open (same class as KI-03).
- **Evidence:** `shareAuthAttempts` in `http/public.go` mirrors the login
  limiter: counters live in process memory, reset on restart, and are
  not shared between instances.
- **Impact:** A restart resets the 10-failures/5-minutes budget for
  share password attempts.

## KI-24 — File version history deferred after feasibility audit

- **Severity:** Medium
- **Status:** Deferred with documented reasons.
- **Evidence:** `docs/architecture/version-history.md`. Blockers: no
  single write choke point (PUT/POST/TUS/rename-overwrite plus
  out-of-band writes), non-atomic writes without per-path locking
  (torn snapshots possible), and no safe blob location (in-scope
  storage pollutes recursive surfaces and is user-tamperable;
  out-of-scope storage needs a new storage service and config).
- **Impact:** Overwritten files cannot be restored to earlier content.

## KI-25 — Collaboration (comments/mentions/notifications) deferred

- **Severity:** Low
- **Status:** Deferred with documented reasons.
- **Evidence:** `docs/architecture/collaboration.md`. No data model,
  delivery infrastructure or real-time channel exists; comment ACLs
  must follow file scopes continuously, and stored-XSS/abuse controls
  are prerequisites, not afterthoughts.
- **Impact:** Users coordinate out of band; observed activity is the
  (redacted) audit log only.
- **Impact:** Operators cannot express least-privilege collaboration policies
  that the modernization plan targets.
- **Future work:** Phase 6 must design permissions and direct-API tests before
  adding UI controls.

## KI-10 — No per-folder ACL or per-user quota model

- **Severity:** Medium
- **Status:** Open; planned items 62–63 / Phase 7.
- **Evidence:** Authorization is based on user scope, global/user rules and
  coarse permissions. There is no folder ACL model independent of scope/rules
  and no enforced per-user storage quota.
- **Impact:** Fine-grained sharing and capacity governance are limited.
- **Future work:** Design data model, inheritance/conflict semantics,
  migration and backend tests before implementation.

## KI-11 — Storage provider system is layered, not yet deployment-wired

- **Severity:** Medium
- **Status:** **Partially addressed in doc Phase 7** (see
  `docs/architecture/storage-audit.md`, `storage-capabilities.md`,
  `storage-provider-design.md`, `storage-security.md`).
- **Done:** A tested provider abstraction exists (`storage/provider`):
  an explicit capability model, the local filesystem formalized as the
  reference provider through the exact construction `User.Clean` uses,
  and one remote provider (SFTP) implemented and contract-tested
  against a real in-process SFTP server (including repair of upstream
  sftpfs's no-op `RemoveAll`). The audit also corrected a factual
  error: this codebase exposes **no WebDAV** at all.
- **Still missing:** Deployment wiring for remote providers —
  selecting SFTP as a server's live root is not wired into `cmd`
  (prerequisites enumerated in storage-provider-design.md §5:
  RealPath/FullPath string consumers, disk usage, MakeUserDir,
  case-insensitivity probe, connection pooling); S3-compatible
  backend (afero's s3fs module is unpublished/unobtainable — see
  storage-capabilities.md); WebDAV backend; multiple roots/mounts
  (item 68); assisted storage migration (storage-migration.md).
- **Impact:** A running deployment still serves local storage only;
  remote support must not be claimed beyond the tested provider
  layer.

## KI-12 — Transfer manager residuals

- **Severity:** Medium
- **Status:** **Substantially addressed in doc Phase 4** (see
  `docs/architecture/transfer-manager.md`); residuals remain open.
- **Done:** Unified upload queue with an explicit per-item status
  machine; true TUS pause/resume within the page session (offset
  re-verified via HEAD); per-file pause/resume/cancel/retry/dismiss;
  bounded automatic retries with backoff and error classification
  (401/409 → needs-attention, never blind-retried); metadata-only
  persistent queue/history (cap 50) with a verified re-select
  recovery flow; offline pause / online resume for TUS items.
  `storeFingerprintForResuming` stays false by documented decision
  (server registration is a 3-minute in-memory TTL that deletes
  partials on expiry).
- **Residuals:**
  - Downloads are not tracked: they are browser-managed navigations
    with no client byte stream to observe or control.
  - No resume after page reload (recovery restarts from byte zero);
    no resume after server restart or past the ~3-minute idle TTL.
  - A TUS cancel by a user without delete permission leaves the
    partial file until TTL eviction removes it.
  - A mid-transfer 409 goes to needs-attention; it does not reopen
    the conflict dialog.
  - Browser-level verification of real upload flows remains blocked
    by KI-16 (no browser); behaviour is covered by mocked-transport
    Vitest suites instead.

## KI-13 — Preview/document/archive expansion is incomplete

- **Severity:** Medium
- **Status:** **Substantially addressed in doc Phase 5** (see
  `docs/architecture/preview-system.md` and
  `docs/architecture/archive-security.md`); remainder open.
- **Done:** ZIP archive inspection (`GET /api/archive`, central
  directory metadata only, hard limits, traversal/symlink/ratio
  flags, Go security tests); privacy-safe EXIF display for JPEG
  (GPS coordinates never read — presence badge only); CSV
  pagination/search/sort within the existing 5 MiB cap; PDF
  fallback bar and open-in-new-tab around the retained native
  viewer; source-contract regression tests pin every pre-existing
  preview branch.
- **Still missing:** Video/PDF-generated thumbnails (items 29–30;
  PDF.js evaluated and deferred with bundle figures in
  preview-system.md — page thumbnails are NOT available), image
  slideshow and fuller EXIF controls (item 32 remainder), archive
  extraction workflow and tar-family listing (item 34 is inspection
  only), Office document previews (deferred: no isolated converter;
  requirements documented), advanced PDF tooling.
- **Impact:** Existing previews remain useful but the universal-preview target
  is not met. Adding converters without isolation would increase risk.
- **Future work:** Add regression tests for existing previews first; isolate
  and resource-limit any future converter/thumbnail worker.

## KI-14 — Accessibility and design-system modernization are not complete

- **Severity:** Medium
- **Status:** **Substantially addressed in doc Phase 2; remainder open.**
- **Done (see `docs/architecture/accessibility.md` and
  `docs/architecture/frontend-design-system.md`):** full token set in
  `_variables.css`; global `:focus` outline reset removed with a single
  visible `:focus-visible` indicator; ListingItem keyboard operation;
  BaseModal focus trap/restoration/dialog semantics; Login labels,
  autocomplete and announced errors; computed contrast fixes
  (textPrimary 4.03→5.12:1, error banner 3.6→6.53:1, dark focus
  3.61→6.91:1); global reduced-motion; 44 px mobile touch targets;
  source-contract accessibility tests (suite 38/38).
- **Remainder:** clickable/`role="button"` elements outside the audited
  core are only INFERRED-checked; RTL visual behaviour, screen-reader
  behaviour, axe runs and the rendered viewport matrix remain
  unverified (blocked by KI-16, no browser). Legacy non-core styles
  still contain hard-coded colors.
- **Impact:** WCAG 2.2 AA compliance must still not be claimed.

## KI-15 — Admin and observability target is only partially present

- **Severity:** Medium
- **Status:** **Partially addressed in doc Phase 8** (see
  `docs/architecture/admin-observability-audit.md`,
  `admin-dashboard.md`, `observability.md`, `health-checks.md`,
  `metrics.md`).
- **Done:** An admin-only System Overview page backed by
  `GET /api/admin/overview` (authorization proven by tests), built
  exclusively from real backend facts: version/uptime, user and
  share totals, local-provider capabilities, root-volume usage,
  live readiness checks (DB read, root stat, 2 s timeout), in-memory
  runtime counters (status classes, auth failures, rate-limit
  rejections), and an audit-derived security summary over a bounded,
  on-page-stated window. Request IDs correlate audit entries and
  error logs. Unavailable metrics are listed explicitly.
- **Still missing:** Active-session inventory (blocked by KI-02),
  background-job dashboard (no job system exists), per-user storage
  accounting (KI-07/KI-10), metric history/persistence and latency
  instrumentation, provider health for remote backends (blocked by
  KI-11), and a fuller security center. Runtime counters reset on
  restart by design; `/health` remains liveness-only.
- **Future work:** Build panels only from real backend data and include
  unavailable states; do not add static placeholder dashboards.

## KI-16 — Browser E2E and visual verification were not run

- **Severity:** Medium (verification gap)
- **Status:** Blocked in this environment.
- **Evidence:** No Chromium/Chrome/Playwright executable was found on `PATH`
  during Phase 0. This program did not download a browser.
- **Impact:** Runtime visual layout, mobile viewport behavior, browser upload
  flows and visual regressions are not verified by this program.
- **Future work:** Use an existing CI/browser environment or install approved
  tooling separately, then run the plan's E2E and viewport scenarios.

## KI-17 — Full race suite and external security scanners were not run

- **Severity:** Low to Medium (verification gap)
- **Status:** Partially mitigated.
- **Evidence:** Full `go test -race ./...` was skipped because only 568 MiB
  memory was initially available. Targeted race tests for `http`, `users`
  and `auth` passed. No PASS is claimed for golangci-lint, `govulncheck`,
  frontend dependency audit or container scanning.
- **Future work:** Run the full race suite and approved scanners in CI with
  adequate resources and record exact versions/results.

## KI-18 — Two-factor and external identity login are absent

- **Severity:** Medium for exposed deployments
- **Status:** Open; planned items 60–61.
- **Missing:** TOTP/WebAuthn/passkeys, OIDC login and account recovery flows.
- **Impact:** Passwords and bearer tokens remain the primary controls for the
  built-in login method.
- **Workaround:** Restrict network exposure and consider a trusted identity
  proxy deployment that is configured so its headers cannot be spoofed.

## KI-19 — Real-time updates are absent

- **Severity:** Low
- **Status:** Open; planned item 69.
- **Impact:** Directory changes made outside a user's current request may
  require refresh/manual reload.
- **Future work:** Evaluate polling versus websocket/file-watching with
  authorization, backpressure and resource limits.

## KI-20 — TokenVersion updates are not an atomic counter service

- **Severity:** Low to Medium
- **Status:** Accepted for this phase.
- **Evidence:** Revocation/password paths load a user, increment the value and
  save/update it using existing storage operations. There is no dedicated
  atomic increment API.
- **Impact:** Highly concurrent revocation/password operations could converge
  on the same next version. Earlier tokens are still invalidated, but a token
  issued between two closely concurrent operations deserves additional scrutiny
  in a future design.
- **Future work:** Add an atomic storage operation or move to server-side
  sessions if concurrent administrative control becomes critical.

## KI-21 — Explorer preferences are browser-local; DOM benchmark blocked

- **Severity:** Low
- **Status:** Accepted limitation (doc Phase 3).
- **Evidence:** Favourites, tags and column preferences persist in
  `localStorage` (`cloudvm.preferences.v1`) via the Pinia preferences
  store. They are per-browser, not synced to the server account, and
  are lost when browser storage is cleared. Rename/move following and
  404 self-healing were added in doc Phase 3 (commit `d9c3a75e`).
- **Impact:** A user switching browsers/devices does not see their
  favourites or column choices. No data loss beyond the preferences
  themselves.
- **Future work:** Server-side per-user preferences would need a
  backend settings API; out of scope for a frontend phase.
- **Benchmark note:** A rendered-DOM performance benchmark remains
  blocked by the same environment gap as KI-16 (no jsdom /
  @vue/test-utils / browser). The data-pipeline benchmark that could
  be run is recorded in `docs/architecture/performance.md`.

## KI-26 — Production clearance pending staging rehearsal

- **Status:** Open (process, not code).
- **Detail:** The final audit (2026-12-09) cleared the branch for
  GitHub publication and isolated staging, but not production:
  browser E2E is BLOCKED in this environment (KI-16), and the rollback
  procedure in `BACKUP_ROLLBACK_PLAN.md` is designed but has not been
  rehearsed against an isolated copy.
- **Impact:** None on the running cloudvm.3 instance, which is
  unchanged. Production deployment of `muse/modern-filebrowser`
  should wait for the staging smoke suite and rollback rehearsal in
  `STAGING_DEPLOYMENT_PLAN.md` to pass.
