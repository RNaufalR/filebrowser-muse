/**
 * Pure model helpers for the details side panel (doc Phase 3).
 *
 * The panel only presents data the listing API already returned for
 * an item. The listing payload has no server MIME type and no
 * creation time, so those fields are simply absent here — the panel
 * never invents them. Expensive metadata (checksums) stays behind the
 * explicit user action in the Info dialog.
 */

export function itemTypeLabel(item: {
  isDir: boolean;
  name: string;
  type: string;
  extension: string;
}): string {
  if (item.isDir) return "Folder";
  const ext = item.extension || extensionOf(item.name);
  if (ext) return ext.replace(".", "").toUpperCase();
  return item.type;
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot).toLowerCase();
}

/**
 * Parent folder of an item, from its scope-relative path
 * ("/docs/a.txt" -> "/docs", "/a.txt" -> "/").
 */
export function parentPathOf(path: string): string {
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  const slash = trimmed.lastIndexOf("/");
  if (slash <= 0) return "/";
  return trimmed.slice(0, slash);
}
