/** Persistent Private Recall Roster service (Sections 71–80).
 *  Stores ONLY name + phone numbers locally, deletes temporary import copies in try/finally,
 *  and never leaks phone numbers into logs or AI memory. */
import { File } from 'expo-file-system';
import { readJsonStrict, writeJson } from './storage';
import {
  extractRecallRosterLocal,
  reconcileRecallRoster,
  applyRecallReconciliation,
  resolveRecallContact,
  redactContactForLog,
  type RecallContact,
} from './recallRosterCore';
import { note } from './diary';

const FILE = 'recall-contacts-v1.json';
let tail: Promise<unknown> = Promise.resolve();
const queue = <T,>(fn: () => Promise<T>): Promise<T> => {
  const next = tail.then(fn, fn);
  tail = next.catch(() => undefined);
  return next;
};

async function load(): Promise<RecallContact[]> {
  const raw = await readJsonStrict<unknown>(FILE, []);
  return Array.isArray(raw) ? (raw as RecallContact[]) : [];
}

async function save(list: RecallContact[]): Promise<RecallContact[]> {
  // Enforce strict field allowlist on every write
  const minimized = list.map((c) => ({
    id: String(c.id),
    name: String(c.name).trim(),
    phones: Array.isArray(c.phones) ? c.phones.map(String) : [],
    source: 'recall_roster' as const,
    updatedAt: Number(c.updatedAt) || Date.now(),
  }));
  await writeJson(FILE, minimized);
  return minimized;
}

export const recallRoster = {
  list: () => queue(load),
  resolve: async (query: string, aliases: Record<string, string> = {}) => {
    const dir = await queue(load);
    return resolveRecallContact(dir, query, aliases);
  },
  /** Imports from a temporary copy URI, extracts names+phones locally, and ALWAYS deletes Alice's temp copy. */
  importFromTempFile: async (tempCopyUri: string, mode: 'merge' | 'replace' = 'merge') => {
    try {
      const f = new File(tempCopyUri);
      const rawText = await f.text();
      const extracted = extractRecallRosterLocal(rawText);
      const result = await queue(async () => {
        const current = await load();
        const rec = reconcileRecallRoster(current, extracted.preview);
        const next = applyRecallReconciliation(current, rec, mode);
        await save(next);
        return {
          total: next.length,
          added: rec.added.length,
          updated: rec.updated.length,
          removed: rec.removed.length,
          droppedSensitiveFields: extracted.droppedSensitiveFields,
        };
      });
      note('recall-import', redactContactForLog('import', result.total));
      return result;
    } finally {
      // Actual on-disk disposal of Alice's temporary copy (including on failure/cancellation)
      try {
        const f = new File(tempCopyUri);
        if (f.exists) f.delete();
      } catch {}
    }
  },
  removeByName: (name: string) =>
    queue(async () => {
      const current = await load();
      const q = name.trim().toLowerCase();
      const next = current.filter((c) => !c.name.toLowerCase().includes(q));
      await save(next);
      note('recall-remove', redactContactForLog('remove', next.length));
      return current.length - next.length;
    }),
  clearAll: () =>
    queue(async () => {
      await save([]);
      note('recall-clear', redactContactForLog('clear', 0));
    }),
};
