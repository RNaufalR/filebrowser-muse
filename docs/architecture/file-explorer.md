# Modern File Explorer (doc Phase 3)

Status of each explorer feature on branch `muse/modern-filebrowser`.
Most features predate this phase (fork Phases 1–3); this phase audited
and verified them, hardened the gaps, and built the three missing
pieces. Nothing here is deployed; the running instance is unchanged.

| Feature | Status |
|---|---|
| Details side panel | **NEW** (P0) |
| Folder properties (in panel) | **NEW** (P2) |
| Command palette | **NEW** (P1) |
| Favourites | Pre-existing, **hardened** |
| Recent | Pre-existing, verified (see honest definition) |
| Advanced search | Pre-existing, **extended** (extension filter, debounce) |
| Configurable columns | Pre-existing, verified |
| Bulk actions | Pre-existing, **hardened** (partial-failure reporting) |
| Folder sizes | Pre-existing, reused as-is by folder properties |

## Details side panel (NEW)

`frontend/src/components/files/DetailsPanel.vue`, toggled from the
listing toolbar (`view_sidebar` button, `aria-expanded`) or the
command palette. It is a `role="complementary"` landmark beside the
listing — not a modal — so the user never leaves the directory.

Content comes **only from data already loaded** by the listing:

- name, type (folder / extension-derived label), size, full path with
  a copy button, parent location, last modified (relative, absolute
  in the tooltip), a lazy thumbnail for images via the existing
  preview endpoint, and a favourite toggle.
- **Metadata limits (honest):** the listing API payload carries no
  server MIME type and no creation time, so the panel shows neither.
  Checksums remain available only through the existing Info dialog,
  computed on explicit user action — the panel never triggers heavy
  metadata fetches per item.
- Selection changes update the panel in place; multiple selections
  show an aggregate count and total (files only) size.
- Escape closes it (capture phase, yielding to open dialogs) and
  returns focus to the toggle button. On ≤736 px viewports it renders
  as a fixed right sheet so the layout is not broken.

## Folder properties (NEW, inside the panel)

With no selection, the panel describes the current folder: direct
child counts come from the loaded listing; the **total size** is
resolved asynchronously through the existing `utils/folderSizes`
session cache/inflight sharing with a "calculating…" state. No new
recursive scan is started per panel open beyond what that shared
utility already performs, and results are reused across the session.

## Command palette (NEW)

Ctrl/Cmd+K (`frontend/src/components/CommandPalette.vue`,
`frontend/src/utils/commands.ts`). Commands: navigate (Files, Recent,
Search, Trash, Insights), favourites, folders of the current listing,
Refresh, Upload, New folder, New file, view modes (List/Grid/Gallery),
and the details-panel toggle.

- Query ranking: title substring > keyword substring > subsequence.
- Keyboard: arrows move, Enter runs, Escape closes; combobox/listbox
  semantics with `aria-activedescendant`; focus trap and restoration
  reuse `BaseModal`.
- Permission gating is by **absence**: create commands do not exist
  without the Create permission, and explorer commands do not exist
  outside the Files view.
- The global shortcut is suppressed inside the Ace editor and while a
  dialog prompt owns the keyboard. It does not collide with the
  listing's existing shortcuts (`/`, arrows, Backspace).

## Favourites (pre-existing, hardened)

Pinia preferences store persisted to `localStorage`
(`cloudvm.preferences.v1`), listed in the sidebar, starred from the
listing header. Hardening in this phase:

- Renames and moves (single and bulk) rewrite favourite keys,
  including items inside a moved folder.
- A favourite whose target no longer loads (HTTP 404 in the Files
  view) is pruned instead of surfacing an error loop.
- Favourites are URLs within the user's API scope; an out-of-scope
  path cannot be produced by the UI and fails safe (404 → prune).

Persistence and the path-rewriting rules are unit-tested
(`frontend/src/stores/__tests__/preferences.test.ts`).

## Recent (pre-existing, verified) — honest definition

`/recent` lists the 100 most recently **modified** entries found by
the scoped recursive listing. It is **not** an access/open history:
File Browser does not track what a user opens, and this page does not
either. Per-user isolation comes from the API scope applied to the
recursive listing, not from any local list.

## Advanced search (pre-existing, extended)

`/search` filters **client-side** over the scoped recursive listing —
the backend query parser only supports `type:` and `case:` terms, so
richer filters cannot be pushed down. Existing: name query, type,
size range, date range, and an 8-entry search history. Added in this
phase: an **extension filter** (combinable with all others) and a
250 ms **debounced** query input. Results can never leave the user's
scope because they are a subset of the scoped endpoint's response;
the filter unit tests assert filtered output ⊆ input set. Cost
caveat: on very large trees the recursive payload itself is the
bottleneck (same class as the earlier tree-picker issue); see
`performance.md`.

## Configurable columns (pre-existing, verified)

Size / modified / type columns are toggles persisted in the same
preferences store and applied by the listing; the Type column shows
the same extension-derived label as the details panel.

## Bulk actions (pre-existing, hardened)

Built-in multi copy/move/delete/download plus fork batch rename.
Hardening: batch rename and multi delete now run through a shared
sequential runner (`frontend/src/utils/bulk.ts`) that reports
per-item outcomes — partial success is reported as partial
("done X of Y; failed: …") and the dialog stays open on failure.
Move/Copy keep the API's `Promise.all` contract: any failure surfaces
as an error, never as success.

## Folder sizes (pre-existing, reused)

`frontend/src/utils/folderSizes.ts` walks folders recursively with a
session cache and inflight de-duplication. It is expensive on huge
trees; folder properties deliberately reuse this cache instead of
introducing a second scanning strategy.
