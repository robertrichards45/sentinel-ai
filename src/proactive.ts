/** Keeps a small list of things Alice could mention (see proactiveCore). Refreshed on start and foreground. */
import { AppState } from 'react-native';
import { readJson } from './storage';
import { agendaItems } from './agenda';
import { getSettings } from './settings';
import { pickHints, hintsPrompt, Hint } from './proactiveCore';

let hints: Hint[] = [];
let last = 0;
export async function refreshHints() {
  last = Date.now();
  const level = getSettings().proactive ?? 'light';
  if (level === 'off') { hints = []; return; }
  const [agenda, fs] = await Promise.all([agendaItems(1).catch(() => []), readJson<{ items: any[] }>('foresight.json', { items: [] }).catch(() => ({ items: [] }))]);
  hints = pickHints({ now: new Date(), agenda, foresee: fs.items ?? [] }, level);
}
export const proactiveLine = () => hintsPrompt(hints);
export function startProactive() {
  refreshHints();
  AppState.addEventListener('change', (s) => { if (s === 'active' && Date.now() - last > 10 * 60000) refreshHints(); });
}
