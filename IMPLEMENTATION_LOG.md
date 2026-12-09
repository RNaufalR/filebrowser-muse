# Implementation Log — Muse Modernization Program

## Doc Phase 8 — Admin Dashboard & Observability (2026-12-09)

**Baseline verified first (8.0):** branch `muse/modern-filebrowser`,
HEAD `2ba98391`, tracked tree clean (only untracked
`filebrowser-cloudvm{,2,3}`). Baseline re-proven sequentially:
`go test ./...` all packages ok; Vitest **146/146**.

**Audit (8.0–8.1, `docs/architecture/admin-observability-audit.md`):**
user management, share management (Phase 6) and the audit page
already exist — the audit page reads the log through a
deployment-specific files-API path, a coupling Phase 8 deliberately
did not extend. `/health` was confirmed liveness-only (static 200,
no dependency check). Gaps: no request correlation, no runtime
metrics, no readiness signal, no admin system view. Metrics were
classified actual / derived / not-available before anything was
built; unavailable ones (per-user storage distribution, online
users, latency) are surfaced as unavailable, never as zero.

| Step | Change | Commit |
|---|---|---|
| Observability core | `http/observability.go`: validated request-ID middleware (inbound honoured only for `[A-Za-z0-9-_]{1,64}`, else crypto/rand), in-memory metrics registry + counting middleware, `request_id` on audit entries and handler error logs | `57b338a4` |
| Admin overview API | `GET /api/admin/overview` (`withAdmin`): version/uptime, user total, share accounting via new `share.AllIncludingExpired` classified exactly like `shareStatus.ts`, root-volume usage (nil on failure), local provider + proven capabilities, live readiness checks (2 s timeout), runtime metrics snapshot, audit-tail security summary (≤1000 entries / ≤1 MiB, window stated) | `7e0cd4e9` |
| Backend tests | Request ID validation/propagation, counter definitions, final-status capture, audit correlation, health ok/error/unknown, overview 401/403/200, expired+exhausted accounting, tail window limits | `ac531b4b` |
| Admin UI | System Overview page (`/settings/system`, admin route meta + nav gate): snapshot sections for system, users & shares, storage, runtime metrics, recorded security events, explicit unavailable list; fetch on mount + manual refresh (no polling); `overview.*` i18n en+id (540 keys, parity); util tests (8) + source-contract tests (4) | `572713d8` |
| Docs | `admin-observability-audit.md`, `admin-dashboard.md`, `observability.md`, `health-checks.md`, `metrics.md`; KI-06/KI-15 updated; changelog | this entry |

Final sequential regression:

| Command | Exit code | Result |
|---|---:|---|
| `gofmt -l http share` | 0 | PASS — no files listed |
| `go vet ./...` | 0 | PASS |
| `go test ./... -count=1` | 0 | PASS — all packages ok (incl. `http` 6.4 s with new suites) |
| `cd frontend && npx eslint src/` | 0 | PASS — 0 errors (203 warnings: pre-existing prettier class in untouched files, same as Phase 7) |
| `cd frontend && npx vue-tsc -p ./tsconfig.app.json --noEmit` | 0 | PASS |
| `cd frontend && npx vitest run` | 0 | PASS — **158/158** (22 files; +12 over the 146 baseline) |
| `cd frontend && npx vite build` | 0 | PASS — built in 1m 31s (pre-existing chunk-size warning) |
| Locale parity en/id | — | PASS — 540/540 keys, 0 missing either direction |
| Browser E2E | — | BLOCKED — no browser executable (KI-16, unchanged) |

No push, no deploy, `master` untouched, production `cloudvm.3`
untouched.

## Doc Phase 7 — Storage Ecosystem & Provider Abstraction (2026-12-09)

**Baseline verified first (7.0):** branch `muse/modern-filebrowser`,
HEAD `49380685`, tracked tree clean (only untracked
`filebrowser-cloudvm{,2,3}`). Baseline re-proven sequentially:
`go test ./... -count=1` all packages ok; Vitest **146/146**.

