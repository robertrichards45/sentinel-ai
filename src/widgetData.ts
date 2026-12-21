/** Feeds the "Today's shift" Home/Lock Screen widget through the shared App Group. Updates when the roster changes,
 *  when Alice opens, and every half hour while she runs. Older app builds without the widget simply skip this. */
import { AppState, Platform } from 'react-native';
import * as Calendar from 'expo-calendar';
import { roster } from './roster';
import { localDate } from './assignmentCore';
import { shiftRows } from './shiftViewCore';

const GROUP = 'group.com.robert.sentinelai';
let storage: { set(k: string, v: string): void } | null = null;
let reload: (() => void) | null = null;
function native() {
  if (storage || Platform.OS !== 'ios') return !!storage;
  try { const m = require('@bacons/apple-targets'); storage = new m.ExtensionStorage(GROUP); reload = () => m.ExtensionStorage.reloadWidget('AliceShiftWidget'); } catch { storage = null; }
  return !!storage;
}

export async function updateShiftWidget() {
  if (!native()) return;
  const date = localDate(new Date());
  const [y, m, d] = date.split('-').map(Number), now = new Date(), to = new Date(y, m - 1, d + 1);
  let titles: string[] = [], next = '';
  try {
    const p = await Calendar.getCalendarPermissions();
    if (p.granted) {
      const cals = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
      const evs = await Calendar.listEvents(cals, new Date(y, m - 1, d), to);
      titles = evs.map((e) => e.title ?? '');
      const up = evs.filter((e) => !e.allDay && new Date(e.startDate) >= now).sort((a, b) => +new Date(a.startDate) - +new Date(b.startDate))[0];
      if (up) next = `${new Date(up.startDate).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} ${up.title ?? ''}`.trim();
    }
  } catch {}
  const list = await roster.list({ date, kind: 'work' }, 60);
  const lineup = (await roster.loadNames('My shift', date))?.names ?? null, regular = (await roster.loadNames('My shift'))?.names ?? null;
  const rows = shiftRows(list.rows, lineup, regular, titles);
  const data = { date, dayLabel: new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), onDuty: rows.filter((r) => !r.onLeave).map((r) => r.person + (r.role ? ` · ${r.role}` : '')), onLeave: rows.filter((r) => r.onLeave).map((r) => r.person), nextEvent: next, updated: Date.now() };
  try { storage!.set('shift', JSON.stringify(data)); reload?.(); } catch {}
}
export function startShiftWidget() {
  if (!native()) return;
  void updateShiftWidget().catch(() => {});
  roster.onChange(() => void updateShiftWidget().catch(() => {}));
  AppState.addEventListener('change', (s) => { if (s === 'active' || s === 'background') void updateShiftWidget().catch(() => {}); });
  setInterval(() => void updateShiftWidget().catch(() => {}), 30 * 60_000);
}
