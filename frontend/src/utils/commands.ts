/**
 * Command palette model (doc Phase 3, Ctrl/Cmd+K).
 *
 * Commands are built from an explicit context (route + permissions)
 * so unavailable actions are *absent*, not merely disabled-looking:
 * e.g. Upload and New folder only exist with the Create permission,
 * and explorer-only commands only exist on the Files view. Building
 * and filtering are pure functions so both behaviours are testable
 * without a DOM.
 */

export interface CommandActions {
  push: (path: string) => void;
  showHover: (name: string) => void;
  refresh: () => void;
  toggleDetails: () => void;
  setViewMode: (mode: "list" | "mosaic" | "mosaic gallery") => void;
  openFolder: (url: string) => void;
}

export interface CommandContext {
  /** Current route path, e.g. "/files/docs/". */
  route: string;
  isFilesView: boolean;
  perm: {
    create?: boolean;
    rename?: boolean;
    delete?: boolean;
    download?: boolean;
  };
  /** Directories of the current listing (Files view only). */
  folders: { name: string; url: string }[];
  /** Favourite URLs from the preferences store. */
  favorites: string[];
}

export interface PaletteCommand {
  id: string;
  title: string;
  group: string;
  icon: string;
  keywords: string;
  run: () => void;
}

const baseName = (url: string) => url.split("/").filter(Boolean).pop() || url;

export function buildCommands(
  ctx: CommandContext,
  actions: CommandActions,
  t: (key: string) => string
): PaletteCommand[] {
  const commands: PaletteCommand[] = [];
  const add = (
    id: string,
    title: string,
    group: string,
    icon: string,
    keywords: string,
    run: () => void
  ) => {
    commands.push({ id, title, group, icon, keywords, run });
  };
  const addKey = (
    id: string,
    titleKey: string,
    group: string,
    icon: string,
    keywords: string,
    run: () => void
  ) => add(id, t(titleKey), group, icon, keywords, run);

  // Navigation (always available)
  addKey(
    "nav-files",
    "sidebar.myFiles",
    "palette.go",
    "folder",
    "files home root",
    () => actions.push("/files/")
  );
  addKey(
    "nav-recent",
    "recent.title",
    "palette.go",
    "history",
    "recent history",
    () => actions.push("/recent")
  );
  addKey(
    "nav-search",
    "searchPage.title",
    "palette.go",
    "search",
    "search find global",
    () => actions.push("/search")
  );
  addKey(
    "nav-trash",
    "trash.title",
    "palette.go",
    "delete_outline",
    "trash recycle bin deleted",
    () => actions.push("/trash")
  );
  addKey(
    "nav-insights",
    "insights.title",
    "palette.go",
    "insights",
    "insights largest oldest storage",
    () => actions.push("/insights")
  );

  for (const fav of ctx.favorites) {
    add(
      `fav:${fav}`,
      baseName(fav),
      "palette.favorites",
      "star",
      `favorite ${fav}`,
      () => actions.push(fav)
    );
  }

  if (ctx.isFilesView) {
    for (const folder of ctx.folders) {
      add(
        `folder:${folder.url}`,
        folder.name,
        "palette.folders",
        "folder",
        `folder go open ${folder.name}`,
        () => actions.openFolder(folder.url)
      );
    }

    addKey(
      "act-refresh",
      "palette.refresh",
      "palette.actions",
      "refresh",
      "refresh reload listing",
      () => actions.refresh()
    );
    addKey(
      "act-details",
      "details.title",
      "palette.actions",
      "view_sidebar",
      "details panel toggle info properties",
      () => actions.toggleDetails()
    );
    addKey(
      "view-list",
      "palette.viewList",
      "palette.view",
      "view_list",
      "view list mode",
      () => actions.setViewMode("list")
    );
    addKey(
      "view-grid",
      "palette.viewGrid",
      "palette.view",
      "grid_view",
      "view grid mosaic mode",
      () => actions.setViewMode("mosaic")
    );
    addKey(
      "view-gallery",
      "palette.viewGallery",
      "palette.view",
      "view_module",
      "view gallery mode",
      () => actions.setViewMode("mosaic gallery")
    );

    if (ctx.perm.create) {
      addKey(
        "act-upload",
        "buttons.upload",
        "palette.actions",
        "file_upload",
        "upload add file",
        () => actions.showHover("upload")
      );
      addKey(
        "act-newdir",
        "sidebar.newFolder",
        "palette.actions",
        "create_new_folder",
        "new folder create directory mkdir",
        () => actions.showHover("newDir")
      );
      addKey(
        "act-newfile",
        "sidebar.newFile",
        "palette.actions",
        "note_add",
        "new file create",
        () => actions.showHover("newFile")
      );
    }
  }

  return commands;
}

/**
 * Rank commands for a query: exact substring matches first (earlier
 * and in the title before keywords), then subsequence ("fuzzy")
 * matches. An empty query keeps declaration order (grouped display).
 */
export function filterCommands(
  commands: PaletteCommand[],
  query: string
): PaletteCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands;

  const scored: { command: PaletteCommand; score: number }[] = [];
  for (const command of commands) {
    const title = command.title.toLowerCase();
    const haystack = `${title} ${command.keywords.toLowerCase()}`;
    let score = -1;
    const titleIndex = title.indexOf(q);
    if (titleIndex !== -1) {
      score = 1000 - titleIndex;
    } else if (haystack.includes(q)) {
      score = 500;
    } else if (isSubsequence(q, haystack.replace(/\s+/g, ""))) {
      score = 100;
    }
    if (score >= 0) scored.push({ command, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((entry) => entry.command);
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) i++;
    if (i === needle.length) return true;
  }
  return i === needle.length;
}