**Audit (7.1, `docs/architecture/storage-audit.md`):** the only
file-content abstraction is per-user `afero.Fs` built in
`User.Clean` (`files.NewFs(afero.NewOsFs(), scope, follow)` →
`ScopedFs` with a local-OS symlink escape guard). Full operation →
handler → storage map recorded, including the local-path string
consumers (`RealPath()`/`FullPath()`, disk usage, TUS/preview cache
keys), hard-coded local provisioning (`MakeUserDir`), and two
corrections: **no WebDAV exists in this codebase**, and the trash is
frontend-driven renames with no backend component.

**Feasibility (7.2, `storage-capabilities.md`):** capability matrix
for Local/S3/WebDAV/SFTP with honest semantics (S3 rename =
copy+delete; no physical directories; per-server variance).
Empirical dependency probes in this environment: `afero/sftpfs
v1.15.0` resolves with a small graph (pkg/sftp, kr/fs, x/crypto —
latter already present); `afero/s3fs` has **no published versions
and the package is absent from the main module** → S3 deferred with
evidence; WebDAV backend deferred (no verified backend, per-server
variance).

**Design & security (7.3/7.4):** `storage-provider-design.md`
(capabilities as data, no giant interface, local = reference) and
`storage-security.md` (per-provider threat model; SFTP host-key
verification mandatory/fail-closed; symlink policy stated explicitly:
lexical confinement only for remote, `SymlinkGuard: false`).

**Implementation (7.5, commit `38fd9405`):** new package
`storage/provider` — `Provider` interface + `Capabilities`;
`LocalProvider` performing the exact historical construction, now
called by `User.Clean`; `SFTPProvider` (sftpfs behind BasePathFs,
dial timeout, fingerprint-verifying host key callback, redacting
`SFTPConfig.String()/GoString()`), plus `recursiveFs` repairing
upstream sftpfs's **`RemoveAll` no-op returning nil** with an
explicit walk-based delete. Contract tests run one suite (10
subtests: listing, roundtrip+stat, seek/ReadAt, WriteAt/Truncate,
rename, stream copy, remove, recursive delete verified gone,
traversal confinement, scope isolation) against local FS **and** a
real in-process SSH/SFTP server; security tests cover wrong host
key, wrong password, mandatory fingerprint/credential, and secret
redaction in formatted config and dial errors. All pass.

**Compatibility (7.6):** local provider behaviour unchanged by
construction; full pre-existing suite re-run green (see Testing).
Non-local feature degradation is capability-driven and documented;
no fictional controls were added (no frontend changes this phase).

**Migration (7.7):** tooling DEFERRED; requirements (dry-run,
per-object verification, no auto source deletion, recovery) recorded
in `storage-migration.md`. No user data touched.

**Not done / not claimed:** deployment wiring for remote roots
(prerequisites listed in the design doc §5), S3, WebDAV backend,
multi-root, version history (KI-24 unchanged). No push, no deploy,
production cloudvm.3 untouched.

## Doc Phase 6 — Sharing, Version History & Collaboration (2026-12-09)

**Baseline re-verified first:** branch `muse/modern-filebrowser`,
HEAD `b141d3ea`, tracked tree clean (only the usual untracked
`filebrowser-cloudvm*` binaries). Baseline re-proven sequentially:
Go tests for `./http/ ./share/ ./users/` pass, Vitest **137/137**.

**Audit (from code):** share model lacked a creation timestamp;
hash issuance was 6 bytes of crypto/rand (48 bits); password hashing
bcrypt ✔; bypass token 96 bytes crypto/rand ✔; ownership was already
enforced in list/delete handlers (unproven by tests); expired-link
purge mutated the slice while ranging (adjacent expired links could
survive in listings); public password auth had no rate limiting;
public responses had no cache directive; the audit middleware logged
raw share hashes in paths for downloads and deletions and never
classified public metadata views; the shares settings page was
minimal and fired deletes un-awaited. Versioning write surface spans
PUT/POST/TUS/rename-overwrite with non-atomic, unlocked writes.

