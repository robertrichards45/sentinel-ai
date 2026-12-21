/**
 * Proactive suggestions (request 2026-12-05: "suggest helpful actions without being intrusive or overly
 * chatty"). Pure: picks at most two things worth a mention from what's coming up. Alice may bring up ONE of
 * them in a conversation, in one sentence, only when it fits. She never acts on them by herself.
 */
export type Hint = { text: string; score: number };
export type ProactiveLevel = 'off' | 'light' | 'normal';

export function pickHints(input: { now: Date; agenda: { when: Date; text: string }[]; foresee: { title: string; date: string; why: string }[] }, level: ProactiveLevel): Hint[] {
  if (level === 'off') return [];
  const now = input.now.getTime();
  const out: Hint[] = [];
  for (const a of input.agenda) {
    const mins = (a.when.getTime() - now) / 60000;
    if (mins > 0 && mins <= 120) out.push({ text: `${a.text} starts in ${mins < 60 ? `${Math.round(mins)} minutes` : 'about ' + Math.round(mins / 60) + ' hour' + (Math.round(mins / 60) > 1 ? 's' : '')}`, score: 10 - mins / 20 });
  }
  for (const f of input.foresee) {
    const d = Date.parse(f.date);
    if (!Number.isFinite(d)) continue;
    const days = (d - now) / 86400000;
    if (days >= 0 && days <= (level === 'light' ? 3 : 14)) out.push({ text: `${f.title} on ${new Date(d).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })} (${f.why}); not on the calendar yet`, score: 6 - days / 3 });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, level === 'light' ? 1 : 2);
}

export function hintsPrompt(h: Hint[]): string {
  if (!h.length) return '';
  return `Worth a mention if it fits naturally (at most ONE, once, in a single short sentence, after you have handled what the user asked; skip it entirely if they are busy, in a workout, or the moment is wrong; never act on it without asking): ${h.map((x) => x.text).join(' | ')}.`;
}
