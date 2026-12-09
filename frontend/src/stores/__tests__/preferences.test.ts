import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { usePreferencesStore } from "@/stores/preferences";

/**
 * Favourites robustness (doc Phase 3): persistence across a fresh
 * store instance (i.e. a page refresh), and safe handling of entries
 * whose target was renamed, moved or deleted.
 */

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

const storage = new MemoryStorage();

function freshStore() {
  setActivePinia(createPinia());
  return usePreferencesStore();
}

describe("preferences store — favourites", () => {
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("localStorage", storage);
  });

  it("persists favourites across store instances (page refresh)", () => {
    const first = freshStore();
    first.toggleFavorite("/files/docs/");
    first.toggleFavorite("/files/report.pdf");

    const second = freshStore();
    expect(second.favorites).toEqual(["/files/docs/", "/files/report.pdf"]);
    expect(second.isFavorite("/files/docs/")).toBe(true);
    expect(second.isFavorite("/files/other/")).toBe(false);
  });

  it("toggleFavorite removes an existing entry", () => {
    const store = freshStore();
    store.toggleFavorite("/files/a.txt");
    store.toggleFavorite("/files/a.txt");
    expect(store.favorites).toEqual([]);
  });

  it("removeFavorite drops a stale entry and persists the removal", () => {
    const store = freshStore();
    store.toggleFavorite("/files/gone.txt");
    store.toggleFavorite("/files/kept.txt");
    store.removeFavorite("/files/gone.txt");
    expect(store.favorites).toEqual(["/files/kept.txt"]);
    expect(freshStore().favorites).toEqual(["/files/kept.txt"]);
    // removing an unknown path is a no-op, never an error
    store.removeFavorite("/files/never-there.txt");
    expect(store.favorites).toEqual(["/files/kept.txt"]);
  });

  it("updateFavoritePath rewrites an exact match and keeps folder slash", () => {
    const store = freshStore();
    store.toggleFavorite("/files/docs/");
    store.updateFavoritePath("/files/docs/", "/files/documents");
    expect(store.favorites).toEqual(["/files/documents/"]);
  });

  it("updateFavoritePath moves favourites inside a renamed folder", () => {
    const store = freshStore();
    store.toggleFavorite("/files/docs/");
    store.toggleFavorite("/files/docs/inner.txt");
    store.toggleFavorite("/files/unrelated.txt");
    store.updateFavoritePath("/files/docs/", "/files/papers/");
    expect(store.favorites).toEqual([
      "/files/papers/",
      "/files/papers/inner.txt",
      "/files/unrelated.txt",
    ]);
  });

  it("updateFavoritePath is a no-op when nothing matches", () => {
    const store = freshStore();
    store.toggleFavorite("/files/a.txt");
    store.updateFavoritePath("/files/zzz.txt", "/files/yyy.txt");
    expect(store.favorites).toEqual(["/files/a.txt"]);
  });

  it("pruneFavorites drops entries rejected by the predicate", () => {
    const store = freshStore();
    store.toggleFavorite("/files/exists.txt");
    store.toggleFavorite("/files/deleted.txt");
    store.pruneFavorites((p) => p !== "/files/deleted.txt");
    expect(store.favorites).toEqual(["/files/exists.txt"]);
  });
});