**Units (each committed separately):**

1. `d2c7c3bc` — share hash entropy 48→128 bits; malformed `expires`
   now 400; test asserts ≥22-char base64url hash.
2. `acf78d46` — `Link.Created` (server clock) end to end.
3. `09d6c5c1` — expired purge as a single filter pass; regression
   test with adjacent expired links.
4. `5bb71ea8` — tests only: cross-user list/delete isolation,
   admin visibility, revoke → public 404, deleted target → 404.
5. `c6a09a4f` — share password rate limiting (10/5 min per IP+share,
   password-less loads never counted) + `Cache-Control: no-store`
   on public share responses; tests for both.
6. `a59fe4b0` — audit redaction (`sha256:` pseudonyms, token query
   redaction) + `share.access` classification; unit + middleware
   end-to-end tests.
7. `c5e82c09` — shares page rework: summary strip, created/expiry/
   status/password/downloads columns, bulk revoke with per-item
   outcomes via `runBulk`, pure tested `shareStatus` util, en/id
   i18n keys.

**Decisions:** Version history **DEFERRED** after the feasibility
audit in `docs/architecture/version-history.md` (no write choke
point, non-atomic unlocked writes, no safe blob location) — the
plan explicitly sanctions this outcome. Collaboration **DEFERRED**
(`docs/architecture/collaboration.md`): no model, delivery or
real-time infrastructure; stored-XSS and scope-ACL prerequisites.
New known issues KI-22…KI-25; KI-09 partially addressed; KI-06
updated for redaction. Docs: `sharing-management.md`,
`version-history.md`, `collaboration.md`.

**Not done:** no push, no deploy, production instance (cloudvm.3)
and `master` untouched.

## Doc Phase 5 — Universal Preview & Document Tools (2026-12-09)

**Baseline re-verified first:** branch `muse/modern-filebrowser`,
HEAD `c5e25263`, tracked tree clean (only the usual untracked
`filebrowser-cloudvm*` binaries), Vitest re-proven at **109/109**.

**Audit (from code):** `Preview.vue` branches — image
(`ExtendedImage`, UTIF for TIFF), native audio, VideoPlayer
(video.js), PDF via `<object>` native embed, EPUB (vue-reader),
CSV (`CsvViewer`), `blob` fallback; text/Markdown go to the Editor.
`/api/raw`: `withUser` + `Perm.Download`, `inline=true` →
Content-Disposition inline, `script-src 'none'` + nosniff, range
support; the Phase 1 `frame-ancestors 'self'` CSP permits the
same-origin PDF embed (verified). CSV cap confirmed at **5 MiB**
(`CSV_MAX_SIZE`, Preview.vue). Backend type detection lives in
`files/file.go` (extension table + optional header detection).
Frontend deps inventoried: `csv-parse`, `video.js`, `epubjs`,
`utif` present; **no** papaparse/pdfjs/exif library.

**Units (each committed separately):**

1. `e50729b5` — backend safe archive preview: `GET /api/archive`
   (standard `withUser` + scoped `NewFileInfo` checker). ZIP only;
   reads the **central directory only** (`zip.NewReader` over
   headers — entry contents are never read). Limits: 512 MiB
   archive (413), 2000 entries returned with `truncated` flag,
   aggregate ratio >100 → `suspiciousRatio`. Per-entry `isSymlink`
   and `unsafePath` (absolute/drive/backslash/`..` segment) flags.
   8 Go tests: valid listing, traversal names, symlink, truncation
   (2003 entries), bomb ratio (16 MiB zeros), corrupt/non-zip,
   oversized sparse file, 401 + out-of-scope.
