import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Source-contract guard for the admin System Overview page
 * (doc Phase 8), matching the repo's other no-DOM suites — runtime
 * rendering remains blocked by the missing browser (KI-16).
 *
 * The page must: fetch once on mount plus a manual refresh (no
 * polling interval, no real-time claim), render loading/error
 * states, and render unavailable metrics explicitly instead of
 * placeholder numbers.
 */
const view = readFileSync(resolve(__dirname, "../SystemOverview.vue"), "utf8");
const router = readFileSync(
  resolve(__dirname, "../../../router/index.ts"),
  "utf8"
);
const settings = readFileSync(resolve(__dirname, "../../Settings.vue"), "utf8");

describe("SystemOverview.vue contract", () => {
  it("fetches on mount and only refreshes manually", () => {
    expect(view).toContain("onMounted(load)");
    expect(view).toContain('@click="load"');
    expect(view).not.toContain("setInterval");
  });

  it("has loading and error states", () => {
    expect(view).toContain("overview.loading");
    expect(view).toContain('<errors v-if="error"');
  });

  it("renders unavailable data explicitly, not as numbers", () => {
    expect(view).toContain("overview.notAvailable");
    expect(view).toContain("overview.unavailableMetric.");
    expect(view).toContain("overview.securityWindow");
  });

  it("is routed admin-only and nav-gated for admins", () => {
    expect(router).toContain("SystemOverview");
    const routeBlock = router.slice(router.indexOf('SystemOverview",'));
    expect(routeBlock.slice(0, 400)).toContain("requiresAdmin: true");
    expect(settings).toContain('to="/settings/system"');
    expect(settings).toContain("user?.perm.admin");
  });
});
