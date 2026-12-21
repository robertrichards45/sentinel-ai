/** Alice's activity log: every action she takes (she no longer asks first), on this phone only. */
import { readJson, writeJson } from './storage';
import { getSettings } from './settings';
import { isolated } from './contextScopeCore';
import { activityEntry, addEntry, type ActivityEntry } from './activityCore';

let list: ActivityEntry[] | null = null;
let tail: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();
export const onActivity = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export async function activityList() { list ??= await readJson<ActivityEntry[]>('activity.json', []); return list; }
export function recordActivity(type: string, result: string) {
  if (getSettings().privacyMode || isolated(getSettings())) return;
  tail = tail.then(async () => { const l = await activityList(); list = addEntry(l, activityEntry(type, result)); await writeJson('activity.json', list); listeners.forEach((f) => { try { f(); } catch {} }); }).catch(() => {});
}
export async function activityText(days = 1) {
  const since = Date.now() - days * 86400000, items = (await activityList()).filter((e) => e.at >= since && e.outcome !== 'info');
  if (!items.length) return days === 1 ? "I haven't done anything on my own today." : `Nothing in the last ${days} days.`;
  const failed = items.filter((e) => e.outcome === 'failed').length;
  return `${items.length} action${items.length > 1 ? 's' : ''}${days === 1 ? ' today' : ` in ${days} days`}${failed ? `, ${failed} didn't work` : ''}: ` + items.slice(0, 8).map((e) => e.summary.split(':')[0] + (e.outcome === 'failed' ? ' (failed)' : '')).join('; ') + (items.length > 8 ? '…' : '') + '. The full list is on screen.';
}
