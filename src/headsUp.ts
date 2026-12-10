/**
 * Daily heads-up: the first time each day (after 5 AM) that your glasses connect, or for glasses without a data
 * link the first time you open Alice, she tells you what's on today.
 */
import { glasses } from './ble';
import { agendaItems } from './agenda';
import { getSettings } from './settings';
import { readJson, writeJson } from './storage';
import {automaticSpeechAllowed,announcementRevision,speakAutomatic} from './announcementPolicy';
import { note } from './diary';
import { runForesight } from './foresight';
import { assignments } from './assignments';
import { assignmentSummary } from './assignmentCore';
let checking=false;

const key = () => new Date().toDateString();
export async function maybeHeadsUp(delayMs = 6000) {
  if (checking || !getSettings().dailyHeadsUp || !automaticSpeechAllowed() || new Date().getHours() < 5) return;
  checking=true;
  try {
  const dayAtStart=key(),revision=announcementRevision();
  const current=()=>revision===announcementRevision()&&automaticSpeechAllowed()&&getSettings().dailyHeadsUp&&dayAtStart===key();
  const last = await readJson<{ day: string }>('headsup.json', { day: '' });
  if (last.day === key()||!current()) return;

  const end = new Date(); end.setHours(23, 59, 59, 999);
  const today = (await agendaItems(1,undefined,false)).filter((i) => i.when <= end && i.when >= new Date());
  // Things coming up within 10 days that aren't on the calendar (found in notes and conversations).
  if(!current())return;
  const soon = (await runForesight().catch(() => [])).filter((i) => new Date(i.date + 'T12:00:00').getTime() - Date.now() < 10 * 86400000);
  const tracked=await assignments.list().then(v=>assignmentSummary(v)).catch(()=>null);
  const overdue=tracked?.overdue??0,followUps=tracked?.followUps??0;
  if (!today.length && !soon.length && !overdue && !followUps) return;
  note('heads-up', { count: today.length, foresight: soon.length });
  const a = today.length ? `Heads up, today you have ${today.slice(0, 4).map((i) => i.text.replace(/ today/, '')).join(', and ')}.` : 'Morning.';
  const b = soon.length ? ` Also coming up: ${soon.slice(0, 2).map((i) => `${i.title} on ${new Date(i.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}`).join(', and ')}. Want a reminder?` : '';
  const c=(overdue?' You also have '+overdue+' overdue tracked assignment'+(overdue===1?'':'s')+'.':'')+(followUps?' You have '+followUps+' assignment follow-ups due.':'');
  await new Promise<void>(resolve=>setTimeout(resolve,delayMs));
  if(!current())return;
  if(await speakAutomatic(a+(getSettings().memoryEnabled?b:'')+c,revision))await writeJson('headsup.json',{day:dayAtStart});
  } catch {} finally { checking=false; }
}
glasses.on((e: any) => { if (e.kind === 'link' && e.state === 'connected') maybeHeadsUp(); });
