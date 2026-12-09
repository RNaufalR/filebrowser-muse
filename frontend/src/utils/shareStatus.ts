/**
 * Share status classification for the sharing management page
 * (doc Phase 6). Everything here is derived exclusively from fields
 * the share API actually returns (server-issued unix timestamps and
 * the download counter) — no invented metrics.
 *
 * Note on "expired": the backend deletes an expired share the first
 * time it is accessed or listed after its expiry, so expired shares
 * normally never reach this code. The status still exists so a stale
 * list renders honestly instead of calling a dead share "active".
 */

export type ShareStatus = "active" | "expiring" | "exhausted" | "expired";

export const EXPIRING_SOON_SECONDS = 7 * 24 * 3600;

export function shareStatus(link: Share, nowSeconds: number): ShareStatus {
  const expire = link.expire ?? 0;
  if (expire !== 0 && expire <= nowSeconds) {
    return "expired";
  }
  if (
    (link.maxDownloads ?? 0) > 0 &&
    (link.downloads ?? 0) >= (link.maxDownloads ?? 0)
  ) {
    return "exhausted";
  }
  if (expire !== 0 && expire - nowSeconds <= EXPIRING_SOON_SECONDS) {
    return "expiring";
  }
  return "active";
}

export interface ShareSummary {
  total: number;
  active: number;
  expiringSoon: number;
  passwordProtected: number;
  exhausted: number;
}

export function summarizeShares(
  links: readonly Share[],
  nowSeconds: number
): ShareSummary {
  const summary: ShareSummary = {
    total: links.length,
    active: 0,
    expiringSoon: 0,
    passwordProtected: 0,
    exhausted: 0,
  };
  for (const link of links) {
    const status = shareStatus(link, nowSeconds);
    if (status === "active" || status === "expiring") {
      summary.active += 1;
    }
    if (status === "expiring") {
      summary.expiringSoon += 1;
    }
    if (status === "exhausted") {
      summary.exhausted += 1;
    }
    if (link.hasPassword) {
      summary.passwordProtected += 1;
    }
  }
  return summary;
}
