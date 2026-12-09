# Security Design and Threat Model

## Status and scope

This document describes the security design of the actual fork code on the
`muse/modern-filebrowser` program branch. It is not a claim of certification,
penetration-test approval, or full standards compliance.

The design assumes a self-hosted deployment in which:

- the operator controls the host, database, TLS termination and storage root;
- File Browser is preferably reachable only through a trusted network or a
  TLS-terminating reverse proxy;
- command execution remains disabled;
- the process runs as a least-privilege OS account;
- users are individually accountable and are not given permissions they do
  not need;
- the Bolt database and audit log are treated as sensitive operator data.

The upstream project is archived and no longer supplies security fixes. This
fork therefore carries the maintenance and review burden for vulnerabilities
in inherited code and dependencies.

## Assets

| Asset | Why it matters |
|---|---|
| User files and directory structure | Confidentiality, integrity and availability of the primary data |
| Password hashes and user records | Account takeover and privilege escalation if altered or disclosed |
| JWT signing key in settings | A disclosed key permits arbitrary token forgery |
| Bearer JWTs | A stolen token acts as the user until expiry or revoke-all |
| Share hashes, share tokens and password hashes | Unauthorized public access to shared files |
| User scopes, rules and permissions | The authorization boundary between users and between a user and the host |
| Bolt database | Contains settings, users and share metadata |
| Audit log | Accountability evidence; may contain usernames, paths, IP addresses and timestamps |
| Host command execution capability | Equivalent to code execution as the service account if misused |
| Service availability and storage capacity | Recursive operations, uploads and downloads can exhaust resources |

## Actors and trust boundaries

### Actors

- Anonymous internet or network user.
- Authenticated low-privilege user.
- Authenticated user with create/modify/delete/share/download permissions.
- Administrator.
- Operator with host/database access.
- A malicious or compromised file, symlink, archive or shared subtree.
- A trusted reverse proxy or identity provider in proxy-auth deployments.

### Boundaries

1. **Browser/network → HTTP router.** Requests are untrusted until the route's
   authentication and authorization wrappers have run.
2. **HTTP handlers → user filesystem.** Every user receives an afero filesystem
   rooted at that user's scope. Authorization checks and filesystem confinement
   must agree on the canonical path.
3. **Public share route → owner filesystem.** A share temporarily rebases the
   owner's filesystem to the shared path. The share's password, expiry,
   permissions and download limit are part of the boundary.
4. **Application → Bolt storage.** User, settings and share records are trusted
   only to the extent that database access is restricted to the operator and
   service account.
5. **Application → OS commands.** This is the highest-risk boundary. It is
   disabled by default and must remain so unless an operator deliberately
   accepts the documented risk.
6. **Application → audit log.** Audit records are evidence, not an
   authorization input. The current middleware derives the display username
   from an unverified JWT payload only for attribution in the log; route
   authorization still verifies the JWT in `withUser`.

## Authentication design

### Methods present in code

`auth/` contains JSON, proxy, hook and no-auth authenticators.

- **JSON auth** (`auth/json.go`) looks up the user, compares the supplied
  password against a bcrypt hash, and uses a dummy bcrypt hash when the user
  does not exist to reduce timing-based enumeration.
- **Proxy auth** (`auth/proxy.go`) trusts a configured identity header. It is
  safe only when the application port is inaccessible except through the
  trusted proxy and the proxy strips/overwrites that header from clients.
- **Hook auth** (`auth/hook.go`) is a separate, administrator-configured login
  integration that invokes an external command. It is not the file-operation
  hook runner and is not a normal-user feature. Operators should treat enabling
  it as enabling code execution in the login path and review it separately.
- **No auth** removes the login boundary and must only be used in an isolated
  environment where another boundary provides equivalent protection.

### Tokens and revocation

Login and renewal issue HS256 JWTs through `printToken` in `http/auth.go`.
Claims include the user snapshot and `tv`, the user's `TokenVersion` at issue
time.

`withUser`:

- accepts tokens only through the `X-Auth` header or, for GET requests, the
  `auth` cookie;
- requires a valid HS256 signature and expiration;
- reloads the current user record;
- rejects the request when `tv` differs from the stored `TokenVersion`.

`POST /api/revoke-sessions` increments the caller's stored `TokenVersion`.
That provides **revoke-all** behavior for all previously issued tokens for
that user. Password changes are connected to the same mechanism by this
modernization program so a password change also revokes older sessions.

This is not an opaque server-side session system:

- there is no per-token or per-device session record;
- an individual token cannot be revoked without revoking all tokens for the
  user;
- logout in a client does not by itself invalidate a copied token;
- there is no separate refresh-token family, rotation history, or idle-timeout
  record;
