# Collaboration — evaluation and decision (doc Phase 6)

Decision: **DEFERRED.** No comments, mentions, notifications or
activity feeds were added in Phase 6. This document records the
evaluation the plan requires and the prerequisites for doing it
properly later.

## What "collaboration" would mean here

Comments or notes on files, @mentions of other users, a per-file or
global activity feed, and notifications when something changes.

## Why it is deferred

### No data model or delivery infrastructure exists

There is no comment/annotation/notification entity anywhere in the
codebase, no mail or webhook delivery, and no background job system
to fan notifications out. Every layer — storage, API, UI, delivery —
would be new. The plan's default for Phase 6 P2 is deferral unless a
*safe and simple server-side model* already exists; it does not.

### Stored-content risk

Comments are user-generated content rendered to other users. The
frontend renders them at the developer's discipline: one missed
escaping turns a comment into stored XSS in an authenticated
session — in an application whose sessions can delete files and
manage shares. A safe implementation must render comments as text
only, enforce length and rate limits, and define moderation and
deletion semantics (who can delete a comment on a file that changed
owner scope?). None of that is a small unit.

### Permission semantics are not free

A comment lives on a file; visibility must follow the file's scope
and permissions *continuously* — a user who loses access to a folder
must lose its comments too, and a file moved across scopes must not
leak its discussion. Mentions additionally need a user-directory
lookup, which today is admin-only (`GET /api/users`); exposing "who
exists" to every user for @-completion is a deliberate product
decision, not an implementation detail.

### No real-time channel — and faking one is prohibited

The application has no websocket/SSE channel; the frontend polls
nothing. Notifications or "live" activity would either arrive only
on page load (acceptable if labelled as such) or require building
the real-time layer (KI-19). Presenting polled data as real-time
collaboration is exactly the false impression the plan forbids.

## What activity *is* observable today (and its limits)

The honest subset of "activity" is the **audit log**
(`http/audit.go`, see `docs/architecture/sharing-management.md`):
logins, resource create/save/move/delete, uploads, downloads, share
create/delete/access/download, user administration — with share
credentials redacted since Phase 6. Its limits are part of the
record: local file, manual rotation, not tamper-proof (KI-06),
attribution of anonymous share access is IP-only, and requests
outside `/api/*` (e.g. loading the SPA shell) are not activity
events. It is an operator's log, not a per-file social feed, and the
UI must not present it as the latter.

## Prerequisites for a future implementation

1. A comment model stored server-side with scope-following ACL
   checks on every read, text-only rendering, length/rate limits,
   and defined moderation/deletion rules.
2. A product decision on user-directory exposure for mentions.
3. A notification store with read state, delivered on page load and
   labelled as such — or a real-time channel (SSE/websocket) with
   authentication and back-pressure, if live updates are promised.
4. Audit events for comment create/delete, designed with the same
   redaction rules as the rest of the log.