2. `219120ee` — frontend ZIP viewer in Preview (summary, totals,
   flag badges, no extract action) + `archive`/`imageMeta`/`csv`/
   `pdf` i18n sections in en+id (parity 475/475).
3. `94dc844b` — image metadata + EXIF: dependency-free JPEG EXIF
   parser (`utils/exif.ts`: orientation, make/model, datetime,
   GPS-IFD detection) with the privacy rule enforced in the
   parser — GPS coordinates are **never read**, only `hasGPS`.
   `ImageMetaBar` shows format/size/natural dimensions/EXIF under
   the preview; EXIF via 256 KiB ranged request; metadata loads
   skipped above 64 MiB. 6 Vitest suites with synthetic TIFF
   fixtures (LE+BE, GPS-present → assert no coordinates in output,
   truncated → null).
4. `ce8706ee` — CSV: pagination (100/page), search over loaded
   rows, non-mutating numeric-aware column sort, Tab delimiter.
   Parser stays `csv-parse`; quoted/multiline/escape behaviour
   pinned by tests. 11 new tests (parser behaviour + pure utils).
5. `1ffe81bf` — PDF UX around the retained native viewer:
   open-in-new-tab header action extended to PDFs, fallback bar,
   real `<object>` fallback body. **PDF.js deferred** with figures
   in preview-system.md (~30–37 MB package, ~2.4–3 MB runtime
   pre-gzip for thumbnails/self-rendering we do not need).
   **No page thumbnails exist or are claimed.** 8 source-contract
   regression tests pin all pre-existing preview branches.
6. `79d9cbe7` — prettier pass on Phase 5 files.
7. Docs (this entry): `docs/architecture/preview-system.md`
   (format matrix, PDF.js decision, Office evaluation +
   isolation requirements, registry decision),
   `docs/architecture/archive-security.md` (threat model, limits,
   test evidence), KI-13 updated, CHANGELOG.

**Deferred by design:** Office previews (no converter installed;
isolation requirements documented), tar-family listing (streaming
formats, no central directory), archive extraction, PDF/video
thumbnails (items 29–30), slideshow (item 32 remainder).

**Final regression (sequential, this session):**

| Check | Result |
|---|---|
| `go vet ./...` | ✅ PASS |
| `go test ./... -count=1` | ✅ PASS (all packages; archive suite 8/8) |
| ESLint | ✅ 0 errors (217 prettier-class warnings repo-wide) |
| `vue-tsc` typecheck | ✅ PASS |
| Vitest | ✅ **137/137** (109 baseline + 28 new) |
| `vite build` | ✅ PASS (~1m 29s) |

No push, no deploy, no production changes (`~/cloudstorage/`
untouched; the running cloudvm.3 binary is unchanged).


## Program controls

- Working branch: `muse/modern-filebrowser`
- Branch base: `improve/phase-3` at `877abba6df8017929009ab013db264c0e3906e94`
- `master` was not modified.
- No push was performed.
- No deployment was performed.
- The running installation in `~/cloudstorage/` and its production database
  were not touched.
- Tests used repository fixtures and temporary directories/databases.

## Phase 0 — Environment, repository, and baseline audit

Status: **COMPLETE**, with the documented frontend-test failure, targeted-race
limitation and browser-tooling gap.

### Actions

- Verified local repository, remote, branch, recent log, HEAD, tracked diff,
  submodules, toolchain versions, memory, disk and active processes.
- Created `muse/modern-filebrowser` from actual `improve/phase-3`, rather than
  the plan snapshot's pristine `master`, because the fork already contains
  Phase 1–3 work. The deviation and its reason are recorded in
  `AUDIT_BASELINE.md`.
- Mapped backend, frontend, Taskfile, CI workflow, package scripts, docs and
  test inventory.
- Ran baseline checks sequentially with resource limits.

### Baseline evidence

