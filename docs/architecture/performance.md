# Listing Performance (doc Phase 3, P0)

## What was measured

The Vitest environment runs in Node: there is **no jsdom, happy-dom or
@vue/test-utils** in `devDependencies`, so a rendered-DOM benchmark
(mount `FileListing`, count nodes, time paints) is **BLOCKED** in this
environment — installing a DOM stack was out of scope for this phase.
Browser E2E remains blocked for the same reason as earlier phases (no
browser executable).

What *is* measured is the listing **data pipeline** — the computeds
that filter, split, order and window items before render — driven
through the real `FileListing` `setup()` with fixture directories
(`frontend/src/views/files/__tests__/listing-pipeline.test.ts`).
Timings are logged by the test, not asserted (machines vary);
correctness (counts, render bounds) is asserted.

## Results (this VM, sequential, two runs)

| Items | Before | After |
|---:|---:|---:|
| 100 | 1.00 ms | 1.00–1.23 ms |
| 1,000 | 1.50 ms | 1.40–1.84 ms |
| 10,000 | 8.20 ms | 7.68–10.25 ms |

The pipeline is linear (~1 ms per 1,000 items) and is **not** the
bottleneck for large directories; the before/after delta is within
run-to-run noise, as expected — the optimization below targets the
DOM render path, which this environment cannot time.

## Render bounds (code metrics)

- Progressive rendering: `showLimit` starts at 50 and grows on scroll;
  the rendered groups (`dirs`, `files`, `mergedItems`) never exceed it
  (asserted for 100 / 1,000 / 10,000-item fixtures). A 10,000-item
  directory therefore mounts at most ~50 item components initially.
- Item thumbnails load lazily via the existing `v-lazy` directive;
  the details panel thumbnail uses `loading="lazy"`.
- Global search input is debounced (250 ms) so filtering does not run
  per keystroke over the full recursive result set.

## Optimization applied

`ListingItem` formatted size and modified time through **template
methods** (`humanSize()`, `humanTime()`): every re-render of every
visible item re-ran `filesize` and `dayjs` formatting. They are now
**computeds**, cached per item until its props change (commit
`7f26277f`). `v-memo` was considered and rejected: selection state
lives in the store, so memo-skipping renders would break selection
highlighting.

## Virtual scrolling — deliberately NOT applied

Consistent with the earlier fork decision (improvements item 17).
The listing's interaction model depends on full-list semantics:
range/multi selection, keyboard navigation across the whole list,
drag-and-drop, and the accessibility tree. Windowing the DOM would
put all four at risk, while the measured bottleneck does not justify
it: the data pipeline is ~1 ms/1k items and progressive rendering
already bounds mounted nodes. Revisit only if a real browser profile
shows render-bound pain at directory sizes where `showLimit`
windowing is insufficient.

## Known cost that remains

Recursive payloads: global search, Recent, folder sizes and Insights
all consume the recursive listing endpoint. On very large trees the
payload (tens of MB at home-root scale) dominates any client cost —
the same root cause as the earlier tree-picker failure, fixed there
by lazy loading. An indexed/paginated backend search is the real fix
and belongs to a backend phase, not this one.
