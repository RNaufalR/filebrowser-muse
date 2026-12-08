import { files as api } from "@/api";

/**
 * Recycle bin (item 44). Deleted items are moved — with the regular
 * move API — into a `cloudvm-trash` folder at the root of the user's
 * scope. The folder is filtered out of the root listing and out of
 * the Copy/Move destination picker, so it behaves like a hidden
 * system folder without relying on dotfile rules (which would also
 * block API operations on its contents).
 *
 * Each trashed item lives in its own entry folder named
 * `<deletedAtMs>__<base64url(originalPath)>`, which carries the
 * metadata needed to restore it without any extra storage.
 */
export const TRASH_DIR_NAME = "cloudvm-trash";
export const TRASH_URL = `/files/${TRASH_DIR_NAME}/`;

function encodePath(path: string): string {
  return btoa(unescape(encodeURIComponent(path)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodePath(encoded: string): string | null {
  try {
    const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    return decodeURIComponent(escape(atob(b64)));
  } catch {
    return null;
  }
}

export interface TrashEntryInfo {
  deletedAt: number;
  originalPath: string;
}

export function parseEntryName(name: string): TrashEntryInfo | null {
  const sep = name.indexOf("__");
  if (sep <= 0) return null;
  const deletedAt = Number(name.slice(0, sep));
  const originalPath = decodePath(name.slice(sep + 2));
  if (!Number.isFinite(deletedAt) || !originalPath) return null;
  return { deletedAt, originalPath };
}

export function isTrashPath(path: string): boolean {
  return (
    path === `/${TRASH_DIR_NAME}` || path.startsWith(`/${TRASH_DIR_NAME}/`)
  );
}

async function createDir(url: string) {
  try {
    await api.post(url);
  } catch {
    // already exists — that is fine
  }
}

export async function ensureTrash() {
  await createDir(TRASH_URL);
}

/** Move one listing item into the recycle bin. */
export async function moveToTrash(item: {
  url: string;
  name: string;
  path: string;
}) {
  await ensureTrash();
  const entry = `${Date.now()}__${encodePath(item.path)}`;
  const entryUrl = `${TRASH_URL}${entry}/`;
  await createDir(entryUrl);
  await api.move([
    { from: item.url, to: `${entryUrl}${encodeURIComponent(item.name)}` },
  ]);
}

/** Create every parent folder of a path (ignoring existing ones). */
export async function ensureParentDirs(path: string) {
  const segments = path.split("/").filter(Boolean);
  segments.pop(); // the item itself
  let current = "/files";
  for (const segment of segments) {
    current += `/${encodeURIComponent(segment)}`;
    await createDir(`${current}/`);
  }
}
