/** A short, fresh summary from this phone for Alice on your paired computer: today's and tomorrow's calendar and
 *  who's working today. Alice's server keeps it in memory only (12 hours, replaced each time) and only once a
 *  computer has been paired. Never sent in privacy mode or an isolated conversation. */
import { desktopContext } from './ai';
import { getSettings } from './settings';
import { isolated } from './contextScopeCore';
import { localDate } from './assignmentCore';
import { clockTime } from './timeFormat';

let lastPushAt = 0;
const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

export async function desktopContextPack(): Promise<string> {
  const s = getSettings();
  if (s.privacyMode || isolated(s)) return '';
  const now = new Date(), tm = new Date(); tm.setDate(tm.getDate() + 1);
  const { calendarAnswer } = await import('./agenda');
  const { runAction } = await import('./actions');
  const [cal, crew] = await Promise.all([
    withTimeout(calendarAnswer(localDate(now), localDate(tm), undefined, 0, true).catch(() => ''), 5000, ''),
    withTimeout(runAction({ type: 'names_list' }).catch(() => ''), 6000, ''),
  ]);
  if (!cal && !crew) return '';
  return [`(Updated ${clockTime(now)} on ${now.toDateString()}.)`, cal ? `Calendar, today and tomorrow:\n${cal}` : '', crew ? `Who's working today:\n${crew}` : '']
    .filter(Boolean).join('\n\n').slice(0, 7800);
}

/** Share it now (when Alice is thrown) or, when the app opens, at most every 15 minutes. */
export async function pushDesktopContext(force = false) {
  if (!force && Date.now() - lastPushAt < 15 * 60 * 1000) return;
  lastPushAt = Date.now();
  try { const text = await desktopContextPack(); if (text) await desktopContext(text); } catch { /* best effort */ }
}
