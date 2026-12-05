/**
 * One-tap entry points: the Action button / Siri / Spotlight App Shortcuts (via AliceNative's hand-off),
 * Home and Lock Screen widgets and Control Center (via alice:// links).
 *   talk     open Alice listening          scan     Scan to Calendar
 *   note     Quick Note                     meeting  start (or stop) recording a meeting
 *   meeting/stop  stop the recording (Lock Screen "Stop")
 */
import { AppState } from 'react-native';
import { AliceNative } from '../modules/alice-native';
import { note } from './diary';

import { Entry } from './entryCore';
export { entryFromUrl } from './entryCore';
export type { Entry } from './entryCore';

let handler: ((e: Entry) => void) | null = null;
/** App.tsx registers what each entry does; a shortcut that launched the app is picked up right away. */
export function onEntry(fn: (e: Entry) => void) {
  handler = fn;
  const check = () => {
    const v = AliceNative?.consumePendingIntent() as Entry | null | undefined;
    if (v && handler) { note('entry', { from: 'shortcut', v }); handler(v); }
  };
  check();
  const sub = AppState.addEventListener('change', (st) => { if (st === 'active') check(); });
  return () => { sub.remove(); if (handler === fn) handler = null; };
}