| Check | Exit code | Result |
|---|---:|---|
| Frontend lint | 0 | PASS, 1 Prettier warning |
| Frontend typecheck | 0 | PASS |
| Frontend Vitest | 1 | FAIL — 25 passed, 4 failed; active Pinia missing in the upload-conflict test harness after `FileListing.vue` began using the preferences store |
| Frontend build | 0 | PASS |
| `go vet -p 1 ./...` | 0 | PASS |
| `go test -p 1 ./...` | 0 | PASS |
| Targeted race tests (`http`, `users`, `auth`) | 0 | PASS |
| Full race suite | — | SKIPPED due to low initial available memory |
| Backend build to `/tmp/filebrowser-baseline` | 0 | PASS |

### Commit

- `76c9f4a0` — `docs: audit actual modernization baseline`
  - Created `AUDIT_BASELINE.md`.
  - Created the initial `IMPLEMENTATION_LOG.md`.

## Phase 1 — Security gaps not already covered by Phase 1–3

Status for the **assigned security-gap scope**: **COMPLETE**.
Status for the **entire modernization plan**: **PARTIAL**, because Phases 2–8
and several architectural items remain open in `KNOWN_ISSUES.md`.

### Pre-existing coverage recognized rather than duplicated

The actual baseline already contained:

- per-user JWT `TokenVersion` and revoke-all endpoint (item 59);
- JSON-lines audit logging and an audit page (item 64);
- share download limits (item 53);
- URL import (item 41);
- recycle-bin behavior (item 44);
- tags and duplicate finding (items 50 and 27).

### 1. Security design and threat model

- Created `docs/architecture/security-design.md` from the actual code.
- Covered assets, actors, trust boundaries, JSON/proxy/hook/no-auth methods,
  JWT/`TokenVersion`, authorization, scoped filesystems, HideDotfiles,
  shares, upload/resource risks, command execution, audit limitations and
  deployment hardening.
- Commit: `9993c367` — `docs(security): document threat model and controls`.

### 2. Password change revokes old sessions

- Updated `http/users.go`:
  - Full administrator updates preserve the stored `TokenVersion` unless the
    supplied password actually differs from the stored hash.
  - Self-service partial `password` updates compare against the stored hash,
    increment `TokenVersion` on an actual change, and include that field in
    the storage update.
- Added `TestPasswordChangeRevokesOldTokens` for both the Profile partial
  update and administrator `all` update. It verifies the stored version,
  new password, old-token HTTP 401 and new-version token HTTP 200.
- Targeted command:
  `go test -p 1 ./http/ -run 'Test(TokenVersionRevokesOldTokens|PasswordChangeRevokesOldTokens)$' -count=1`
  — exit 0.
- Commit: `a5f0d6bb` — `fix(auth): revoke sessions on password change`.

Follow-up hardening:

- Added `TokenVersion` to `NonModifiableFieldsForNonAdmin`.
- Added `TestTokenVersionCannotBeSetDirectlyByNonAdmin`.
- Targeted test exit 0.
- Commit: `1b3e158e` — `fix(auth): keep token version server-managed`.

### 3. Login rate limiting

- Added an in-memory limiter in `http/auth.go`:
  - key = TCP peer IP + lower-cased attempted username;
  - threshold = 10 failures;
  - window = 5 minutes;
  - blocked attempts return HTTP 429;
  - successful login clears the key;
  - the attempted username is read from the JSON body and the body is restored
    for the selected authenticator.
- Added `http/login_rate_limit_test.go`:
  - deterministic limiter window/reset test;
  - handler test verifies ten HTTP 403 failures, then HTTP 429 for both a
    wrong and a correct password while the key is limited.
- Initial test run exposed a fixture omission (no JSON auther saved in the
  temporary Bolt storage) and exited 1; the fixture was corrected and the
  rerun exited 0. The failure was a test setup issue, not a production-code
  workaround.
- Commit: `58e1aac3` — `fix(auth): rate-limit repeated login failures`.

### 4. Security headers

