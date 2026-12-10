import { localDate, validDue } from './assignmentCore';

export const REPWRIGHT_LINK = 'repwright://today';
export const ALICE_TRAINING_LINK = 'alice://repwright';

export const TRAINING_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const invalid = 'Choose a BeyondRep training export or a version 1 legacy RepWright backup.';
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const label = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 160) : '';
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
const timestamp = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(new Date(value).getTime()) && value > 0 ? value : null;

export function parseRepwright(text: string) {
  if(typeof text!=='string'||text.length>20*1024*1024)throw Error(invalid);
  const data = record(JSON.parse(text));
  if ((data.app !== 'Repwright' && data.app !== 'Repwright Training') || data.version !== 1 ||
      typeof data.exported !== 'string' || !Number.isFinite(Date.parse(data.exported)) ||
      !Array.isArray(data.programs) || !Array.isArray(data.sessions)) throw new Error(invalid);

  const state = record(data.state);
  const active = data.programs.map(record).find((p) => p.id && p.id === state.activeProgramId);
  const program = active ? {
    id: 'active-program',
    name: label(active.name) || 'Training program',
    weeksTotal: count(active.weeksTotal),
    blocks: list(active.blocks).slice(0, 60).map((entry) => {
      const block = record(entry);
      return {
        name: label(block.name),
        weeks: list(block.weeks).filter((n): n is number => count(n) !== null).slice(0, 60),
        days: list(block.days).map(record).filter((d) => count(d.dow) !== null && Number(d.dow) < 7 && label(d.name))
          .slice(0, 14).map((d) => ({ dow: Number(d.dow), name: label(d.name) })),
      };
    }),
  } : null;
  const seen = new Set<string>();
  const sessions = data.sessions.map(record).flatMap((s) => {
    const start = timestamp(s.start);
    if (start === null) return [];
    const name = label(s.name) || 'Workout', setCount = count(s.setCount);
    const key = JSON.stringify([start,name.toLowerCase(),setCount]);
    if (seen.has(key)) return [];
    seen.add(key); return [{start,name,setCount}];
  });
  const latest = sessions.reduce<(typeof sessions)[number] | null>(
    (newest, s) => !newest || s.start > newest.start ? s : newest, null,
  );
  const exported = new Date(data.exported).toISOString();
  const startDate = validDue(state.startDate) ? state.startDate : null;
  const training = {
    app: 'Repwright Training', version: 1, exported,
    state: { activeProgramId: program?.id, startDate },
    programs: program ? [program] : [], sessions,
  };
  return { training, summary: { exported, startDate, program, sessionCount: sessions.length, latest } };
}

export type RepwrightSummary = ReturnType<typeof parseRepwright>['summary'];

/** Import freshness compares source export times, not file timestamps or time zones. */
export const isOlderExport = (incoming: RepwrightSummary,current: RepwrightSummary) => Date.parse(incoming.exported)<Date.parse(current.exported);
export function repwrightSchedule(summary:RepwrightSummary,now=new Date()){
  const today=localDate(now),program=summary.program,start=summary.startDate;
  const weeksTotal=program?.weeksTotal;
  if(!program||!start||!weeksTotal)return null;
  const dayNo=(s:string)=>Date.parse(s+'T00:00:00Z')/86400000;
  const index=dayNo(today)-dayNo(start);
  if(index<0)return {today:[],next:null,week:null};
  const week=Math.floor(index/7)+1;
  if(week>weeksTotal)return {today:[],next:null,week:null};
  const daysFor=(offset:number)=>{
    const d=new Date(now);d.setDate(d.getDate()+offset);
    const w=Math.floor((index+offset)/7)+1;
    if(w>weeksTotal)return [];
    return [...new Set(program.blocks.filter(b=>b.weeks.includes(w)).flatMap(b=>b.days.filter(day=>day.dow===d.getDay()).map(day=>day.name)))];
  };
  const names=daysFor(0);
  for(let offset=1;offset<=14;offset++){
    const namesNext=daysFor(offset);
    if(namesNext.length){const d=new Date(now);d.setDate(d.getDate()+offset);return {today:names,next:{date:localDate(d),names:namesNext},week};}
  }
  return {today:names,next:null,week};
}
export function repwrightStatus(summary:RepwrightSummary,now=new Date()){
  const exportDate=new Date(summary.exported),age=Math.max(0,Math.floor((now.getTime()-exportDate.getTime())/86400000));
  const schedule=repwrightSchedule(summary,now);
  const parts=['BeyondRep imported summary from '+exportDate.toLocaleDateString()+'. Not a live connection.'];
  if(age>=2)parts.push('This export is '+age+' days old. Import a fresh export to update it.');
  if(summary.program)parts.push(summary.program.name+'.');
  if(schedule?.today.length)parts.push('Scheduled today: '+schedule.today.join(', ')+'.');
  if(schedule?.next)parts.push('Next scheduled session: '+schedule.next.names.join(', ')+' on '+schedule.next.date+'.');
  if(summary.latest)parts.push('Last imported workout: '+summary.latest.name+' on '+new Date(summary.latest.start).toLocaleDateString()+'.');
  return parts.join(' ');
}
