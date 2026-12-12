/** Pure rules for recovering a stored JSON object without losing the user's data. */
export type StoredRead<T> = { value: T; source: 'primary' | 'backup' | 'default'; quarantined: boolean };

export function parseObject(text: string | null): Record<string, unknown> | null {
  if (text == null) return null;
  try { const v = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
}

/**
 * primary: the file's text, or null when the file is missing.
 * backup: the last copy that read cleanly, or null.
 * A missing primary is a fresh start or a deliberate reset, so the backup is not restored.
 * An unreadable primary is quarantined (kept aside, never deleted) and the backup is used if it reads.
 */
export function recoverStored<T extends object>(primary: string | null, backup: string | null, fallback: T): StoredRead<T> {
  if (primary == null) return { value: fallback, source: 'default', quarantined: false };
  const p = parseObject(primary);
  if (p) return { value: { ...fallback, ...p } as T, source: 'primary', quarantined: false };
  const b = parseObject(backup);
  if (b) return { value: { ...fallback, ...b } as T, source: 'backup', quarantined: true };
  return { value: fallback, source: 'default', quarantined: true };
}

const stem = (name: string) => name.replace(/\.json$/, '');
export const backupName = (name: string) => stem(name) + '.lastgood.json';
/** One quarantine slot per file keeps storage bounded; the newest bad copy wins. */
export const quarantineName = (name: string) => stem(name) + '.corrupt.json';
