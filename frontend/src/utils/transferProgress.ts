/**
 * Speed / ETA computation for transfers (doc Phase 4).
 *
 * Speed is derived only from real progress samples: at least two samples
 * spanning half a second are required before any number is reported, so
 * the UI never shows an invented speed or ETA. ETA is null whenever the
 * speed is unknown or nothing remains.
 */

export interface SpeedSample {
  bytes: number;
  time: number; // ms epoch
}

const MIN_SPAN_MS = 500;

/** Trim samples older than the window, keeping the newest ones. */
export function trimSamples(
  samples: SpeedSample[],
  windowMs = 6000
): SpeedSample[] {
  if (samples.length === 0) return samples;

  const newest = samples[samples.length - 1].time;
  return samples.filter((s) => newest - s.time <= windowMs);
}

/** Bytes per second between the oldest and newest sample, or 0 if unknown. */
export function computeSpeed(samples: SpeedSample[]): number {
  if (samples.length < 2) return 0;

  const first = samples[0];
  const last = samples[samples.length - 1];
  const spanSeconds = (last.time - first.time) / 1000;
  if (spanSeconds * 1000 < MIN_SPAN_MS) return 0;

  const delta = last.bytes - first.bytes;
  if (delta <= 0) return 0;

  return delta / spanSeconds;
}

/** Seconds remaining at the given speed, or null when it cannot be known. */
export function computeEta(
  totalBytes: number,
  sentBytes: number,
  speed: number
): number | null {
  if (speed <= 0 || totalBytes <= 0) return null;

  const remaining = totalBytes - sentBytes;
  if (remaining <= 0) return 0;

  return remaining / speed;
}

/** Percentage complete, or null when the total is unknown (e.g. folders). */
export function computePercent(
  totalBytes: number,
  sentBytes: number
): number | null {
  if (totalBytes <= 0) return null;

  return Math.min(100, (sentBytes / totalBytes) * 100);
}
