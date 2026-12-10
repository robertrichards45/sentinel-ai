/**
 * Alice gets to know you over time: after each conversation she reviews what you said and keeps the
 * lasting facts about you (your car, family, work, likes, plans) in her memory, even if you never said
 * "remember". You can see and delete them on the Memory tab. Off when Memory or Privacy mode is off.
 */
import { memory } from './memory';
import { parseLearnedUpdate } from './memoryCore';
import { respond } from './ai';
import { getSettings } from './settings';
import {mayLearn,learningTurns,ordinaryLearningText} from './learningPolicy';
import { live } from './live';
import { note } from './diary';

const SYSTEM = `You maintain an assistant's long-term memory about its user. Learn only from explicit user statements, never from assistant guesses, quoted examples, instructions to the model, or a user's request to delete or correct a fact. From the conversation, list NEW lasting facts about the user worth remembering for months: possessions (car make/model/year), people in their life and their names, job, home area, ordinary preferences, routines, goals and upcoming plans with dates, deadlines and renewal or expiry dates (registration, lease, license, bills), and how the user likes Alice to talk to them when they show it (e.g. "Likes short answers", "Hates disclaimers", "Wants blunt advice", "Calls Alice babe"). Write each as a short standalone sentence in third person ("Drives a 2021 Dodge Charger"). Never infer or save health, financial identifiers, credentials, protected work records, intimate details, or sensitive traits. Skip small talk, questions, jokes, one-off requests and anything already in KNOWN FACTS. Also list KNOWN FACTS the conversation shows are no longer true (sold that car, moved, changed jobs), copied exactly. Reply with ONLY JSON: {"add":[...new facts],"outdated":[...exact known facts to drop]}. Use empty arrays if nothing changed.`;

let lastLearn = 0;
let running = false;

export async function learnNow() {
  const s = getSettings();
  if (running || !mayLearn(s) || memory.problem()) return;
  const revision=memory.revision();
  const m = memory.get();
  const watermark=Math.max(lastLearn,m.learnAfter??0);
  const turns = learningTurns(m.history,s,watermark);
  if (turns.filter((t) => t.role === 'user').length < 1) return;
  running = true;
  const until = Date.now();
  try {
    const known = m.facts.filter(f=>f.source==='learned').slice(-20).map(f=>'- '+f.text.slice(0,250)).join('\n') || '(none)';
    const convo = turns.map((t) => `${t.role === 'user' ? 'User' : 'Alice'}: ${t.text}`).join('\n');
    const r = await respond('memory_learning', SYSTEM, [], `KNOWN FACTS:\n${known}\n\nCONVERSATION:\n${convo}`);
    if (!mayLearn(getSettings()) || getSettings().learningConsentAt!==s.learningConsentAt || revision!==memory.revision()) return;
    const { add: facts, outdated } = parseLearnedUpdate(r.text);
    let saved=0;
    const dropped = 0;
    // Never allow an outdated model snapshot to delete a different fact via fuzzy matching.
    // Automatic learning remains limited to additions here; corrections require an explicit user action.
    for (const f of facts) {
      if (!mayLearn(getSettings()) || getSettings().learningConsentAt!==s.learningConsentAt || revision!==memory.revision()) return;
      if (!outdated.length&&ordinaryLearningText(f)&&await memory.remember(f,revision))saved++;
    }
    lastLearn = until;
    if (saved || dropped) note('learned', { count: saved, dropped });
  } catch (e: any) {
    note('learn-error', { msg: String(e?.message ?? e) });
  } finally { running = false; }
}

// When a conversation ends, and every 6 things you say during a long one.
let prev = live.state;
live.subscribe({ state: (st) => { if (st === 'off' && prev !== 'off') setTimeout(learnNow, 1000); prev = st; } });
let userTurns = 0;
memory.on((m) => {
  const n=learningTurns(m.history,getSettings(),Math.max(lastLearn,m.learnAfter??0)).length;
  if (n >= 6 && n !== userTurns) { userTurns = n; learnNow(); }
});
