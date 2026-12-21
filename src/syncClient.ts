/** Cross-device bidirectional sync client for Memory, Notes, Assignments, Preferences, and Projects.
 *  Zero AI credits consumed; supports offline queueing and tombstone deletion propagation. */
import { syncPull, syncPush } from './ai';
import { getSettings } from './settings';
import { isolated } from './contextScopeCore';
import { memory } from './memory';
import { assignments } from './assignments';
import { mergeSyncedFacts, activeFactsOnly, type SyncFactRecord } from './syncMergeCore';
import { pcHandoffs } from './pcHandoffCore';
import { readJson, writeJson } from './storage';
import { AppState } from 'react-native';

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
          try { await memory.remember(rf.text); pulledFacts++; } catch {}
        }
      }
    }

    // Reminders, notes and events that Alice on the PC handed to the phone: do each one once.
    if (!pulled?.unchanged && Array.isArray(pulled?.buckets?.phoneInbox)) await applyPcHandoffs(pulled.buckets.phoneInbox);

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


const APPLIED = 'pc-handoffs-applied.json';
const handoffListeners = new Set<(labels: string[]) => void>();
/** Hear about things the PC added (e.g. to mention "Added from your PC: …"). */
export function onPcHandoff(fn: (labels: string[]) => void) { handoffListeners.add(fn); return () => { handoffListeners.delete(fn); }; }
async function applyPcHandoffs(items: unknown) {
  const applied = new Set(await readJson<string[]>(APPLIED, []));
  const todo = pcHandoffs(items, applied);
  if (!todo.length) return;
  const { runAction } = await import('./actions');
  const done: string[] = [];
  for (const h of todo) {
    applied.add(h.id); // mark first: never add the same thing twice, even if the write below fails
    await writeJson(APPLIED, [...applied].slice(-500));
    try { const r = await runAction(h.action); if (!/cancel|need|no writable|couldn/i.test(r)) done.push(h.label); } catch { /* skipped */ }
  }
  if (done.length) { try { await memory.note('Added from your PC: ' + done.join(', ')); } catch {} handoffListeners.forEach((l) => l(done)); }
}

let started = false, timer: ReturnType<typeof setInterval> | null = null;
/** Keep the phone and the PC in step: at start, whenever Alice comes to the front, and every 5 minutes while open. */
export function startSync() {
  if (started) return; started = true;
  const tick = () => { void syncWithServer(); };
  setTimeout(tick, 4000);
  timer = setInterval(() => { if (AppState.currentState === 'active') tick(); }, 5 * 60 * 1000);
  AppState.addEventListener('change', (st) => { if (st === 'active') tick(); });
}
/** Right away, e.g. after Alice is thrown to the PC so it knows the latest. */
export const syncNow = () => syncWithServer();
