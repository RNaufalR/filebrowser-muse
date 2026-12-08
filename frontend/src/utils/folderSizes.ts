import { files as api } from "@/api";

/**
 * Aggregate folder sizes (item 15). The backend exposes a recursive
 * listing endpoint but no aggregated size, so sizes are summed client
 * side and cached for the whole session: each folder is fetched at
 * most once, and concurrent requests for the same folder share a
 * single in-flight promise.
 */
const cache = new Map<string, number>();
const inflight = new Map<string, Promise<number>>();

export function cachedFolderSize(url: string): number | undefined {
  return cache.get(url);
}

export function fetchFolderSize(url: string): Promise<number> {
  const hit = cache.get(url);
  if (hit !== undefined) return Promise.resolve(hit);

  const pending = inflight.get(url);
  if (pending) return pending;

  const promise = api
    .fetchAll(url)
    .then((entries) => {
      let total = 0;
      for (const entry of entries) {
        if (!entry.isDir) total += entry.size;
      }
      cache.set(url, total);
      return total;
    })
    .finally(() => {
      inflight.delete(url);
    });

  inflight.set(url, promise);
  return promise;
}
