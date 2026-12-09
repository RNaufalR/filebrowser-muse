import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { extensionOf, itemTypeLabel, parentPathOf } from "@/utils/itemDetails";

/**
 * Details panel (doc Phase 3): the model only reflects listing data
 * (no invented MIME/creation time), and the component contract —
 * complementary landmark, Escape-to-close, async folder size via the
 * shared cache, selection following.
 */

const read = (rel: string) =>
  readFileSync(resolve(__dirname, rel), "utf8").replace(/\s+/g, " ");

const panel = read("../../components/files/DetailsPanel.vue");
const listing = read("../../views/files/FileListing.vue");

describe("itemDetails model", () => {
  it("labels folders, extensions and bare types", () => {
    expect(
      itemTypeLabel({ isDir: true, name: "docs", type: "dir", extension: "" })
    ).toBe("Folder");
    expect(
      itemTypeLabel({
        isDir: false,
        name: "a.pdf",
        type: "pdf",
        extension: ".pdf",
      })
    ).toBe("PDF");
    expect(
      itemTypeLabel({
        isDir: false,
        name: "noext",
        type: "blob",
        extension: "",
      })
    ).toBe("blob");
  });

  it("derives extensions without treating dotfiles as extensions", () => {
    expect(extensionOf("archive.tar.gz")).toBe(".gz");
    expect(extensionOf(".hidden")).toBe("");
    expect(extensionOf("plain")).toBe("");
  });

  it("computes parent locations", () => {
    expect(parentPathOf("/docs/a.txt")).toBe("/docs");
    expect(parentPathOf("/a.txt")).toBe("/");
    expect(parentPathOf("/docs/")).toBe("/");
    expect(parentPathOf("/docs/sub/")).toBe("/docs");
  });
});

describe("DetailsPanel component contract", () => {
  it("is a labelled complementary landmark, not a modal dialog", () => {
    expect(panel).toContain('role="complementary"');
    expect(panel).toContain(":aria-label=\"t('details.title')\"");
    expect(panel).not.toContain("aria-modal");
  });

  it("closes on Escape in the capture phase and restores toggle focus", () => {
    expect(panel).toContain('addEventListener("keydown", keydown, true)');
    expect(panel).toContain('getElementById("details-toggle")');
    expect(panel).toContain("layoutStore.currentPrompt !== null");
  });

  it("gets folder sizes from the shared async cache, never a new scan", () => {
    expect(panel).toContain("cachedFolderSize");
    expect(panel).toContain("fetchFolderSize");
    expect(panel).toContain('t("details.calculating")');
    expect(panel).not.toContain("fetchAll");
  });

  it("only fetches a thumbnail through the existing preview endpoint", () => {
    expect(panel).toContain("api.getPreviewURL");
    expect(panel).toContain('loading="lazy"');
  });

  it("becomes a fixed sheet on mobile", () => {
    expect(panel).toContain("@media (max-width: 736px)");
    expect(panel).toContain("position: fixed");
  });
});

describe("FileListing integration", () => {
  it("renders the panel next to the listing when open", () => {
    expect(listing).toContain(
      '<details-panel v-if="layoutStore.detailsOpen" />'
    );
    expect(listing).toContain('class="listing-layout"');
  });

  it("exposes an aria-expanded toggle button", () => {
    expect(listing).toContain('id="details-toggle"');
    expect(listing).toContain(':aria-expanded="layoutStore.detailsOpen"');
    expect(listing).toContain("layoutStore.toggleDetails()");
  });
});
