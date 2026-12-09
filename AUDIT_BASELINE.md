# Audit Baseline — Muse Modernization Program

## Metadata

- Audit date: 2026-12-09 (Asia/Jakarta)
- Repository: `RNaufalR/filebrowser`
- Local repository: `~/workspace/filebrowser-fork`
- Remote: `origin https://github.com/RNaufalR/filebrowser` (fetch/push; no credential shown)
- Upstream snapshot named by the execution plan: `833d908884d5c801f30f5c098d7977177eb3a36b` (`master`)
- Actual starting point for this program: `877abba6df8017929009ab013db264c0e3906e94`
- Starting branch: `improve/phase-3`
- Working branch created for this program: `muse/modern-filebrowser`
- Working-tree state before the branch was created: no tracked changes; three pre-existing untracked local binaries were present (`filebrowser-cloudvm`, `filebrowser-cloudvm2`, `filebrowser-cloudvm3`) and were left untouched and excluded from commits.
- Production installation/database: not touched. All tests in this program use the repository's temporary fixtures.

## Reasoned baseline deviation

The execution plan's snapshot describes a pristine upstream fork at `833d908`. That is no longer the actual state of this repository. The fork already contains the project's own Phase 1–3 work on `improve/phase-3`, deployed locally elsewhere as `v2.63.23-cloudvm.3`.

Creating `muse/modern-filebrowser` from `master` would discard or duplicate that work. The working branch was therefore created from verified local `improve/phase-3` HEAD `877abba6df8017929009ab013db264c0e3906e94`. This is a deliberate, documented deviation from the plan's snapshot, not a claim that the snapshot was wrong at the time it was audited.

`master` was not changed.

## Environment observed

| Item | Observed value |
|---|---|
| OS/kernel context | Linux environment provided to Muse; detailed kernel was not required for the baseline commands and was not inferred |
| Go | `go1.27.4 linux/amd64` |
| Node.js | `v24.22.1` |
| pnpm | `10.33.4` |
| Git | `2.43.0` |
| Python | `3.12.3` |
| Memory at initial check | 7.8 GiB total, 7.3 GiB used, 568 MiB available, 1.0 GiB swap |
| Disk at initial check | 150 GB filesystem, 17 GB used, 133 GB available |
| Browser/test tooling | No Chromium/Chrome/Playwright executable was found on `PATH` by the baseline probe; browser E2E was therefore not run |

Resource controls used for heavy commands:

- `PATH="$HOME/.local/bin:$PATH"`
- `GOMEMLIMIT=1500MiB`
- Go parallelism `-p 1` where the command supports it
- `NODE_OPTIONS=--max-old-space-size=1536`
- Commands were run sequentially.

## Repository and entrypoint map

### Backend

- `main.go` delegates to `cmd.Execute()`.
- `cmd/root.go` builds storage, image service, upload cache, server settings, listener and `fbhttp.NewHandler`.
- `http/http.go` creates the Gorilla mux router, installs the existing CSP middleware and audit middleware, and registers health, static, authentication, user, resource, TUS, usage, share, settings, raw, preview, command, search, subtitle and public-share routes.
- Backend areas: `auth/`, `cmd/`, `diskcache/`, `files/`, `fileutils/`, `http/`, `img/`, `rules/`, `runner/`, `search/`, `settings/`, `share/`, `storage/bolt/`, `users/`, and `version/`.

### Frontend

- Vue 3 + TypeScript + Pinia + Vue Router + Vite under `frontend/`.
- Official package scripts:
  - `pnpm run lint` → `eslint src/`
  - `pnpm run typecheck` → `vue-tsc -p ./tsconfig.app.json --noEmit`
  - `pnpm run test` → `vitest run`
  - `pnpm run build` → `pnpm run typecheck && vite build`

### Official build/CI discovery

- `Taskfile.yml`:
  - `task build:frontend` runs `pnpm install --frozen-lockfile` and `pnpm run build` in `frontend/`.
  - `task build:backend` runs `go build` with version/commit linker flags.
  - `task build` runs frontend then backend.
- `.github/workflows/ci.yaml` runs frontend lint, frontend tests, backend lint through golangci-lint, `go test --race ./...`, and `task build`.
- The local baseline did not run `pnpm install`; dependencies were already present and the lockfile workflow was not repeated unnecessarily.
- The local backend binary evidence used `go build -p 1 -o /tmp/filebrowser-baseline .` so no additional binary was written into the repository.

### Test inventory found

- 38 Go test files across auth, cmd, diskcache, files, fileutils, http, img, rules, runner, settings, storage/bolt and users.
- 5 frontend Vitest files:
  - `frontend/src/components/prompts/__tests__/copy-move-conflict.test.ts`
  - `frontend/src/css/__tests__/mobile.test.ts`
  - `frontend/src/utils/__tests__/check-conflict.test.ts`
  - `frontend/src/utils/__tests__/upload.test.ts`
  - `frontend/src/views/files/__tests__/upload-conflict-resolution.test.ts`

## Baseline command results

All commands below were run sequentially from the actual working tree before product-source changes for this program.