- token lifetime is controlled by `TokenExpirationTime` (default handler
  fallback: two hours).

Those limitations are retained knowingly for this phase because replacing the
entire auth model safely requires a dedicated migration design and broader
client testing. They are recorded in `KNOWN_ISSUES.md`.

### Password handling

- Password creation/change paths use `users.ValidateAndHashPwd` and the
  configured minimum length (default constant: 12).
- Plaintext passwords are not stored by the application.
- Sensitive user updates in `userPutHandler` require the current password for
  JSON auth when the requested fields are sensitive.
- Non-administrators cannot modify protected fields listed by
  `NonModifiableFieldsForNonAdmin`, and locked-password users cannot change
  their own password.
- Signup forces `Perm.Admin = false`, `Perm.Execute = false`, and an empty
  command list even if defaults are broader.

## Authorization and filesystem confinement

Authorization is enforced in backend handlers, not only in the UI:

- `withUser` establishes identity.
- `withAdmin` additionally requires `Perm.Admin`.
- `withSelfOrAdmin` limits user-record access and modification.
- Resource handlers check the relevant permission (`Create`, `Modify`,
  `Delete`, `Rename`, `Download`, `Share`, `Execute`) for the operation.
- Global rules and per-user rules are evaluated by `data.Check` /
  `data.CheckRules`.
- Recursive copy/move/delete paths use descendant checks so denying a child
  path is not bypassed by operating on its parent.

Paths are canonicalized by `canonicalizeRequestPath` and `slashClean` before
rule evaluation and filesystem use. This makes separator and traversal
spellings converge on one virtual path.

Unless `FollowExternalSymlinks` is enabled, `files.NewFs` returns a
`ScopedFs`. The scoped filesystem resolves symlink targets and rejects
operations whose target escapes the user's root, including dangling symlink
write cases covered by tests. Enabling `FollowExternalSymlinks` intentionally
weakens this boundary and is documented in code as unsafe.

HideDotfiles is both a display preference and a check in `data.Check`:
for a user with `hideDotfiles`, hidden path components are rejected by that
checker. Administrators must still treat the underlying OS permissions and
storage root as the primary host boundary; a web application root is not a
substitute for OS isolation.

## Sharing design

Public shares are loaded by hash through share storage. Share storage treats
an expired link as non-existent and deletes it on access paths that enumerate
or fetch it.

For a valid share, `withHashFile`:

- checks the share password when one is set, accepting either the dedicated
  password header or the share's bypass token;
- requires the owner's current `Share` and `Download` permissions;
- rebases the owner's filesystem to the shared path;
- uses the scoped filesystem unless external symlinks are explicitly allowed;
- preserves the original checker prefix so rules below the share root still
  apply.

Project Phase 3 added optional `MaxDownloads`. `publicDlHandler` refuses with
HTTP 410 once the stored count reaches the cap and increments the count before
serving a download.

Residual share risks include bearer-link disclosure, race/atomicity limits in
the download counter under concurrent requests, and the fact that a user who
can download a file can redistribute its contents outside the application.

## Upload, download and resource-exhaustion controls

Existing controls found in code include:

- authentication request bodies are capped at 1 MiB with `MaxBytesReader`;
- TUS uses configured chunk size and retry count (defaults 10 MiB and 5);
- TUS handlers and tests cover upload-length enforcement, symlink escape,
  multi-chunk upload and connection behavior after rejected patches;
- raw/preview/resource handlers use the same user filesystem and permission
  checks;
- recursive listing/search and folder-size computation can consume substantial
  CPU, memory, network and time on large roots and are therefore a denial-of-
  service concern even for authorized users.

This phase does not claim complete upload content inspection, malware
scanning, archive-bomb protection, quota enforcement or global request-rate
limiting. Those remain known risks where not implemented by the inherited
code.

## Command execution and hooks

There are two distinct execution surfaces.

### Interactive commands and file-operation hooks

- CLI/config flag `disableExec` defaults to `true`; `EnableExec` is derived by
  negating it in `cmd/root.go`.
- `http/data.go` constructs `runner.Runner` with `Enabled: server.EnableExec`.
- `runner.Runner.RunHook` checks `r.Enabled` before and after the wrapped file
  operation before invoking configured hooks.
- `http/commands.go` rejects interactive commands unless both
  `server.EnableExec` is true and the authenticated user has `Perm.Execute`.
  It additionally requires the parsed command name to be present in that
  user's command list.
- Signup strips execute permission and commands from new self-registered
  users.

Decision: **command execution remains disabled by default and is not enabled
by this program.** No general shell is added. No test in this program turns on
execution against a real user command.