- Centralized baseline headers through `globalHeaders` and the router
  middleware:
  - CSP now includes `frame-ancestors 'self'`;
  - `Referrer-Policy: same-origin`;
  - `X-Content-Type-Options: nosniff`;
  - `X-Frame-Options: SAMEORIGIN`.
- Same-origin framing was chosen instead of denying all framing.
- Added `TestSecurityHeadersAreSetByRouter`, which builds the real router and
  verifies the headers on `/health`.
- Targeted test exit 0.
- Commit: `f3dbbf19` — `fix(http): add baseline security headers`.

### 5. Command runner and hooks audit

- Execution was **not** enabled.
- Audited `cmd/root.go`, `settings`, `http/data.go`, `http/commands.go`,
  `runner/runner.go`, `runner/parser.go`, signup handling and the separate
  `auth/hook.go` path.
- Confirmed `disableExec` defaults to true and file-operation hooks plus the
  interactive handler are gated by `EnableExec`; the interactive handler also
  requires `Perm.Execute` and command-list membership.
- Added tests:
  - `cmd.TestDisableExecDefaultsToTrue`;
  - `runner.TestRunHookDoesNotExecuteCommandsWhenDisabled`;
  - `http.TestCommandsHandlerRejectsWhenExecDisabled`.
- Targeted command across `runner`, `http`, and `cmd` exited 0.
- Documented evidence and the separate auth-hook risk in
  `docs/architecture/security-design.md`.
- Commit: `303d8307` — `test(security): prove command execution stays disabled`.

### 6. Defensive security tests

- Added `http/security_defensive_test.go`:
  - five traversal spellings against the resource handler cannot return a
    file outside the user scope;
  - expired public share returns HTTP 404;
  - password-protected share without or with the wrong password returns
    HTTP 401;
  - the same share with the correct password returns HTTP 200 as a control.
- Re-ran existing and new token tests; old tokens are rejected after explicit
  revoke and after password change.
- Targeted verbose command exited 0.
- Commit: `76f92570` — `test(security): cover traversal and share rejection`.

### 7. Known issues and final regression

- Created `KNOWN_ISSUES.md` with 20 tracked risks/remainders, including the
  red frontend baseline, JWT limitations, limiter scope, command execution,
  auth hook, audit limitations, recursive performance, trash semantics and
  all major Phase 2–8 remainders.
- Final regression commands are recorded below.

## Final regression evidence for this program

| Command | Exit code | Result |
|---|---:|---|
| `go vet -p 1 ./...` | 0 | PASS |
| `go test -p 1 ./... -count=1` | 0 | PASS — all packages passed or had no test files |
| `cd frontend && pnpm run lint` | 0 | PASS — 0 errors, same 1 Prettier warning |
| `cd frontend && pnpm run test` | 1 | FAIL — same baseline: 25 passed, 4 failed in the Pinia/upload-conflict harness |
| `cd frontend && pnpm run build` | 0 | PASS — typecheck passed; Vite built in 1m 30s; large-chunk warnings remain |

No frontend source was changed by this program, so the final Vitest result is
the pre-existing baseline failure rather than a new regression.

## Push and deployment statement

- Remote push: **NOT PERFORMED**
- Deployment: **NOT PERFORMED**
- Production database/installation changes: **NONE**

## Doc Phase 2 — UI modernization & accessibility (2026-12-09)

Branch `muse/modern-filebrowser`, starting HEAD `f690ff4a`. No push, no
deploy, production untouched.

| Step | Change | Commit |
|---|---|---|
| Test harness | Active Pinia + useRouter mock for upload-conflict suite (25/29 → 29/29) | `ac409be8` |
| Design tokens | Semantic colors, surface-raised, focus, type/spacing/radius/elevation/motion/z scales; textPrimary contrast fix; visible focus; global reduced-motion | `1f6ed2cd` |
| Accessibility | ListingItem Enter/Space; BaseModal trap/restore/dialog semantics; Login labels/autocomplete/alert/button | `a35187f4` |
| Responsive | ≥44 px touch targets ≤736 px; breadcrumb overflow safety | `99906ba7` |
| Docs | `docs/architecture/frontend-design-system.md`, `docs/architecture/accessibility.md`, KI-01 resolved, KI-14 updated | this entry |

