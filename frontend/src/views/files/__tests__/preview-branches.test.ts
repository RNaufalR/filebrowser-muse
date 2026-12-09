import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Regression guard for the existing preview branches (doc Phase 5):
 * every preview type that worked before this phase must stay wired
 * in Preview.vue. Source-contract style, matching the repo's other
 * no-DOM suites — runtime rendering remains blocked by the missing
 * browser (KI-16).
 */
const preview = readFileSync(resolve(__dirname, "../Preview.vue"), "utf8");

describe("Preview.vue preview branches", () => {
  it("keeps the image branch (ExtendedImage)", () => {
    expect(preview).toContain("<ExtendedImage");
    expect(preview).toContain("fileStore.req?.type == 'image'");
  });

  it("keeps the audio branch", () => {
    expect(preview).toContain("<audio");
    expect(preview).toContain("fileStore.req?.type == 'audio'");
  });

  it("keeps the video branch (VideoPlayer)", () => {
    expect(preview).toContain("<VideoPlayer");
    expect(preview).toContain("fileStore.req?.type == 'video'");
  });

  it("keeps the EPUB branch (VueReader)", () => {
    expect(preview).toContain("<vue-reader");
    expect(preview).toContain("isEpub");
  });

  it("keeps the CSV branch with its 5 MiB guard", () => {
    expect(preview).toContain("<CsvViewer");
    expect(preview).toContain("CSV_MAX_SIZE = 5 * 1024 * 1024");
    expect(preview).toContain("fileStore.req.size <= CSV_MAX_SIZE");
  });

  it("keeps the native PDF branch with a fallback bar", () => {
    expect(preview).toContain('type="application/pdf"');
    expect(preview).toContain("pdf.openInNewTab");
  });

  it("keeps the no-preview fallback for blob types", () => {
    expect(preview).toContain("fileStore.req?.type == 'blob'");
    expect(preview).toContain("files.noPreview");
  });

  it("wires the new ZIP and image-metadata branches", () => {
    expect(preview).toContain("<ArchiveViewer");
    expect(preview).toContain("<ImageMetaBar");
  });
});
