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


/** Pure: where on the PC a file from the phone goes. A root name ("Desktop", "Documents", "Downloads"…),
 *  a subfolder under one ("Documents/Range"), or an absolute Windows path. Desktop by default. */
export function resolvePcFolder(roots: { name: string; path: string }[], folder?: string): string | null {
  const f = (folder ?? '').trim().replace(/^my\s+/i, '');
  if (/^[a-z]:[\\/]/i.test(f)) return f.replace(/[\\/]+$/, '');
  const [head, ...rest] = (f || 'Desktop').split(/[\\/]/).filter(Boolean);
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const root = roots.find((r) => norm(r.name) === norm(head)) ?? roots.find((r) => norm(r.name).startsWith(norm(head))) ?? roots.find((r) => norm(r.name).endsWith(norm(head)));
  if (!root) return null;
  return [root.path.replace(/[\\/]+$/, ''), ...rest].join('\\');
}
