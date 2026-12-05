/** Pure: which one-tap entry an alice:// link means (unit-tested). */
export type Entry = 'talk' | 'scan' | 'note' | 'meeting' | 'meeting-stop';

export function entryFromUrl(url?: string | null): Entry | null {
  const m = (url ?? '').match(/^alice:\/\/([a-z-]+)(\/stop)?/i);
  if (!m) return null;
  const k = m[1].toLowerCase();
  if (k === 'talk' || k === 'listen') return 'talk';
  if (k === 'scan') return 'scan';
  if (k === 'note') return 'note';
  if (k === 'meeting') return m[2] ? 'meeting-stop' : 'meeting';
  return null;
}
