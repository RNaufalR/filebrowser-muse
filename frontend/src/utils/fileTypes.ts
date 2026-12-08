import type { TypeFilter } from "@/stores/preferences";

const ARCHIVE_EXTS = new Set([
  ".zip",
  ".tar",
  ".gz",
  ".tgz",
  ".bz2",
  ".xz",
  ".7z",
  ".rar",
  ".lz4",
  ".sz",
]);

const DOCUMENT_EXTS = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".odt",
  ".ods",
  ".odp",
  ".rtf",
  ".csv",
  ".txt",
  ".md",
]);

const CODE_EXTS = new Set([
  ".js",
  ".ts",
  ".vue",
  ".go",
  ".py",
  ".java",
  ".c",
  ".cpp",
  ".h",
  ".css",
  ".html",
  ".json",
  ".yml",
  ".yaml",
  ".toml",
  ".sh",
  ".rs",
  ".php",
  ".rb",
]);

const IMAGE_EXTS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".bmp",
  ".svg",
  ".avif",
  ".ico",
  ".tif",
  ".tiff",
]);

const VIDEO_EXTS = new Set([
  ".mp4",
  ".mkv",
  ".webm",
  ".avi",
  ".mov",
  ".m4v",
  ".mpg",
  ".mpeg",
  ".ogv",
]);

const AUDIO_EXTS = new Set([
  ".mp3",
  ".ogg",
  ".oga",
  ".wav",
  ".flac",
  ".m4a",
  ".aac",
  ".opus",
]);

function extensionOf(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx === -1 ? "" : name.slice(idx).toLowerCase();
}

/** Classify a listing item into one of the quick-filter categories (item 13). */
export function categoryOf(item: {
  isDir: boolean;
  type?: string;
  name: string;
}): TypeFilter {
  if (item.isDir) return "folder";
  switch (item.type) {
    case "image":
      return "image";
    case "video":
      return "video";
    case "audio":
      return "audio";
    case "pdf":
      return "document";
  }
  const ext = extensionOf(item.name);
  // Extension based media detection also covers items without a
  // backend-provided type (e.g. recursive search entries, item 22).
  if (IMAGE_EXTS.has(ext)) return "image";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  if (ARCHIVE_EXTS.has(ext)) return "archive";
  if (CODE_EXTS.has(ext)) return "code";
  if (DOCUMENT_EXTS.has(ext)) return "document";
  if (item.type === "text" || item.type === "textImmutable") return "document";
  return "all";
}

export function matchesTypeFilter(
  item: { isDir: boolean; type?: string; name: string },
  filter: TypeFilter
): boolean {
  if (filter === "all") return true;
  return categoryOf(item) === filter;
}
