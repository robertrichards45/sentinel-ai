/** Cross-device sync client for Memory, Notes, Assignments, Preferences, and Projects. */
import { syncPull, syncPush } from './ai';
import { getSettings } from './settings';
import { isolated } from './contextScopeCore';
import { memory } from './memory';
import { assignments } from './assignments';

let lastRevision = 0;

export async function syncWithServer(): Promise<{ ok: boolean; revision: number; error?: string }> {
  const s = getSettings();
  if (s.privacyMode || isolated(s)) {
    return { ok: false, revision: lastRevision, error: 'Sync paused while privacy or isolated mode is active.' };
  }
  try {
    const m = memory.get();
    const aList = await assignments.list();
    const pushed = await syncPush({
      memory: m.facts.slice(-500).map((f) => ({ id: f.id, text: f.text, source: f.source ?? 'user', updatedAt: f.updated ?? f.created })),
      notes: m.notes.slice(-300).map((n) => ({ id: n.id, text: n.text, updatedAt: n.created })),
      assignments: aList.slice(-200).map((a) => ({ ...a, updatedAt: a.updated ?? a.created ?? Date.now() })),
      preferences: {
        voice: s.voice,
        responseStyle: s.responseStyle,
        responseLength: s.responseLength,
        clockFormat: s.clockFormat ?? '',
      },
    });
    if (typeof pushed?.revision === 'number') lastRevision = pushed.revision;
    const pulled = await syncPull(lastRevision);
    if (typeof pulled?.revision === 'number') lastRevision = pulled.revision;
    return { ok: true, revision: lastRevision };
  } catch (e) {
    return { ok: false, revision: lastRevision, error: String((e as Error)?.message ?? e).slice(0, 160) };
  }
}
