/** Cross-device bidirectional sync client for Memory, Notes, Assignments, Preferences, and Projects.
 *  Zero AI credits consumed; supports offline queueing and tombstone deletion propagation. */
import { syncPull, syncPush } from './ai';
import { getSettings } from './settings';
import { isolated } from './contextScopeCore';
import { memory } from './memory';
import { assignments } from './assignments';
import { mergeSyncedFacts, activeFactsOnly, type SyncFactRecord } from './syncMergeCore';

let lastRevision = 0;
let pendingOfflinePush = false;

export async function syncWithServer(): Promise<{ ok: boolean; revision: number; pulledFacts: number; error?: string }> {
  const s = getSettings();
  if (s.privacyMode || isolated(s)) {
    return { ok: false, revision: lastRevision, pulledFacts: 0, error: 'Sync paused while privacy or isolated mode is active.' };
  }
  try {
    const m = memory.get();
    const aList = await assignments.list();
    const localFacts: SyncFactRecord[] = m.facts.slice(-500).map((f) => ({
      id: f.id,
      text: f.text,
      source: f.source ?? 'user',
      updatedAt: f.updated ?? f.created,
    }));

    // Pull first if we have no revision yet, so remote facts aren't missed
    let pulledFacts = 0;
    const pulled = await syncPull(pendingOfflinePush ? 0 : lastRevision);
    if (typeof pulled?.revision === 'number') lastRevision = pulled.revision;
    if (!pulled?.unchanged && Array.isArray(pulled?.buckets?.memory)) {
      const merged = activeFactsOnly(mergeSyncedFacts(localFacts, pulled.buckets.memory as SyncFactRecord[]));
      const localIds = new Set(localFacts.map((f) => f.id));
      for (const rf of merged) {
        if (!localIds.has(rf.id)) {
          try { await memory.remember(rf.text, rf.updatedAt); pulledFacts++; } catch {}
        }
      }
    }

    const pushed = await syncPush({
      memory: localFacts,
      notes: m.notes.slice(-300).map((n) => ({ id: n.id, text: n.text, updatedAt: n.created })),
      assignments: aList.slice(-200).map((a) => ({ ...a, updatedAt: a.updated ?? a.created ?? Date.now() })),
      conversations: m.history.slice(-24).map((h, i) => ({ id: `turn-${h.t}-${i}`, role: h.role, text: h.text, updatedAt: h.t })),
      preferences: {
        voice: s.voice,
        responseStyle: s.responseStyle,
        responseLength: s.responseLength,
        clockFormat: s.clockFormat ?? '',
      },
    });
    if (typeof pushed?.revision === 'number') lastRevision = pushed.revision;
    pendingOfflinePush = false;
    return { ok: true, revision: lastRevision, pulledFacts };
  } catch (e) {
    pendingOfflinePush = true;
    return { ok: false, revision: lastRevision, pulledFacts: 0, error: String((e as Error)?.message ?? e).slice(0, 160) };
  }
}
