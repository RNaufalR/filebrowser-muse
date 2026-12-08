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

interface PreferencesState {
  density: Density;
  foldersFirst: boolean;
  typeFilter: TypeFilter;
  favorites: string[];
  sortingByPath: Record<string, FolderSorting>;
  columns: ColumnVisibility;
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
  },
});
