/** Pure helpers for fetching files from the PC (unit-tested). */
export type Item = { name: string; path: string; isDir?: boolean; size?: number; modifiedAt?: number };
/** Pure: choose the file to send, or null when the user must pick. Exported for tests. */
export function pickFile(items: Item[], query: string): Item | null {
  const files = items.filter((i) => !i.isDir);
  if (files.length === 1) return files[0];
  const q = query.trim().toLowerCase();
  const exact = files.filter((f) => f.name.toLowerCase().replace(/\.[^.]+$/, '') === q || f.name.toLowerCase() === q);
  return exact.length === 1 ? exact[0] : null;
}

