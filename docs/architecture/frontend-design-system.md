# Frontend Design System

Status: implemented in doc Phase 2 (UI modernization) on branch
`muse/modern-filebrowser`. This document records the tokens that
actually exist in `frontend/src/css/_variables.css` and the rules the
core components now follow. It is not a redesign proposal.

## Tokens

Defined in `frontend/src/css/_variables.css` for `:root` (light) and
`:root.dark`:

| Group | Tokens |
|---|---|
| Accent (CloudVM identity) | `--blue` #0284c7, `--dark-blue`, `--accent` (teal) |
| Surfaces | `--background`, `--surfacePrimary`, `--surfaceSecondary`, `--surface-raised` |
| Text | `--textPrimary` (secondary text), `--textSecondary` (primary body text — historical naming, kept for compatibility) |
| Semantic | `--color-success`, `--color-warning`, `--color-error`, `--color-error-text`, `--color-info` |
| Focus | `--focus` (light: `--blue`; dark: #38bdf8) |
| Typography | `--font-family-base`, `--text-xs…--text-2xl`, `--leading-tight/normal`, `--font-weight-regular/medium/bold` |
| Spacing | `--space-1…--space-6` (4/8 px scale: 0.25–2 rem) |
| Radius | `--radius-sm/md/lg/full` |
| Elevation | `--shadow-1/2/3` |
| Motion | `--motion-fast` 100 ms, `--motion-base` 200 ms, `--easing-standard` |
| Z-index | `--z-nav` 90, `--z-sticky` 1000, `--z-dropdown` 1000, `--z-modal` 10000, `--z-toast` 11000 |
| Breakpoints (documentation only — CSS variables cannot drive `@media`) | mobile ≤736 px, tablet ≤1024 px, small ≤450 px; `--content-max-width` 960 px |

## Rules

- New core UI must consume tokens instead of hard-coded hex values.
  Legacy hard-coded values remain in some non-core styles; they are
  migrated opportunistically, not by blanket rewrite.
- `.card` uses `--radius-sm` + `--shadow-2`; dialogs
  (`.card.floating`) are `width: 90%`, `max-width: 25em`,
  `max-height: 95%` — safe at 320 px.
- Themes: light/dark via `:root.dark`; the OS-preference initial theme
  handling predates this pass and is unchanged.
- Status must not be conveyed by color alone; semantic colors are
  paired with text/icons in components.
- Motion: animations must remain functional with the global
  `prefers-reduced-motion` collapse in `base.css`.
- Identity: the CloudVM sky/teal palette and instance branding are
  configuration (see `branding/`), upstream attribution is preserved.

## Responsive layout (code-verified)

- ≤1024 px: nav narrows to 10 em; main width adjusts.
- ≤736 px: nav becomes an off-canvas drawer (left: -17 em → 0 with
  backdrop overlay), header shows menu/search buttons, file-selection
  becomes a bottom bar, listing toolbar stacks (earlier work),
  breadcrumbs scroll horizontally, touch targets ≥ 44 px for header /
  file-selection / nav actions.
- ≤450 px: list rows drop the modified column; name takes full width.
- Verification is from CSS + automated source tests; no browser
  screenshot verification was possible in this environment
  (see KNOWN_ISSUES KI-16).
