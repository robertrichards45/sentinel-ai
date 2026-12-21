/** Pure bidirectional sync merge, duplicate prevention, tombstone deletion, and offline queue core. */

export type SyncFactRecord = {
  id: string;
  text: string;
  source?: 'user' | 'learned';
  updatedAt: number;
  deletedAt?: number | null;
};

export function mergeSyncedFacts(local: SyncFactRecord[], remote: SyncFactRecord[]): SyncFactRecord[] {
  const byId = new Map<string, SyncFactRecord>();
  for (const f of [...local, ...remote]) {
    if (!f || typeof f.id !== 'string') continue;
    const prev = byId.get(f.id);
    const prevTs = Number(prev?.deletedAt ?? prev?.updatedAt ?? 0);
    const nextTs = Number(f.deletedAt ?? f.updatedAt ?? 0);
    if (!prev || nextTs >= prevTs) byId.set(f.id, f);
  }
  // Deduplicate active facts with identical normalized text (keep newest)
  const seenText = new Map<string, SyncFactRecord>();
  const tombstones: SyncFactRecord[] = [];
  for (const f of byId.values()) {
    if (f.deletedAt) { tombstones.push(f); continue; }
    const norm = f.text.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!norm) continue;
    const prev = seenText.get(norm);
    if (!prev || f.updatedAt > prev.updatedAt) seenText.set(norm, f);
  }
  return [...seenText.values(), ...tombstones].sort((a, b) => a.updatedAt - b.updatedAt);
}

export function activeFactsOnly(merged: SyncFactRecord[]): SyncFactRecord[] {
  return merged.filter((f) => !f.deletedAt);
}