Final sequential regression:

| Command | Exit code | Result |
|---|---:|---|
| `cd frontend && pnpm run lint` | 0 | PASS — 0 errors, 1 pre-existing Prettier warning (Info.vue) |
| `cd frontend && pnpm run typecheck` | 0 | PASS |
| `cd frontend && pnpm run test` | 0 | PASS — 38/38 (6 files) |
| `cd frontend && pnpm run build` | 0 | PASS — built in 1m 27s |
| Go tests | — | NOT RUN — no backend changes in this phase |
| Browser E2E / axe | — | BLOCKED — no browser executable or axe in environment |

Audit classification summary: 13 findings — 10 VERIFIED (9 fixed,
1 already-OK), 0 OBSERVED (no browser), 3 INFERRED left open in
`docs/architecture/accessibility.md` (A11–A13).

## Doc Phase 3 — Modern File Explorer (2026-12-09)

Branch `muse/modern-filebrowser`, starting HEAD `5f88e58f` (verified;
tracked tree clean). No push, no deploy, production untouched. Initial
verification of doc Phases 0–2 re-checked in code (security headers,
login limiter, TokenVersion, Pinia harness, CSS tokens, ListingItem
keyboard) — no deviations found. Most Phase 3 features already existed
from fork Phases 1–3 and were audited, not rebuilt (see
`docs/architecture/file-explorer.md`).

| Step | Change | Commit |
|---|---|---|
| Favourites hardening | Rename/move following (incl. in-folder prefix), 404 self-heal prune; store tests | `d9c3a75e` |
| Search | Extension filter (pure util) + 250 ms debounced query; filter tests incl. scope-subset assertion | `44c83841` |
| Bulk outcomes | Sequential per-item runner; batch rename/delete report partial failures as partial | `9d48bb74` |
| Details panel + folder properties | Complementary panel, listing-data only, async cached folder size, Escape/focus contract | `86843fba` |
| Command palette | Ctrl/Cmd+K, permission-gated pure command model, combobox/listbox, Ace/prompt guards | `7a9cb9fd` |
| Performance | ListingItem formatting → computeds; pipeline benchmark 100/1k/10k | `7f26277f` |
| Style | Prettier pass confined to Phase 3 files (FileListing excluded deliberately) | `20eb6496` |
| Docs | `file-explorer.md`, `performance.md`, KI-21, changelog | this entry |

Final sequential regression:

| Command | Exit code | Result |
|---|---:|---|
| `cd frontend && npx eslint src/` | 0 | PASS — 0 errors, 235 warnings (pre-existing prettier class; Phase 3 files cleaned where confined to new code) |
| `cd frontend && npx vue-tsc -p ./tsconfig.app.json --noEmit` | 0 | PASS |
| `cd frontend && npx vitest run` | 0 | PASS — 81/81 (12 files; +43 new tests over the 38 baseline) |
| `cd frontend && npx vite build` | 0 | PASS — built in 1m 29s (pre-existing chunk-size warning) |
| Go tests | — | NOT RUN — no backend changes in this phase |
| DOM render benchmark | — | BLOCKED — node test env, no jsdom/@vue/test-utils; pipeline benchmark instead (100: ~1.0 ms, 1k: ~1.4–1.8 ms, 10k: ~7.7–10.3 ms) |
| Browser E2E | — | BLOCKED — no browser executable (unchanged) |

Virtual scrolling deliberately not applied (selection/keyboard/
drag-drop/a11y risk; progressive `showLimit` already bounds mounted
nodes) — rationale in `docs/architecture/performance.md`.

## Doc Phase 4 — Transfer Manager (2026-12-09)