Residual risk: an operator who enables execution, grants `Perm.Execute`, or
configures hooks is intentionally crossing a high-risk boundary. Commands run
with the service account's OS privileges and inherited environment patterns in
the runner. The safe operating posture is to leave execution disabled, keep
command lists empty, and run the service as a dedicated least-privilege user.

### Authentication hook

`auth/hook.go` can run an administrator-configured command during login when
hook auth is selected. It receives credentials through the process
environment. This is separate from `EnableExec`. It must be treated as a
deliberate operator integration, reviewed as code execution, protected by
host configuration controls, and avoided unless required.

### Phase 1 audit evidence

The following tests were added or used for this audit:

- `cmd.TestDisableExecDefaultsToTrue` verifies the root command's
  `disableExec` flag default is the string `true`.
- `runner.TestRunHookDoesNotExecuteCommandsWhenDisabled` configures
  before/after upload hooks that would create a marker file, constructs the
  runner with `Enabled: false`, verifies the wrapped operation still runs,
  and verifies the marker is not created.
- `http.TestCommandsHandlerRejectsWhenExecDisabled` gives the test user
  `Perm.Execute = true`, connects to the real command websocket handler with
  `EnableExec: false`, and verifies the response is `Command not allowed.`

Code inspection also confirmed:

- file-operation resource handlers receive `Runner.Enabled` only from
  `server.EnableExec` through `http/data.go`;
- settings can contain global and per-user command lists, but list membership
  is checked only after the execution gates in `http/commands.go`;
- signup strips execution permission and command lists;
- no code or configuration in this program enables execution.

## HTTP response protections

The router already sets a limited Content Security Policy. Index and static
handlers also set `X-Content-Type-Options: nosniff`, and index responses set a
legacy XSS-protection header.

This program centralizes baseline response protections at the router layer so
API and public responses are not dependent on individual handlers:

- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: same-origin`
- `X-Frame-Options: SAMEORIGIN`
- CSP includes `frame-ancestors 'self'`

`SAMEORIGIN`/`'self'` was selected instead of `DENY`/`'none'` to avoid
breaking legitimate same-origin framing while blocking cross-origin framing.
TLS-only headers such as HSTS are deployment/proxy responsibilities because
the application may be served over plain HTTP on a trusted local network;
operators terminating HTTPS should set HSTS at the TLS endpoint after
confirming all subdomains and access paths are HTTPS-ready.

## Audit logging

`http/audit.go` appends JSON-lines records for classified sensitive actions:
login, resource create/save/move/delete, TUS creation, share create/delete,
raw/share downloads and user CRUD. Records contain time, best-effort username,
action, path, status and client IP. The default file is `audit.log` in the
server working directory; `FB_AUDIT_LOG` can override it. Files are opened
with mode `0600`.

Limitations:

- It is not a tamper-proof or remotely shipped audit system.
- A default relative path can be inside the served root depending on operator
  layout; operators should place it outside all user scopes.
- It can contain sensitive operational metadata and must be protected and
  rotated by the operator.
- Requests not matched by `auditAction` are not recorded.

## Security decisions made in this phase

1. Keep JWT + `TokenVersion` for now; extend it to password changes rather
   than performing an untested opaque-session rewrite.
2. Provide revoke-all semantics, and document that per-session revocation is
   still unavailable.
3. Add a small in-memory login limiter rather than introducing a new external
   dependency or state service.
4. Add central response headers with same-origin framing rather than denying
   all framing.
5. Keep command execution disabled and verify its gates; do not redesign it
   into a new job system in this phase.
6. Prefer existing test harnesses and temporary fixtures; never test against
   the production database or installation.

## Deployment hardening baseline

Operators should:

- place the service behind HTTPS or restrict it to a trusted network/VPN;
- ensure proxy-auth headers cannot be supplied directly by clients;
- run as a dedicated non-root OS user where possible;
- make the storage root no broader than necessary;
- protect the Bolt database and audit log with restrictive file permissions;
- keep `disableExec` enabled (the default) and command lists empty;
- use long unique passwords and the revoke-all control after suspected token
  disclosure;
- back up the database and files together and test restoration on isolated
  data;
- monitor disk use and audit logs;
- update Go, Node and dependency lockfiles through a reviewed process because
  upstream is archived.

## Verification strategy for this phase

- Unit/integration tests in the existing Go `http` package harness.
- Temporary directories and temporary Bolt databases only.
- Tests for password-change revocation, login limiter behavior, response
  headers, traversal handling, share expiry/password behavior, old-token
  rejection, and disabled command execution gates.
- Full Go regression and frontend build at the end of the phase.
