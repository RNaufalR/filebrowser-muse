import { defineStore } from "pinia";

export type Density = "comfortable" | "compact";
export type TypeFilter =
  | "all"
  | "folder"
  | "image"
  | "video"
  | "audio"
  | "document"
  | "archive"
  | "code";

export interface FolderSorting {
  by: string;
  asc: boolean;
}

export interface ColumnVisibility {
  size: boolean;
  modified: boolean;
  type: boolean;
}

/** Tags and a colour label attached to one item (item 50). */
export interface ItemTag {
  tags: string[];
  color: string;
}

export const TAG_COLORS: Record<string, string> = {
  red: "#e53935",
  orange: "#fb8c00",
  yellow: "#fdd835",
  green: "#43a047",
  teal: "#00897b",
  blue: "#1e88e5",
  purple: "#8e24aa",
  gray: "#757575",
};

interface PreferencesState {
  density: Density;
  foldersFirst: boolean;
  typeFilter: TypeFilter;
  favorites: string[];
  sortingByPath: Record<string, FolderSorting>;
  columns: ColumnVisibility;
  itemTags: Record<string, ItemTag>;
  tagFilter: string;
}

const STORAGE_KEY = "cloudvm.preferences.v1";

function loadState(): PreferencesState {
  const fallback: PreferencesState = {
    density: "comfortable",
    foldersFirst: true,
    typeFilter: "all",
    favorites: [],
    sortingByPath: {},
    columns: { size: true, modified: true, type: true },
    itemTags: {},
    tagFilter: "",
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PreferencesState>;
    return {
      density: parsed.density === "compact" ? "compact" : "comfortable",
      foldersFirst: parsed.foldersFirst !== false,
      typeFilter: (parsed.typeFilter as TypeFilter) || "all",
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      sortingByPath:
        parsed.sortingByPath && typeof parsed.sortingByPath === "object"
          ? parsed.sortingByPath
          : {},
      columns: {
        size: parsed.columns?.size !== false,
        modified: parsed.columns?.modified !== false,
        type: parsed.columns?.type !== false,
      },
      itemTags:
        parsed.itemTags && typeof parsed.itemTags === "object"
          ? (parsed.itemTags as Record<string, ItemTag>)
          : {},
      tagFilter: typeof parsed.tagFilter === "string" ? parsed.tagFilter : "",
    };
  } catch {
    return fallback;
  }
}

function persist(state: PreferencesState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // storage may be unavailable (private mode); preferences stay in memory
  }
}

/**
 * Client-side preferences that File Browser does not persist server-side:
 * display density, folder grouping, type filter, favourites and the
 * per-folder sorting choice (item 11). Server-side user settings remain
 * the source of truth for the global sorting/view mode.
 */
export const usePreferencesStore = defineStore("preferences", {
  state: (): PreferencesState => loadState(),
  getters: {
    isFavorite: (state) => (path: string) => state.favorites.includes(path),
    tagFor: (state) => (path: string) => state.itemTags[path],
    allTags: (state) => {
      const all = new Set<string>();
      for (const entry of Object.values(state.itemTags)) {
        for (const tag of entry.tags) all.add(tag);
      }
      return [...all].sort();
    },
  },
  actions: {
    save() {
      persist(this.$state as PreferencesState);
    },
    setDensity(density: Density) {
      this.density = density;
      this.save();
    },
    setFoldersFirst(value: boolean) {
      this.foldersFirst = value;
      this.save();
    },
    setTypeFilter(filter: TypeFilter) {
      this.typeFilter = filter;
      this.save();
    },
    toggleFavorite(path: string) {
      const index = this.favorites.indexOf(path);
      if (index === -1) {
        this.favorites.push(path);
      } else {
        this.favorites.splice(index, 1);
      }
      this.save();
    },
    removeFavorite(path: string) {
      const index = this.favorites.indexOf(path);
      if (index === -1) return;
      this.favorites.splice(index, 1);
      this.save();
    },
    /**
     * Keep favourites pointing at real items after a rename/move:
     * an exact match is rewritten, and favourites inside a moved
     * folder follow it by prefix. Unrelated entries are untouched.
     */
    updateFavoritePath(from: string, to: string) {
      if (from === to) return;
      // Favourite keys for folders carry a trailing slash; keep it so
      // later isFavorite(url) lookups keep matching.
      const target = from.endsWith("/") && !to.endsWith("/") ? `${to}/` : to;
      let changed = false;
      this.favorites = this.favorites.map((fav) => {
        if (fav === from) {
          changed = true;
          return target;
        }
        if (from.endsWith("/") && fav.startsWith(from)) {
          changed = true;
          return target + fav.slice(from.length);
        }
        return fav;
      });
      if (changed) this.save();
    },
    /** Drop every favourite for which `keep` returns false. */
    pruneFavorites(keep: (path: string) => boolean) {
      const next = this.favorites.filter(keep);
      if (next.length !== this.favorites.length) {
        this.favorites = next;
        this.save();
      }
    },
    setColumn(column: keyof ColumnVisibility, visible: boolean) {
      this.columns[column] = visible;
      this.save();
    },
    setSortingForPath(path: string, sorting: FolderSorting) {
      this.sortingByPath[path] = { ...sorting };
      this.save();
    },
    sortingForPath(path: string): FolderSorting | undefined {
      return this.sortingByPath[path];
    },
    setItemTag(path: string, value: ItemTag | null) {
      if (!value || (value.tags.length === 0 && !value.color)) {
        delete this.itemTags[path];
      } else {
        this.itemTags[path] = { tags: [...value.tags], color: value.color };
      }
      this.save();
    },
    setTagFilter(tag: string) {
      this.tagFilter = tag;
      this.save();
    },
  },
});
