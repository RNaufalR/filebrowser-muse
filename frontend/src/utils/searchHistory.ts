const STORAGE_KEY = "cloudvm.searchHistory.v1";
const MAX_ENTRIES = 8;

/** Recent search queries, newest first (item 26). */
export function loadSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((q) => typeof q === "string").slice(0, MAX_ENTRIES)
      : [];
  } catch {
    return [];
  }
}

export function saveSearchHistory(queries: string[]) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(queries.slice(0, MAX_ENTRIES))
    );
  } catch {
    // storage unavailable; history simply will not persist
  }
}

export function rememberSearch(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return loadSearchHistory();
  const history = [
    trimmed,
    ...loadSearchHistory().filter(
      (q) => q.toLowerCase() !== trimmed.toLowerCase()
    ),
  ].slice(0, MAX_ENTRIES);
  saveSearchHistory(history);
  return history;
}

export function clearSearchHistory() {
  saveSearchHistory([]);
}
