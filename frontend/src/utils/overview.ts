/**
 * Pure helpers for the admin System Overview page (doc Phase 8).
 * They only format or select values the overview API actually
 * returned — nothing here invents a metric.
 */

/** Format a duration in seconds using the two largest whole units. */
export function formatUptime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const units: Array<[number, string]> = [
    [86400, "d"],
    [3600, "h"],
    [60, "m"],
    [1, "s"],
  ];
  const parts: string[] = [];
  let rest = s;
  for (const [size, label] of units) {
    if (parts.length === 2) break;
    const value = Math.floor(rest / size);
    if (value > 0 || (label === "s" && parts.length === 0)) {
      parts.push(`${value}${label}`);
      rest -= value * size;
    }
  }
  return parts.join(" ");
}

/** Percentage used, or null when the total is not a real figure. */
export function percentUsed(used: number, total: number): number | null {
  if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0) {
    return null;
  }
  return Math.round((used / total) * 1000) / 10;
}

/**
 * Count of requests in a status class. The backend map only contains
 * classes that occurred, so a missing key is a true zero.
 */
export function classCount(
  byClass: Record<string, number>,
  cls: string
): number {
  return byClass[cls] ?? 0;
}

/** Names of the capabilities a provider actually proves true. */
export function enabledCapabilities(
  capabilities: Record<string, boolean>
): string[] {
  return Object.keys(capabilities)
    .filter((k) => capabilities[k])
    .sort();
}

/** Normalize a health status string to the three known tones. */
export function healthTone(status: string): "ok" | "degraded" | "unknown" {
  if (status === "ok") return "ok";
  if (status === "degraded") return "degraded";
  return "unknown";
}
