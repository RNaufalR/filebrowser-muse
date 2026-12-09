import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildCommands,
  filterCommands,
  type CommandActions,
  type CommandContext,
  type PaletteCommand,
} from "@/utils/commands";

/**
 * Command palette (doc Phase 3): permission gating (commands are
 * absent without permission, not just disabled), Files-view scoping,
 * folder/favourite navigation commands, and query ranking.
 */

const t = (key: string) => key;

function fakeActions() {
  return {
    push: vi.fn(),
    showHover: vi.fn(),
    refresh: vi.fn(),
    toggleDetails: vi.fn(),
    setViewMode: vi.fn(),
    openFolder: vi.fn(),
  } satisfies CommandActions;
}

const baseCtx: CommandContext = {
  route: "/files/docs/",
  isFilesView: true,
  perm: { create: true, rename: true, delete: true, download: true },
  folders: [
    { name: "docs", url: "/files/docs/" },
    { name: "photos", url: "/files/photos/" },
  ],
  favorites: ["/files/docs/important.txt"],
};

const ids = (cmds: PaletteCommand[]) => cmds.map((c) => c.id);

describe("buildCommands", () => {
  it("includes navigation, folders, favourites and explorer actions", () => {
    const cmds = buildCommands(baseCtx, fakeActions(), t);
    expect(ids(cmds)).toEqual(
      expect.arrayContaining([
        "nav-files",
        "nav-recent",
        "nav-search",
        "nav-trash",
        "fav:/files/docs/important.txt",
        "folder:/files/docs/",
        "act-refresh",
        "act-details",
        "view-list",
        "act-upload",
        "act-newdir",
      ])
    );
  });

  it("hides create commands without the Create permission", () => {
    const cmds = buildCommands(
      { ...baseCtx, perm: { create: false } },
      fakeActions(),
      t
    );
    expect(ids(cmds)).not.toContain("act-upload");
    expect(ids(cmds)).not.toContain("act-newdir");
    expect(ids(cmds)).not.toContain("act-newfile");
    // non-create commands are unaffected
    expect(ids(cmds)).toContain("act-refresh");
    expect(ids(cmds)).toContain("nav-trash");
  });

  it("omits explorer-only commands outside the Files view", () => {
    const cmds = buildCommands(
      { ...baseCtx, isFilesView: false, folders: [] },
      fakeActions(),
      t
    );
    expect(ids(cmds)).not.toContain("act-upload");
    expect(ids(cmds)).not.toContain("act-refresh");
    expect(ids(cmds)).not.toContain("folder:/files/docs/");
    expect(ids(cmds)).toContain("nav-recent");
  });

  it("runs the wired actions", () => {
    const actions = fakeActions();
    const cmds = buildCommands(baseCtx, actions, t);
    const byId = (id: string) => cmds.find((c) => c.id === id)!;
    byId("act-upload").run();
    expect(actions.showHover).toHaveBeenCalledWith("upload");
    byId("folder:/files/photos/").run();
    expect(actions.openFolder).toHaveBeenCalledWith("/files/photos/");
    byId("fav:/files/docs/important.txt").run();
    expect(actions.push).toHaveBeenCalledWith("/files/docs/important.txt");
    byId("view-list").run();
    expect(actions.setViewMode).toHaveBeenCalledWith("list");
    byId("act-details").run();
    expect(actions.toggleDetails).toHaveBeenCalledTimes(1);
  });
});

describe("filterCommands", () => {
  const cmds = buildCommands(baseCtx, fakeActions(), t);

  it("keeps declaration order for an empty query", () => {
    expect(filterCommands(cmds, "")).toEqual(cmds);
    expect(filterCommands(cmds, "   ")).toEqual(cmds);
  });

  it("matches substrings in titles and keywords", () => {
    expect(ids(filterCommands(cmds, "upload"))).toContain("act-upload");
    // keyword-only match (mkdir is a keyword of New folder)
    expect(ids(filterCommands(cmds, "mkdir"))).toContain("act-newdir");
  });

  it("ranks title matches above keyword matches", () => {
    const out = filterCommands(cmds, "view");
    expect(out[0].id).toMatch(/^view-/);
  });

  it("supports subsequence (fuzzy) matches", () => {
    expect(ids(filterCommands(cmds, "upld"))).toContain("act-upload");
  });

  it("returns nothing for a non-matching query (empty state)", () => {
    expect(filterCommands(cmds, "zzzzzz")).toEqual([]);
  });
});

describe("palette component + Layout wiring (source contracts)", () => {
  const read = (rel: string) =>
    readFileSync(resolve(__dirname, rel), "utf8").replace(/\s+/g, " ");
  const palette = read("../../components/CommandPalette.vue");
  const layout = read("../../views/Layout.vue");

  it("uses combobox/listbox semantics with aria-activedescendant", () => {
    expect(palette).toContain('role="combobox"');
    expect(palette).toContain('role="listbox"');
    expect(palette).toContain('role="option"');
    expect(palette).toContain(':aria-activedescendant="activeOptionId"');
    expect(palette).toContain(':aria-selected="index === activeIndex"');
  });

  it("reuses BaseModal (focus trap, restoration, Escape) and arrow keys", () => {
    expect(palette).toContain('<base-modal @closed="close">');
    expect(palette).toContain('id="focus-prompt"');
    expect(palette).toContain('"ArrowDown"');
    expect(palette).toContain('"ArrowUp"');
    expect(palette).toContain('"Enter"');
  });

  it("Ctrl/Cmd+K opens the palette, but not in Ace or over a prompt", () => {
    expect(layout).toContain("layoutStore.paletteOpen");
    expect(layout).toContain('event.key.toLowerCase() !== "k"');
    expect(layout).toContain('closest(".ace_editor")');
    expect(layout).toContain("layoutStore.currentPrompt !== null");
  });
});
