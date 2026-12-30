/**
 * Throw Alice to the computer: the current conversation, Alice's personality and what she knows about you
 * go to Desktop Alice (open at <server>/desktop on the computer), which picks up where the phone left off.
 * The desktop can talk and answer but can't change things on the phone (calendar, reminders, messages).
 */
import { desktopThrow, desktopClaim, desktopOnline, desktopPageUrl, desktopInbox, desktopWhere, desktopClaimPhone, desktopDevices, desktopRevoke, ownerDashboard, type ChatMsg } from './ai';
import { AppState } from 'react-native';
import { getSettings } from './settings';
import { isolated } from './contextScopeCore';
import { memory } from './memory';
import { allModes } from './modeStore';
import { responsePolicy, effectiveStyle } from './responseStyleCore';
import { selfKnowledge } from './whatsNew';
import { pushDesktopContext } from './desktopContext';
import { coalesceHistory } from './reliabilityCore';

const DESKTOP_RULES = [
  'You are Alice, now on the user’s computer screen. The user just moved this conversation here from their iPhone by swiping you up; carry on naturally from the conversation so far.',
  'Reply in plain conversational text, unless the computer asks for a specific reply format (Alice for Windows does, so she can work the PC).',
  'From the computer you can talk, explain, plan, write and research, and (in Alice for Windows) open programs, sites and files and help with what’s on screen. The computer gets a fresh summary of the iPhone’s calendar (today and tomorrow) and who’s working today, so answer those from it. You cannot change the iPhone’s calendar, reminders, contacts, messages, music or settings from here; if asked, say you can do that once they’re back on the phone.',
  'Your replies are also read aloud, so keep spoken answers natural; use short lists only when they help.',
].join('\n');

export function desktopHandoff() {
  const s = getSettings();
  const mode = allModes().find((m) => m.id === 'general') ?? allModes()[0];
  const style = effectiveStyle(s, null);
  const system = [
    mode.prompt, DESKTOP_RULES, responsePolicy(style.style, style.length), selfKnowledge(),
    s.memoryEnabled ? memory.prompt('') : `Current local time: ${new Date().toString()}`,
  ].filter(Boolean).join('\n\n');
  // Only the conversation you're in right now (last 20 minutes), so she doesn't pick up old topics on the computer.
  const since = Date.now() - 20 * 60 * 1000;
  const rawHistory = s.memoryEnabled ? memory.history().filter((h) => (h.t ?? 0) >= since).slice(-16).map((h) => ({ role: h.role, text: h.text })) : [];
  const history = coalesceHistory(rawHistory, 16, 2000);
  return { system, history, voice: s.voice === 'iphone' ? '' : s.voice, mode: 'general' };
}

export type ThrowResult = 'sent' | 'not-open' | 'blocked' | 'error';

export async function throwToDesktop(targetDeviceId?: string): Promise<{ result: ThrowResult; message: string }> {
  schedule();
  const s = getSettings();
  if (s.privacyMode) return { result: 'blocked', message: 'Privacy mode is on, so Alice stays on this iPhone.' };
  if (isolated(s)) return { result: 'blocked', message: 'Isolated conversation is on, so Alice stays on this iPhone.' };
  try {
    void pushDesktopContext(true); // calendar + who's working, for the computer
    const payload = desktopHandoff();
    const r = await desktopThrow(targetDeviceId ? { ...payload, targetDeviceId } : payload);
    if (r.delivered) { lastThrowAt = Date.now(); onComputer = true; void primeInbox(); return { result: 'sent', message: 'Alice is on your computer now.' }; }
    return { result: 'not-open', message: `Desktop Alice isn’t open on your computer. Open ${desktopPageUrl() || 'Desktop Alice'} there, or pair it in Settings → Desktop Alice.` };
  } catch (e) {
    return { result: 'error', message: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

// ---------- coming back from the computer ----------
// While Alice is open on the phone, for a few hours after a throw, check every few seconds whether the
// computer sent her back. Nothing runs in the background and nothing is checked otherwise.
let lastThrowAt = 0, cursor: number | null = null, timer: ReturnType<typeof setTimeout> | null = null;
const WINDOW_MS = 3 * 60 * 60 * 1000;
type Back = { history: ChatMsg[] };
const listeners = new Set<(b: Back) => void>();
async function primeInbox() { try { cursor = (await desktopInbox(null)).cursor; } catch { /* next check retries */ } }
async function check() {
  timer = null;
  if (AppState.currentState !== 'active' || Date.now() - lastThrowAt > WINDOW_MS) return;
  const s = getSettings();
  if (!s.privacyMode && !isolated(s)) {
    try {
      if (cursor === null) await primeInbox();
      else {
        const r = await desktopInbox(cursor);
        cursor = r.cursor;
        for (const e of r.events) if (e.kind === 'back') { onComputer = false; listeners.forEach((l) => l({ history: e.history ?? [] })); }
      }
    } catch { /* offline: try again next time */ }
  }
  schedule();
}
function schedule() { if (!timer && Date.now() - lastThrowAt <= WINDOW_MS) timer = setTimeout(() => { void check(); }, 4000); }
AppState.addEventListener('change', (st) => { if (st === 'active') { schedule(); void pushDesktopContext(); } });
/** Called when the computer sends Alice back; the screen flies her in and picks the conversation up. */
export function onBackFromComputer(fn: (b: Back) => void) { listeners.add(fn); schedule(); return () => { listeners.delete(fn); }; }
/** Keep what was said on the computer in Alice's memory, so she knows what happened there. */
export async function rememberComputerTurns(history: ChatMsg[]) {
  for (const h of history.slice(-16)) if (h.text?.trim()) await memory.turn(h.role, h.text, 'typed');
}

// ---------- which device answers "Hey Alice" ----------
// After a throw Alice lives on the computer: the phone ignores "Hey Alice" until she's sent back, or until you
// talk to her on the phone yourself (that takes her back). Before ignoring a wake word the phone asks the
// server, so a send-back that happened while the phone was in the background still counts.
let onComputer = false;
export const aliceOnComputer = () => onComputer;
/** True when the phone should stay quiet for "Hey Alice". Offline or unsure: the phone answers. */
export async function computerHasAlice(): Promise<boolean> {
  if (!onComputer) return false;
  try { onComputer = (await desktopWhere(1500)) === 'desktop'; } catch { onComputer = false; }
  return onComputer;
}
/** You talked to Alice on the phone: she's here now, and the computer stops answering. */
export async function takeAliceBack() {
  if (!onComputer) return;
  onComputer = false;
  try { await desktopClaimPhone(); } catch { /* the computer finds out on its next check */ }
}

export { desktopClaim, desktopOnline, desktopPageUrl, desktopDevices, desktopRevoke, ownerDashboard };