Branch `muse/modern-filebrowser`, starting HEAD `c40eeefb` (verified;
tracked tree clean; Vitest re-run first: 81/81 PASS, exit 0). No push,
no deploy, production untouched. No backend changes.

Audit first: mapped the actual lifecycle (Upload.vue/FileListing →
checkConflict → ResolveConflict → handleFiles → upload store →
files.post dispatching TUS vs XHR resources) and the server TUS
handlers (POST create + in-memory registration, 3-minute TTL with
scoped deletion on expiry, HEAD offset = on-disk size, PATCH offset
validation, DELETE requiring Perm.Delete). The old store had no
per-item state at all — the manager was built as a driver layer plus
a store state machine, keeping the enqueue/conflict flow and the
concurrency limit unchanged.

| Step | Change | Commit |
|---|---|---|
| Transport drivers | `api/transfer.ts` (TUS pause/resume/cancel semantics; resources driver without pause); tus retry classification shared + fixed (no blind 401/403/409 retries); driver tests (9) | `1d5dc4e5` |
| Queue store | Unified state machine, bounded backoff retries, error classification (401/409 → needs-attention), metadata-only persistence + reselect recovery, offline/online handling, history cap 50; store tests (13) + progress-util tests (6) | `f4ce6716` |
| Queue panel | UploadFiles rewrite: per-item status/progress/controls, accessible progressbar, aria-live terminal announcements, fallback limitation note; `transfers.*` i18n en+id (451 keys, parity) | `ceb4f1d1` |
| Style | Prettier pass confined to Phase 4 files | `79a0021a` |
| Docs | `docs/architecture/transfer-manager.md`, KI-12 updated, changelog | this entry |

Final sequential regression:

| Command | Exit code | Result |
|---|---:|---|
| `cd frontend && npx eslint src/` | 0 | PASS — 0 errors (warnings: pre-existing prettier class in untouched files) |
| `cd frontend && npx vue-tsc -p ./tsconfig.app.json --noEmit` | 0 | PASS |
| `cd frontend && npx vitest run` | 0 | PASS — 109/109 (15 files; +28 new tests over the 81 baseline: 9 driver, 13 store, 6 progress) |
| `cd frontend && npx vite build` | 0 | PASS — built in 1m 31s (pre-existing chunk-size warning) |
| Go tests | — | NOT RUN — no backend changes in this phase |
| Browser E2E | — | BLOCKED — no browser executable (unchanged); upload flows covered by mocked-transport Vitest suites |

Simulation coverage in tests: lifecycle completion, abort+cleanup,
pause/resume with slot freeing, bounded-retry exhaustion, session
expiry (401), duplicate conflict (409), partial batch outcomes,
offline→online, persistence without credentials, reload recovery
with matching and mismatching file re-selection, clear history.

## Final Audit — Post-Modernization (2026-12-09)

Full audit of `877abba6..HEAD` (Phases A–I of the final brief):
git integrity (HEAD `859fd034` exact, tree clean, 51 commits, 79 A /
53 M / 0 D, no binaries), cross-phase code verification, secrets scan
over the complete diff (no active secrets; only test fixtures and
redaction-test sentinels), and a full sequential regression run:
`go vet` PASS, `go test ./... -count=1` PASS (all packages), targeted
race (share, storage/provider) PASS, eslint 0 errors, typecheck PASS,
Vitest 158/158, build PASS, locale parity 540/540 both directions.
Browser E2E remains BLOCKED (no browser executable in the VM).
Documents: `FINAL_GIT_AUDIT.md`, `DEPLOYMENT_READINESS.md`,
`BACKUP_ROLLBACK_PLAN.md`, `STAGING_DEPLOYMENT_PLAN.md`.
Decision: READY FOR PUSH (snapshot path feasible: A/M text only);
READY FOR STAGING (plan only, not executed); NOT READY FOR PRODUCTION
(E2E blocked, rollback unrehearsed, Phase 7 PARTIAL).