| # | Command | Exit code | Status | Evidence / sanitized notes |
|---:|---|---:|---|---|
| 1 | `git status --short --branch` | 0 | PASS | Branch `improve/phase-3`; only the three untracked local binaries listed above |
| 2 | `git remote -v` | 0 | PASS | `origin https://github.com/RNaufalR/filebrowser` |
| 3 | `git branch --show-current` | 0 | PASS | `improve/phase-3` before branch creation |
| 4 | `git log -5 --oneline --decorate` | 0 | PASS | HEAD `877abba6` |
| 5 | `git rev-parse HEAD` | 0 | PASS | `877abba6df8017929009ab013db264c0e3906e94` |
| 6 | `git diff --stat` | 0 | PASS | No tracked diff |
| 7 | `git submodule status` | 0 | PASS | No output |
| 8 | `cd frontend && pnpm run lint` | 0 | PASS with warning | ESLint reported 0 errors and 1 Prettier warning in `src/components/prompts/Info.vue` |
| 9 | `cd frontend && pnpm run typecheck` | 0 | PASS | `vue-tsc` completed without errors |
| 10 | `cd frontend && pnpm run test` | 1 | FAIL | Vitest: 25 passed, 4 failed, 29 total. All four failures were in `upload-conflict-resolution.test.ts` and raised `getActivePinia() was called but there was no active Pinia` from `FileListing.vue` when it called the Phase 1–3 preferences store. This is a pre-existing test-harness/product integration failure in the actual baseline. |
| 11 | `cd frontend && pnpm run build` | 0 | PASS | Typecheck passed and Vite completed (`✓ built in 1m 30s`). Vite warned that several chunks exceed 500 kB. |
| 12 | `go vet -p 1 ./...` | 0 | PASS | No output |
| 13 | `go test -p 1 ./...` | 0 | PASS | All packages passed or had no test files; `http` passed in 0.754s and several packages used cache |
| 14 | `go test -race -p 1 ./http/ ./users/ ./auth/` | 0 | PASS (targeted) | `http` 10.016s, `users` 1.182s, `auth` 6.373s |
| 15 | `go test -race ./...` | — | SKIPPED | The full race suite was not run because the initial environment had only 568 MiB available memory. A targeted race run over the security-relevant `http`, `users`, and `auth` packages was run instead and passed. |
| 16 | `go build -p 1 -o /tmp/filebrowser-baseline .` | 0 | PASS | Produced a 46 MB temporary binary outside the repository |

## Mapping: execution-plan demands vs. the fork's existing Phase 1–3 work

| Plan area | Actual state found at `877abba6` | Baseline conclusion |
|---|---|---|
| Session revocation | Implemented in project Phase 3 as per-user `TokenVersion` in `users.User`, JWT claim `tv`, rejection in `withUser`, and `POST /api/revoke-sessions`. Existing `TestTokenVersionRevokesOldTokens` passed as part of `go test ./...`. | Already implemented for revoke-all. Remaining Phase 1 gap: password changes do not yet raise `TokenVersion`. |
| Audit log | Implemented as JSON-lines append-only middleware in `http/audit.go`, with `/audit` UI work in the project Phase 3 history. It records login/create/save/move/delete/upload/share/download/user CRUD classifications. | Already implemented, subject to the limitations documented in `KNOWN_ISSUES.md`. |
| Share download limit | Implemented as `MaxDownloads`/`Downloads` on `share.Link`, enforced by `publicDlHandler` with HTTP 410 after the cap. Existing test passed in the Go suite. | Already implemented. |
| Import from URL | Implemented as `POST /api/import` with scheme and size controls and tests. | Already implemented; not a remaining Phase 1 security item in this program. |
| Recycle bin | Implemented by moving deleted material to `cloudvm-trash/` and providing a `/trash` view. | Already implemented by project Phase 3; semantic limitations remain a known issue, not a Phase 1 task here. |
| Tags, duplicate finder, insights, global search UI, preferences | Present from project Phases 1–3. Some use recursive walks and can be expensive on very large roots. | Already implemented in some form; performance risks remain documented. |
| Login rate limiting | No limiter was found around `loginHandler` or JSON auth during the initial code inspection. | Remaining Phase 1 gap addressed by this program. |
| Security headers | Router sets a limited CSP. `http/headers.go` sets `Cache-Control`. No `nosniff`, Referrer-Policy, or frame-ancestors/X-Frame-Options policy was found in the initial inspection. | Remaining Phase 1 gap addressed by this program. |
| Command runner/hooks | `EnableExec` is carried into `runner.Runner` and the interactive command handler checks both `EnableExec` and `user.Perm.Execute`. CLI flag `disableExec` defaults to `true`. | Must remain disabled; Phase 1 work is audit/test/documentation only. |
| Password change revocation | `userPutHandler` validates and hashes a changed password but did not increment `TokenVersion` in the inspected code. | Remaining Phase 1 gap addressed by this program. |
| Full server-side opaque sessions, refresh rotation, idle timeout | Not implemented; JWT + `TokenVersion` is the current design. | Known architectural remainder; not silently claimed as complete. |
| Two-factor/passkeys, per-folder ACL, quotas, multi-source storage | Not implemented in the actual baseline. | Deferred Phase 2–8 work and known issues. |

## Known baseline risks and untested areas

- Frontend Vitest baseline is red: 4 failures caused by an active Pinia requirement introduced by the preferences store used in `FileListing.vue`, while the older upload-conflict test harness does not provide/mock that store.
- No browser E2E or visual test was run because no browser executable was found on `PATH`.
- Full `go test -race ./...` was skipped for resource reasons; targeted race tests passed.
- `golangci-lint` and dependency vulnerability scanners were not established as locally available baseline commands in this phase; no result is claimed for them.
- The upstream project is archived and its upstream `SECURITY.md` says no version receives security fixes. This fork must therefore carry its own maintenance burden.
- JWTs remain self-contained bearer tokens. `TokenVersion` provides revoke-all semantics, not per-token/per-device revocation or opaque server-side sessions.
- Recursive operations can be expensive on very large directory trees.
- Command execution remains a high-risk capability even though it is disabled by default.

## Phase 0 conclusion

Phase 0 is complete as an audit: repository identity, actual starting commit, branch, structure, official commands, toolchain, and baseline results were verified from the local environment. The one red baseline suite is the frontend Vitest suite described above; it is recorded as a failure rather than hidden.
