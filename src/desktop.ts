/**
 * Throw Alice to the computer: the current conversation, Alice's personality and what she knows about you
 * go to Desktop Alice (open at <server>/desktop on the computer), which picks up where the phone left off.
 * The desktop can talk and answer but can't change things on the phone (calendar, reminders, messages).
 */
import { desktopThrow, desktopClaim, desktopOnline, desktopPageUrl } from './ai';
import { getSettings } from './settings';
import { isolated } from './contextScopeCore';
import { memory } from './memory';
import { allModes } from './modeStore';
import { responsePolicy, effectiveStyle } from './responseStyleCore';
import { selfKnowledge } from './whatsNew';

const DESKTOP_RULES = [
  'You are Alice, now on the user’s computer screen. The user just moved this conversation here from their iPhone by swiping you up; carry on naturally from the conversation so far.',
  'Reply in plain conversational text, unless the computer asks for a specific reply format (Alice for Windows does, so she can work the PC).',
  'From the computer you can talk, explain, plan, write and research, and (in Alice for Windows) open programs, sites and files and help with what’s on screen. You cannot change the iPhone’s calendar, reminders, contacts, messages, music or settings from here; if asked, say you can do that once they’re back on the phone.',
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
  const history = s.memoryEnabled ? memory.history().slice(-16).map((h) => ({ role: h.role, text: h.text })) : [];
  return { system, history, voice: s.voice === 'iphone' ? '' : s.voice, mode: 'general' };
}

export type ThrowResult = 'sent' | 'not-open' | 'blocked' | 'error';

export async function throwToDesktop(): Promise<{ result: ThrowResult; message: string }> {
  const s = getSettings();
  if (s.privacyMode) return { result: 'blocked', message: 'Privacy mode is on, so Alice stays on this iPhone.' };
  if (isolated(s)) return { result: 'blocked', message: 'Isolated conversation is on, so Alice stays on this iPhone.' };
  try {
    const r = await desktopThrow(desktopHandoff());
    if (r.delivered) return { result: 'sent', message: 'Alice is on your computer now.' };
    return { result: 'not-open', message: `Desktop Alice isn’t open on your computer. Open ${desktopPageUrl() || 'Desktop Alice'} there, or pair it in Settings → Desktop Alice.` };
  } catch (e) {
    return { result: 'error', message: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

export { desktopClaim, desktopOnline, desktopPageUrl };
