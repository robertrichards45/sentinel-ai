/** Cross-device bidirectional sync client for Memory (with tombstones & preserved IDs), Notes, Assignments,
 *  Preferences, and PC Handoffs. Zero AI credits consumed. */
import { syncPull, syncPush } from './ai';
import { getSettings, updateSettings, contextRevision } from './settings';
import { isolated } from './contextScopeCore';
import { memory } from './memory';
import { assignments } from './assignments';
import { mergeSyncedFacts, type SyncFactRecord } from './syncMergeCore';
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
    const activeLocalFacts: SyncFactRecord[] = m.facts.slice(-500).map((f) => ({
      id: f.id,
      text: f.text,
      source: f.source ?? 'user',
      updatedAt: f.updated ?? f.created,
    }));
    const localTombstones: SyncFactRecord[] = (m.deletedFacts ?? []).slice(-300).map((d) => ({
      id: d.id,
      text: '',
      updatedAt: d.deletedAt,
      deletedAt: d.deletedAt,
    }));
    const localFactsWithTombstones = [...activeLocalFacts, ...localTombstones];

    let pulledFacts = 0;
    const pulled = await syncPull(pendingOfflinePush ? 0 : lastRevision);
    if (typeof pulled?.revision === 'number') lastRevision = pulled.revision;
    if (!pulled?.unchanged && pulled?.buckets) {
      // 1. Bidirectional memory facts with canonical ID preservation & tombstone propagation
      if (Array.isArray(pulled.buckets.memory)) {
        const merged = mergeSyncedFacts(localFactsWithTombstones, pulled.buckets.memory as SyncFactRecord[]);
        for (const rf of merged) {
          if (rf.deletedAt) {
            try { await memory.applyRemoteDeletion(rf.id, rf.deletedAt); } catch {}
          } else if (rf.text) {
            try {
              const added = await memory.upsertSyncedFact(rf.id, rf.text, rf.updatedAt, rf.source === 'learned' ? 'learned' : 'user');
              if (added) pulledFacts++;
            } catch {}
          }
        }
      }

      // 2. Pull remote notes added on desktop
      if (Array.isArray(pulled.buckets.notes)) {
        for (const rn of pulled.buckets.notes as { id?: string; text?: string; updatedAt?: number }[]) {
          if (typeof rn?.id === 'string' && typeof rn?.text === 'string' && rn.text.trim()) {
            try { await memory.upsertSyncedNote(rn.id, rn.text, Number(rn.updatedAt) || Date.now()); } catch {}
          }
        }
      }

      // 3. Pull remote preferences updated on desktop (when desktop touched them more recently)
      const rp = pulled.buckets.preferences as Record<string, unknown> | undefined;
      if (rp && typeof rp === 'object' && rp._lastDevice === 'desktop') {
        const patch: Record<string, unknown> = {};
        if (typeof rp.responseStyle === 'string' && rp.responseStyle !== s.responseStyle) patch.responseStyle = rp.responseStyle;
        if (typeof rp.responseLength === 'string' && rp.responseLength !== s.responseLength) patch.responseLength = rp.responseLength;
        if (Object.keys(patch).length) { try { await updateSettings(patch as any); } catch {} }
      }

      // 4. PC -> Phone handoffs (reminders, notes, events)
      if (Array.isArray(pulled.buckets.phoneInbox)) await applyPcHandoffs(pulled.buckets.phoneInbox);
    }

    const latestMem = memory.get();
    const pushFacts: SyncFactRecord[] = [
      ...latestMem.facts.slice(-500).map((f) => ({ id: f.id, text: f.text, source: f.source ?? 'user', updatedAt: f.updated ?? f.created })),
      ...(latestMem.deletedFacts ?? []).slice(-300).map((d) => ({ id: d.id, text: '', updatedAt: d.deletedAt, deletedAt: d.deletedAt })),
    ];

    const pushed = await syncPush({
      memory: pushFacts,
      notes: latestMem.notes.slice(-300).map((n) => ({ id: n.id, text: n.text, updatedAt: n.created })),
      assignments: aList.slice(-200).map((a) => ({ ...a, updatedAt: a.updated ?? a.created ?? Date.now() })),
      conversations: latestMem.history.slice(-24).map((h, i) => ({ id: `turn-${h.t}-${i}`, role: h.role, text: h.text, updatedAt: h.t })),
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
export function onPcHandoff(fn: (labels: string[]) => void) { handoffListeners.add(fn); return () => { handoffListeners.delete(fn); }; }

async function applyPcHandoffs(items: unknown) {
  const applied = new Set(await readJson<string[]>(APPLIED, []));
  const todo = pcHandoffs(items, applied);
  if (!todo.length) return;
  const { runAction } = await import('./actions');
  const scope = contextRevision();
  const ctx = { isCurrent: () => scope === contextRevision() && !getSettings().privacyMode };
  const done: string[] = [];
  for (const h of todo) {
    applied.add(h.id);
    await writeJson(APPLIED, [...applied].slice(-500));
    try { const r = await runAction(h.action, ctx); if (!/cancel|need|no writable|couldn/i.test(r)) done.push(h.label); } catch { /* skipped */ }
  }
  if (done.length) { try { await memory.note('Added from your PC: ' + done.join(', ')); } catch {} handoffListeners.forEach((l) => l(done)); }
}

let started = false, timer: ReturnType<typeof setInterval> | null = null;
export function startSync() {
  if (started) return; started = true;
  const tick = () => { void syncWithServer(); };
  setTimeout(tick, 4000);
  timer = setInterval(() => { if (AppState.currentState === 'active') tick(); }, 5 * 60 * 1000);
  AppState.addEventListener('change', (st) => { if (st === 'active') tick(); });
}
export const syncNow = () => syncWithServer();
