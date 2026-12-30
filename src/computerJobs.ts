/** Jobs the phone hands to Alice on your computer. They run in the computer's background browser (never on its
 *  screen), and the phone tells you when each one finishes. iOS can't keep the app running, so results arrive while
 *  Alice is open (checked every 30 s) or the next time you open her. */
import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import { desktopTask, desktopTaskList } from './ai';
import { getSettings } from './settings';
import { isolated } from './contextScopeCore';
import { memory } from './memory';
import { startLiveActivity, updateLiveActivity, endLiveActivity, pcTaskLiveActivity } from './liveActivity';

type Sent = { goal: string; at: number };
let sent: Sent[] = [];                 // jobs this phone sent in the last 6 hours
const announced = new Set<string>();   // "goal|ended" already told to the user
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<(text: string) => void>();

/** Screens can show "your computer finished…" messages as they arrive. */
export function onComputerJobDone(fn: (text: string) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

export async function sendJobToComputer(goal: string): Promise<string> {
  const s = getSettings();
  if (s.privacyMode || isolated(s)) return 'Privacy mode is on, so I won’t send jobs to your computer.';
  const g = String(goal || '').trim().slice(0, 500);
  if (!g) return 'What should your computer do?';
  try {
    const r = await desktopTask(g);
    sent = [...sent.filter((x) => Date.now() - x.at < 6 * 3600e3), { goal: g, at: Date.now() }].slice(-10);
    void startLiveActivity(pcTaskLiveActivity(g, 'running', r.online ? 'Running on your paired PC…' : 'Waiting for your PC to come online…', 0.2));
    watch();
    return r.online ? `Sent to your computer. It’s working on it in the background, and I’ll tell you when it’s done.`
      : `Your computer isn’t online right now. The job is waiting and starts when Alice is running on it again (for up to a few hours).`;
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    return /paired/i.test(m) ? 'No computer is paired yet. Set one up in Settings → Desktop Alice.' : 'I couldn’t reach your computer: ' + m.slice(0, 120);
  }
}

export async function computerStatus(): Promise<string> {
  try {
    const { tasks, at } = await desktopTaskList();
    if (!at) return 'I haven’t heard from your computer recently, so I don’t know what it’s doing.';
    const age = Math.round((Date.now() - at) / 60000);
    const act = tasks.filter((t) => ['running', 'queued', 'paused', 'waiting', 'interrupted'].includes(t.status));
    const done = tasks.filter((t) => ['done', 'failed', 'stopped'].includes(t.status)).slice(-3);
    const line = (t: { goal: string; status: string; summary?: string }) => `${t.goal} (${t.status})${t.summary && t.status !== 'running' ? ': ' + t.summary : ''}`;
    return [act.length ? 'Your computer is working on: ' + act.map(line).join('; ') + '.' : 'Your computer has nothing running right now.',
      done.length ? 'Recently finished: ' + done.map(line).join('; ') + '.' : '', age > 10 ? `(Last update ${age} minutes ago.)` : ''].filter(Boolean).join(' ');
  } catch { return 'I couldn’t reach your computer just now.'; }
}

async function check() {
  if (!sent.length) return;
  sent = sent.filter((x) => Date.now() - x.at < 6 * 3600e3);
  if (!sent.length) { stop(); return; }
  let list; try { list = await desktopTaskList(); } catch { return; }
  for (const t of list.tasks) {
    if (!t.fromPhone) continue;
    const mine = sent.find((x) => x.goal === t.goal);
    if (!mine) continue;
    if (['running', 'queued', 'paused', 'waiting'].includes(t.status)) {
      const st = t.status === 'paused' ? 'paused' : 'running';
      void updateLiveActivity(pcTaskLiveActivity(t.goal, st, t.summary || 'Working on your paired PC…', st === 'running' ? 0.6 : 0.4));
      continue;
    }
    if (!['done', 'failed', 'stopped'].includes(t.status)) continue;
    const key = t.goal + '|' + (t.ended ?? '');
    if (announced.has(key)) continue;
    announced.add(key);
    sent = sent.filter((x) => x !== mine);
    const livePayload = pcTaskLiveActivity(t.goal, t.status as 'done' | 'failed' | 'stopped', t.summary || '');
    void endLiveActivity(livePayload.id, livePayload.detail, livePayload.status);
    const text = t.status === 'done' ? `Your computer finished “${t.goal.slice(0, 80)}”: ${t.summary || 'done.'}` : `Your computer couldn’t finish “${t.goal.slice(0, 80)}”. ${t.summary || ''}`.trim();
    for (const fn of listeners) fn(text);
    try { await memory.turn('assistant', text); } catch {}
    try { await Notifications.scheduleNotificationAsync({ content: { title: 'From your computer', body: text.slice(0, 220), data: { computerJob: true } }, trigger: null }); } catch {}
  }
}
function watch() { if (timer) return; void check(); timer = setInterval(() => { if (AppState.currentState === 'active') void check(); }, 30000); }
function stop() { if (timer) clearInterval(timer); timer = null; }
AppState.addEventListener('change', (st) => { if (st === 'active' && sent.length) watch(); });
