# Accessibility — Audit and Fixes (doc Phase 2)

Target: WCAG 2.2 AA *as far as verifiable in this environment*.
No browser, screen reader, or axe tooling was available; **no full
compliance claim is made**. Findings are classified:

- **VERIFIED** — proven from source code or automated tests run here.
- **OBSERVED** — seen in runtime/visual inspection. *None in this pass:
  no browser executable exists in the environment.*
- **INFERRED** — plausible from code patterns, not yet proven.

## Audit findings and status

| # | Finding | Class | Status |
|---|---|---|---|
| A1 | `base.css` reset `*:focus { outline: 0 }` removed focus outline globally; only partially compensated by a later `:focus-visible` rule | VERIFIED | **Fixed** — `:focus` removed from reset; `:focus-visible` (2 px, `--focus`) is the single indicator |
| A2 | Modal button focus used `#2195f32d` (near-transparent) | VERIFIED | **Fixed** — uses `--focus` at 2 px |
| A3 | `ListingItem` root is `role="button"`/`tabindex="0"` with no key handler: Enter/Space did nothing at item level | VERIFIED | **Fixed** — `@keydown` handler: Enter activates, Space selects (with `preventDefault`) |
| A4 | `BaseModal`: no focus trap, no focus restoration, container not focusable, Escape listener leaked at module level | VERIFIED | **Fixed** — trap on Tab, restore on unmount, `tabindex="-1"`, lifecycle-managed listener, `role="dialog"`/`aria-modal="true"` |
| A5 | Login form: placeholder-only fields (no `<label>`), no `autocomplete`, error not announced, mode toggle was a clickable `<p>` | VERIFIED | **Fixed** — labels with for/id, `username`/`current-password`/`new-password`, `role="alert"`, real `<button>` |
| A6 | Light `--textPrimary` (rgb 111) on `--surfaceSecondary` measured **4.03:1** (< 4.5:1) | VERIFIED (computed) | **Fixed** — darkened to rgb(95,95,95) = **5.12:1** (6.12:1 on background) |
| A7 | Login error banner: white on `--red` #f44336 = 3.6:1 | VERIFIED (computed) | **Fixed** — banner uses `--color-error-text` #b3261e = 6.53:1 with white text |
| A8 | Icon `.action` buttons measured ~37 px touch target | VERIFIED (computed from CSS) | **Fixed** — ≥44 px enforced ≤736 px |
| A9 | Reduced-motion only covered listing animations | VERIFIED | **Fixed** — global collapse block in `base.css` |
| A10 | Header `Action.vue` icon buttons already carry `aria-label` + `title`; Sidebar links carry `aria-label`; listing toolbar toggles carry `aria-pressed` | VERIFIED | Already OK — not reworked |
| A11 | Remaining `role="button"`/clickable elements outside the audited core (older prompts, settings sub-views) may share A3's pattern | INFERRED | Open — inventoried for a later pass; see KNOWN_ISSUES |
| A12 | RTL breadcrumb hacks (`translateX(-16em)`) are fragile and may misplace focus/overflow in RTL | INFERRED | Open — needs visual verification with a browser |
| A13 | Contrast of file-type icon colors and tag colors is decorative-only in most uses; any status conveyed solely by tag color would fail | INFERRED | Open — tags always render text alongside color today (VERIFIED in ListingItem template) |

## Measured contrast (computed from token values, sRGB/WCAG formula)

| Pair | Before | After |
|---|---:|---:|
| light textPrimary on surfaceSecondary | 4.03:1 ✗ | 5.12:1 ✓ |
| light textPrimary on background | 4.81:1 | 6.12:1 ✓ |
| dark textPrimary (60% white) on surfacePrimary | 6.26:1 ✓ | unchanged |
| dark textPrimary on surfaceSecondary | 4.91:1 ✓ | unchanged |
| focus indicator on dark surfacePrimary | 3.61:1 (`--blue`) | 6.91:1 (#38bdf8) ✓ |
| white on login error banner | 3.6:1 ✗ | 6.53:1 ✓ |
| semantic text tokens on background | n/a | success 4.93:1, warning 4.54:1, error-text 6.26:1 ✓ |

## Automated checks

`frontend/src/css/__tests__/accessibility.test.ts` (Vitest,
source-contract style matching the repo's existing `mobile.test.ts`)
asserts the token set, the focus rules, the reduced-motion block, the
ListingItem/BaseModal/Login contracts, and the 44 px mobile targets.
Full suite after this phase: **38/38 passed** (baseline was 25/29).

## Not verified

Browser E2E, screen-reader behaviour, screenshot/visual regression,
and the plan's viewport matrix (320–1920 px) as rendered — all
BLOCKED by the absence of a browser executable (KI-16). Dialog focus
behaviour is verified by code + contract tests only.
