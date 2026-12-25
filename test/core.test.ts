import {parseStyleChange,responsePolicy,splitStyleRequest,personalityDelivery,temporaryStyle,effectiveStyle} from '../src/responseStyleCore';
import { Buffer } from 'buffer';
import { GLASSES, glassesInfo } from '../src/glasses/catalog';
import { markdownToDocx, sheetsToXlsx, slidesToPptx } from '../src/officeCore';
import { parseDocReply, parseSheetsReply, parseSlidesReply } from '../src/makeFileCore';
import { recall, dateRange } from '../src/recallCore';
import { appUrl, androidPackage } from '../src/appsCore';
import {portalId,safePortalUrl} from '../src/portalCore';
import {exactHook,secureConnectionUrl,validEvent,connectionApprovalCurrent} from '../src/connectionCore';
import { parseRepwright, repwrightSchedule, isOlderExport, repwrightStatus,trainingDay,importDecision,trainingActivity } from '../src/repwrightCore';
import { coverLayout, innerLayout, isWide, splitWidths, isCoverShape, isFoldModel } from '../src/layoutCore';
import { openaiTools, openaiVoice } from '../src/liveCore';
import { planOrder, storeLink } from '../src/shopCore';
import { parseForesight } from '../src/foresightCore';
import { calendarConflicts } from '../src/calendarConflictCore';
import { newAssignment, changeAssignment, assignmentSummary, validDue,dependencyProblems,sortAssignments } from '../src/assignmentCore';
import { addRule, emptyWatch, evaluateWatch, setRuleState, markReviewed, removeRule, validateWatchStore,editRule,previewRule,ruleFingerprint } from '../src/watchCore';
import { ToolCallLedger,currentLiveWork } from '../src/liveCore';
import { parseMusicRequest } from '../src/musicCore';
import { gmailText, buildRaw, mailboxAddress, describeList } from '../src/gmailCore';
import { NoiseGate, saysNoMemory, looksSpanish } from '../src/liveCore';
import { writeFileSync, mkdirSync } from 'fs';
import { parsePhotoFiling } from '../src/photoCore';
import { addPersonNote, findPerson, describePerson,validatePeople,createPerson,editPerson,setRelationship,removePerson,personConnections } from '../src/peopleCore';
import { localCommand } from '../src/localCommandCore';
import { chunksForReading } from '../src/speechCore';
import { parseAliceLink } from '../src/triggers';
import { parseOffline, parseDuration, parseClock } from '../src/offlineCore';
import { pickShortcut, listMatches } from '../src/matchCore';
import { stepsFromOsrm, newNav, navUpdate, sayDistance, stepText, overview, metersBetween } from '../src/navCore';
import { parseLearned, parseLearnedUpdate, overlap } from '../src/memoryCore';
// Unit tests for the pure modules, using the REAL files backed up from the glasses.
// Run: npx tsx test/core.test.ts
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { checkMedia, fixedExifDate, repairJpegDate, readExifDate, findExifSegment } from '../src/mediaCore';
import { parseAssistantTurn, validateAction } from '../src/intents';
import { addNote, addFact, forget, addTurn, memoryPrompt, EMPTY, MAX_HISTORY,MAX_FACTS,MAX_NOTES,editFact,removeFact,validateMemory,memoryContext,boundedHistory,searchSavedMemory } from '../src/memoryCore';
import { BUILT_IN_MODES, importModes } from '../src/modes';
import {advisoryRequest,isAdvisoryMode,advisoryLabel} from '../src/agentCore';
import {watchUrl,addPageWatch,readableSnapshot,observePage,validatePageWatches} from '../src/pageWatchCore';
import {parseInstallUsage} from '../src/usageCore';
import { markdownToHtmlBody, documentHtml, fileNameFor } from '../src/docCore';
import { splitForSpeech } from '../src/speechCore';
import { floatToPcm16, resampleLinear, frameText } from '../src/liveCore';
import { describeWeather } from '../src/weatherCore';
import { parseChannelA, parseChannelB } from '../src/protocol';
import { opusToOgg } from '../src/oggOpus';
import { createHash } from 'node:crypto';

const BK = (process.env.USERPROFILE ?? '/nonexistent') + '/Documents/G2-Glasses-Diagnostics/media-backup/';
let fails = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  got: ' + JSON.stringify(got)}`);
  if (!ok) fails++;
};

// ---- RepWright backup and training export ----
const repwrightBackup = {
  app: 'Repwright', version: 1, exported: '2026-12-05T17:00:00Z',
  state: { activeProgramId: 'lifting', startDate: '2026-11-30', profile: { name: 'Private' } },
  programs: [{ id: 'lifting', name: 'Strength', weeksTotal: 12, blocks: [
    { name: 'Base', weeks: [1, 2], days: [{ dow: 1, name: 'Legs', items: [] }] },
  ] }],
  sessions: [{ start: 10_000, name: 'Legs', setCount: 8 }, { start: 5_000, name: 'Chest', setCount: 4 }],
  meals: { '2026-12-05': [] },
};
const { training, summary } = parseRepwright(JSON.stringify(repwrightBackup));
check('RepWright link opens today', appUrl('the Rep Wright app')?.url === 'repwright://today');
check('RepWright import picks active program and newest session', summary.program?.weeksTotal === 12 &&
  summary.program.blocks[0].days[0].dow === 1 && summary.sessionCount === 2 && summary.latest?.name === 'Legs');
check('RepWright stored export preserves summary and drops private fields', !JSON.stringify(training).includes('Private') &&
  !('meals' in training) && JSON.stringify(parseRepwright(JSON.stringify(training)).summary) === JSON.stringify(summary));
let unrelatedRejected = false;
try { parseRepwright(JSON.stringify({ ...repwrightBackup, app: 'Other' })); } catch { unrelatedRejected = true; }
check('RepWright rejects unrelated exports', unrelatedRejected);
const repeated=parseRepwright(JSON.stringify({...repwrightBackup,sessions:[...repwrightBackup.sessions,...repwrightBackup.sessions]})).summary;
check('RepWright repeated session rows deduplicated',repeated.sessionCount===2);
check('RepWright invalid program date not invented',parseRepwright(JSON.stringify({...repwrightBackup,state:{...repwrightBackup.state,startDate:'2026-11-31'}})).summary.startDate===null);
const workoutDay=repwrightSchedule(summary,new Date(2026,10,30,12));
check('RepWright scheduled workout uses local civil date',workoutDay?.today[0]==='Legs'&&workoutDay?.week===1&&workoutDay?.next?.date==='2026-12-07',workoutDay);
check('RepWright stale export detection',isOlderExport({...summary,exported:'2026-12-04T17:00:00Z'},summary));
check('RepWright status explicitly not live',repwrightStatus(summary,new Date(2026,11,8)).includes('Not a live connection'));
{
 const now=Date.parse('2026-12-05T18:00:00Z'),current=parseRepwright(JSON.stringify(repwrightBackup));
 const reordered=parseRepwright(JSON.stringify({...repwrightBackup,sessions:[...repwrightBackup.sessions].reverse()}));
 check('training duplicate comparison ignores record order',importDecision(reordered,current,now)==='duplicate');
 const conflict=parseRepwright(JSON.stringify({...repwrightBackup,sessions:[repwrightBackup.sessions[0],{...repwrightBackup.sessions[1],name:'Changed'}]}));
 check('training same-time conflict detected even with same newest workout and count',importDecision(conflict,current,now)==='conflict');
 const fresh=parseRepwright(JSON.stringify({...repwrightBackup,exported:'2026-12-05T17:30:00Z'}));
 check('training import chronology and future clock guard',importDecision(fresh,current,now)==='replace'&&importDecision(current,fresh,now)==='older'&&importDecision(fresh,null,Date.parse('2026-12-05T16:00:00Z'))==='future');
 const early=new Date(2026,11,1,2,59),cut=new Date(2026,11,1,3,0);
 check('training day uses configured local cutoff',trainingDay(early,180).getDate()===30&&trainingDay(cut,180).getDate()===1&&trainingDay(early).getDate()===1);
 check('training schedule follows shifted day at midnight',repwrightSchedule(current.summary,early,180)?.today[0]==='Legs');
 const dst=new Date(2026,2,8,1,30);check('training day crosses DST by civil date',trainingDay(dst,180).getDate()===7);
 const end=new Date(2026,11,5,15),one=new Date(2026,11,4,12),two=new Date(2026,11,3,12);
 const activity=trainingActivity(parseRepwright(JSON.stringify({...repwrightBackup,exported:end.toISOString(),sessions:[{start:one.getTime(),name:'Legs',setCount:8},{start:two.getTime(),name:'Chest'},{start:end.getTime()+1,name:'Future',setCount:100}]})));
 check('training activity reports bounded export window and missing sets',activity.workouts===2&&activity.days===2&&activity.knownSets===8&&activity.unknownSets===1);
}
check('RepWright voice status validation',validateAction({type:'repwright_status'},[])?.type==='repwright_status');

// ---- EXIF month repair (pure) ----
check('EXIF month fix 10->11', fixedExifDate('2026:10:25 18:10:09', '20261125181008.jpeg') === '2026:11:25 18:10:09');
check('EXIF year rollover 12->01', fixedExifDate('2026:12:31 23:00:00', '20270131230000.jpeg') === '2027:01:31 23:00:00');
check('EXIF already correct -> no change', fixedExifDate('2026:11:25 18:10:09', '20261125181008.jpeg') === null);
check('EXIF unrelated mismatch -> no guess', fixedExifDate('2026:03:02 10:00:00', '20261125181008.jpeg') === null);

// ---- real glasses files: only on Robert's PC (personal photos are never put in the repo) ----
if (!existsSync(BK)) console.log('SKIP  real-media tests (backup folder not on this machine)');
else {
const files = readdirSync(BK).filter((f) => /\.(jpeg|mp4)$/i.test(f));
const results = files.map((f) => ({ f, r: checkMedia(f, new Uint8Array(readFileSync(BK + f))) }));
const bad = results.filter((x) => !x.r.ok).map((x) => x.f);
check(`integrity: ${files.length} real files checked, only the overwritten photo fails`, JSON.stringify(bad) === '["20261125184654.jpeg"]', bad);
const vid = results.find((x) => x.f === '20261125235217.mp4')!.r;
check('mp4 duration 40.1 s read from header', Math.abs((vid.durationSec ?? 0) - 40.124) < 0.01, vid);
const orig = new Uint8Array(readFileSync(BK + '20261125181008.jpeg'));
const before = Buffer.from(orig).toString('hex');
const rep = repairJpegDate('20261125181008.jpeg', orig);
check('real photo repaired: all 3 EXIF dates now 2026:11:25', rep.changed && rep.count === 3 && readExifDate(rep.bytes) === '2026:11:25 18:10:09', rep);
check('repaired photo still a valid JPEG', checkMedia('x.jpeg', rep.bytes).ok);
check('same size, original array not modified', rep.bytes.length === orig.length && Buffer.from(orig).toString('hex') === before);
let diff = 0;
for (let i = 0; i < orig.length; i++) if (orig[i] !== rep.bytes[i]) diff++;
check('only the 3 month digits changed (bytes differ: ' + diff + ')', diff > 0 && diff <= 6, diff);
const seg = findExifSegment(orig)!;
let outside = 0;
for (let i = 0; i < orig.length; i++) if (orig[i] !== rep.bytes[i] && (i < seg.start || i >= seg.end)) outside++;
check('no byte outside the EXIF block changed (image data untouched)', outside === 0, outside);
const allJ = files.filter((f) => f.endsWith('.jpeg') && !bad.includes(f));
const fixedAll = allJ.map((f) => readExifDate(repairJpegDate(f, new Uint8Array(readFileSync(BK + f))).bytes)!.slice(0, 7));
check(`all ${allJ.length} good photos end up with 2026:11 dates`, fixedAll.every((d) => d === '2026:11'), fixedAll);
check('overwritten photo is left alone', !repairJpegDate('20261125184654.jpeg', new Uint8Array(readFileSync(BK + '20261125184654.jpeg'))).changed);
}

// ---- intents ----
const modes = BUILT_IN_MODES.map((m) => m.id);
const t1 = parseAssistantTurn('```json\n{"reply":"Done","actions":[{"type":"reminder","title":"Call mom","due":"2026-11-26T09:00:00-05:00"},{"type":"rm -rf"}]}\n```', modes);
check('fenced JSON parsed, invalid action dropped', t1.actions.length === 1 && t1.actions[0].type === 'reminder', t1);
check('reminder time normalised to ISO', (t1.actions[0] as any).due === '2026-11-26T14:00:00.000Z', t1.actions[0]);
check('plain text reply kept, no actions', parseAssistantTurn('It is sunny.', modes).actions.length === 0);
check('bad email address dropped but draft kept', (validateAction({ type: 'email', to: 'not an email', subject: 's', body: 'b' }, modes) as any)?.to === undefined);
check('unknown mode rejected', validateAction({ type: 'set_mode', mode: 'hacker' }, modes) === null);
check('event duration clamped to default', (validateAction({ type: 'event', title: 'x', start: '2026-12-01T10:00:00Z', durationMin: 99999 }, modes) as any).durationMin === 60);
check('navigate defaults to walking', (validateAction({ type: 'navigate', destination: 'Union Station', mode: 'teleport' }, modes) as any).mode === 'walking');

// ---- memory ----
let m = addFact(EMPTY, 'My truck is a 2019 F-150');
m = addFact(m, 'my truck is a 2019  f-150'); // duplicate (case/space)
check('duplicate facts ignored', m.facts.length === 1);
check('blank fact ignored', addFact(m, '   ') === m);
check('blank forget is non-destructive', forget(m, '   ').state === m && forget(m, '').removed === 0);
const ambiguousMemory = addFact(addFact(EMPTY, 'Blue truck Ford'), 'Blue truck Dodge');
check('ambiguous fuzzy forget preserves facts', forget(ambiguousMemory, 'blue truck vehicle').removed === 0);
const fg = forget(addFact(m, 'Gate code is on the fridge'), 'truck');
check('forget removes only matching facts', fg.removed === 1 && fg.state.facts.length === 1, fg);
let h = EMPTY;
for (let i = 0; i < MAX_HISTORY + 16; i++) h = addTurn(h, 'user', 'msg ' + i);
check(`history capped at ${MAX_HISTORY}`, h.history.length === MAX_HISTORY && h.history[0].text === 'msg 16');
check('memory prompt contains facts', memoryPrompt(m).includes('F-150'));

// ---- mode packs ----
const imp = importModes('[{"id":"Fishing Guide!","name":"Fishing","prompt":"Identify fish"},{"id":"general","name":"x","prompt":"y"},{"name":"no id"}]', BUILT_IN_MODES);
check('mode pack: 1 added, 2 rejected', imp.added.length === 1 && imp.added[0].id === 'fishingguide' && imp.errors.length === 2, imp);


// ---- documents ----
{
  const t = parseAssistantTurn('{"reply":"Done.","actions":[{"type":"document","title":"Packing list","content":"# Trip\\n- socks"}]}', []);
  check('document action parsed, defaults to pdf', t.actions[0]?.type === 'document' && (t.actions[0] as any).format === 'pdf', t.actions);
  check('document without content rejected', validateAction({ type: 'document', title: 'x', content: '  ' }, []) === null, 'kept');
  const h = markdownToHtmlBody('# Title\n\nHello **bold** and *it*.\n\n- a\n- b\n\n1. one\n2. two\n\n| A | B |\n|---|---|\n| 1 | 2 |');
  check('markdown: heading, bold, italic', h.includes('<h1>Title</h1>') && h.includes('<strong>bold</strong>') && h.includes('<em>it</em>'), h);
  check('markdown: lists and table', h.includes('<ul><li>a</li><li>b</li></ul>'.replace(/></g, '>\n<')) || (h.includes('<li>a</li>') && h.includes('<ol>') && h.includes('<td>2</td>') && h.includes('<th>A</th>')), h);
  const x = markdownToHtmlBody('<script>alert(1)</script> & "q"');
  check('markdown: HTML is escaped (no injection)', !x.includes('<script>') && x.includes('&lt;script&gt;') && x.includes('&amp;'), x);
  check('document has title when no H1', documentHtml('My Plan', 'text').includes('<h1>My Plan</h1>'), 'no title');
  check('safe file name', fileNameFor('Q4: report / draft*?', 'pdf') === 'Q4 report draft.pdf' && fileNameFor('***', 'md') === 'Alice document.md', fileNameFor('Q4: report / draft*?', 'pdf'));
}

// ---- speed: spoken-question transcript + early speech ----
{
  const t = parseAssistantTurn('{"heard":"what time is it","reply":"It is noon.","actions":[]}', []);
  check('heard transcript parsed', t.heard === 'what time is it' && t.reply === 'It is noon.', t);
  const [a, b] = splitForSpeech('Short answer.');
  check('short answer stays one piece', a === 'Short answer.' && b === '', [a, b]);
  const long = 'The Milwaukee Brewers won the World Series on October 28, 2026. ' + 'They beat the Rays in five games and it was the first title in franchise history. '.repeat(3);
  const [f, r] = splitForSpeech(long);
  check('long answer splits after first sentence', f.endsWith('2026.') && r.startsWith('They beat') && (f + ' ' + r).replace(/\s+/g, ' ').trim() === long.replace(/\s+/g, ' ').trim(), [f, r.slice(0, 30)]);
  const [g, h] = splitForSpeech('x'.repeat(300));
  check('no sentence end: still splits safely', g.length > 0 && g.length + h.length === 300, [g.length, h.length]);
}

// ---- live conversation audio ----
{
  const p = floatToPcm16(new Float32Array([0, 1, -1, 2, -2, 0.5]));
  check('float -> PCM16 with clipping', p[0] === 0 && p[1] === 32767 && p[2] === -32768 && p[3] === 32767 && p[4] === -32768 && p[5] === 16384, Array.from(p));
  const r = resampleLinear(new Float32Array(480).fill(0.25), 48000, 16000);
  check('48 kHz -> 16 kHz keeps length ratio and level', r.length === 160 && Math.abs(r[80] - 0.25) < 1e-6, r.length);
  const same = new Float32Array([1, 2]);
  check('same rate is a no-op', resampleLinear(same, 16000, 16000) === same, 'copied');
}

// ---- weather ----
{
  const w = { current: { temperature_2m: 41.2, apparent_temperature: 35, weather_code: 3, wind_speed_10m: 22, precipitation: 0 },
    daily: { time: ['a', 'b'], weather_code: [61, 0], temperature_2m_max: [45, 50], temperature_2m_min: [33, 30], precipitation_probability_max: [70, 5] } };
  const t = describeWeather(w, 'New York, New York', 'fahrenheit');
  check('weather sentence', t.startsWith("In New York, New York it's 41°F and overcast, feels like 35, windy at 22 mph.") && t.includes('70% chance of rain') && t.includes('Tomorrow: clear, 30 to 50°F.'), t);
  check('weather action validated', JSON.stringify(validateAction({ type: 'weather', place: 'Paris', days: 9 }, [])) === '{"type":"weather","place":"Paris"}', validateAction({ type: 'weather', place: 'Paris', days: 9 }, []));
  check('weather missing data handled', describeWeather({}, 'x', 'celsius').startsWith("I couldn't"), 'threw');
}

// ---- live: binary WebSocket frames (the 0.6.0/0.6.1 "stuck connecting" bug) ----
{
  const json = '{"setupComplete":{}}';
  const ab = new TextEncoder().encode(json).buffer;
  check('frame: text', frameText(json) === json, frameText(json));
  check('frame: ArrayBuffer', frameText(ab) === json, frameText(ab));
  check('frame: Uint8Array view', frameText(new Uint8Array(ab)) === json, 'x');
  check('frame: unknown -> empty', frameText({}) === '', 'x');
}

// ---- glasses microphone over Bluetooth (verified 2026-11-26) ----
{
  const LOG = process.env.GLASSES_VOICE_LOG ?? (process.env.USERPROFILE ?? '/nonexistent') + '/Documents/G2-Glasses-Diagnostics/alice-ble-voice-2026-11-26.jsonl';
  check('voice start/stop records', JSON.stringify(parseChannelA(Uint8Array.from([0x54, 0x12, 4]))) === '{"kind":"voice","on":true,"confidence":"verified"}' && (parseChannelA(Uint8Array.from([0x54, 0x12, 0])) as any).on === false, 'x');
  check('end-of-recording record', (parseChannelB(Uint8Array.from([2, 0, 0xcc, 0xdd, 0x19, 0, 0, 0])) as any).packets === 25, 'x');
  check('busy flag still parsed', (parseChannelB(Uint8Array.from([1, 0, 1, 0, 1, 0, 1, 0, 1])) as any).on === true, 'x');
  if (existsSync(LOG)) {
    const sessions: Uint8Array[][] = []; let cur: Uint8Array[] = []; let starts = 0;
    for (const line of readFileSync(LOG, 'utf8').split('\n').filter(Boolean)) {
      const r = JSON.parse(line); const b = Uint8Array.from(Buffer.from(r.hex, 'hex'));
      const e: any = r.ch === 'A' ? parseChannelA(b) : parseChannelB(b);
      if (e.kind === 'voice' && e.on) starts++;
      if (e.kind === 'voiceAudio') cur.push(...e.frames);
      if (e.kind === 'voiceEnd') { sessions.push(cur); cur = []; }
    }
    check('3 recordings decoded from the real log', starts === 3 && JSON.stringify(sessions.map((x) => x.length)) === '[370,84,366]', sessions.map((x) => x.length));
    check('all frames are Opus SILK-WB 40 ms (TOC 0x50)', sessions.flat().every((f) => f[0] === 0x50), 'other TOC');
    const ogg = opusToOgg(sessions[1]);
    const h = createHash('sha256').update(ogg).digest('hex');
    check('Ogg file byte-identical to the one Gemini transcribed', h === '4d2e78283210e5ad7fc28f72905428da2b8e87ae8ea083b961cc48b06cf4eda6', h);
  } else console.log('SKIP  real glasses-voice log not on this machine');
}
// --- Long-term memory: fact extractor reply parsing ---
{
  const ok = (c: boolean, m: string) => check('memory parser: ' + m, c, 'failed');
  ok(JSON.stringify(parseLearned('["Drives a 2021 Dodge Charger","Has a daughter named Mia"]')) === '["Drives a 2021 Dodge Charger","Has a daughter named Mia"]', 'plain array');
  ok(parseLearned('```json\n["Works nights"]\n```').length === 1, 'code fence');
  ok(parseLearned('[]').length === 0, 'empty');
  ok(parseLearned('no facts').length === 0, 'no array');
  ok(parseLearned('[1, "x", "Lives in Ohio"]').join() === 'Lives in Ohio', 'filters junk');
}

// --- New voice commands are validated before they run ---
{
  const v = (x: any) => validateAction(x, ['general', 'translator']);
  check('timer ok', JSON.stringify(v({ type: 'timer', seconds: 600, label: 'pasta' })) === '{"type":"timer","seconds":600,"label":"pasta"}');
  check('timer rejects 0 s', v({ type: 'timer', seconds: 0 }) === null);
  check('alarm needs a real time', v({ type: 'alarm', at: 'tomorrow-ish' }) === null && v({ type: 'alarm', at: '2026-11-27T06:00:00-05:00' }) !== null);
  check('text needs who + body', v({ type: 'text', who: 'Sarah' }) === null && v({ type: 'text', who: 'Sarah', body: 'late' }) !== null);
  check('call needs who', v({ type: 'call' }) === null && v({ type: 'call', who: 'Mom' }) !== null);
  check('translator on/off', (v({ type: 'translator', language: 'Spanish', on: true }) as any).on === true && (v({ type: 'translator', on: false }) as any).on === false);
  check('look_up needs query', v({ type: 'look_up' }) === null && v({ type: 'look_up', query: 'Lakers score' }) !== null);
}

// --- Glasses catalog: every model is complete and only G2 has its own data link ---
{
  const ids = GLASSES.map((g) => g.id).join(',');
  check('catalog has g2, headphones, meta, none', ids === 'g2,headphones,meta,none');
  check('only G2 uses a data link', GLASSES.filter((g) => g.caps.dataLink).map((g) => g.id).join() === 'g2');
  check('unknown model falls back to G2', glassesInfo(undefined).id === 'g2' && glassesInfo('nope').id === 'g2');
  check('every model has setup tips', GLASSES.every((g) => g.setupTips.length > 0));
}

// --- 0.10.1: location reminders, leave-time events, smarter memory ---
{
  const pr = validateAction({ type: 'place_reminder', title: 'Take out trash', place: 'home', when: 'leave' }, modes) as any;
  check('place reminder kept', pr?.place === 'home' && pr?.when === 'leave');
  check('place reminder defaults to arrive', (validateAction({ type: 'place_reminder', title: 'x y', place: 'work' }, modes) as any)?.when === 'arrive');
  check('place reminder needs a place', validateAction({ type: 'place_reminder', title: 'x' }, modes) === null);
  check('event keeps place', (validateAction({ type: 'event', title: 'Dentist', start: '2026-12-01T09:00:00-05:00', place: '12 Main St' }, modes) as any)?.place === '12 Main St');
  check('what_you_know valid', (validateAction({ type: 'what_you_know' }, modes) as any)?.type === 'what_you_know');
  let m = addFact(addFact(EMPTY, 'Drives a 2021 Dodge Charger'), 'Has a dog named Max');
  check('fuzzy forget removes the closest fact', forget(m, 'drives a Dodge Charger 2021 model').state.facts.length === 1);
  check('fuzzy forget leaves unrelated facts', forget(m, 'likes pizza').removed === 0);
  check('overlap score', overlap('Drives a 2021 Dodge Charger', 'dodge charger') === 1);
  const u = parseLearnedUpdate('{"add":["Drives a 2024 Ford F-150"],"outdated":["Drives a 2021 Dodge Charger"]}');
  check('learner update parsed', u.add.length === 1 && u.outdated[0] === 'Drives a 2021 Dodge Charger');
  check('learner bare array still works', parseLearnedUpdate('["Lives in Ohio"]').add[0] === 'Lives in Ohio');
}

// --- 0.11.0: meeting notes + directions ---
{
  check('notes action start', (validateAction({ type: 'take_notes', action: 'start', title: 'Budget' }, modes) as any)?.title === 'Budget');
  check('notes action stop', (validateAction({ type: 'take_notes', action: 'stop' }, modes) as any)?.action === 'stop');
  check('directions walking', (validateAction({ type: 'directions', to: 'Starbucks', mode: 'walking' }, modes) as any)?.mode === 'walking');
  check('directions default driving', (validateAction({ type: 'directions', to: '1 Main St' }, modes) as any)?.mode === 'driving');
  check('directions need a place', validateAction({ type: 'directions' }, modes) === null);
  check('feet', sayDistance(60) === '200 feet', sayDistance(60));
  check('half mile', sayDistance(800) === 'half a mile', sayDistance(800));
  check('miles', sayDistance(5000) === '3.1 miles', sayDistance(5000));
  // Synthetic OSRM route: depart north on Oak St, turn left onto Main St after ~1 km, arrive 300 m later.
  const osrm = { code: 'Ok', routes: [{ distance: 1300, duration: 180, legs: [{ steps: [
    { name: 'Oak St', distance: 1000, maneuver: { type: 'depart', location: [-80, 40] } },
    { name: 'Oak St', distance: 0, maneuver: { type: 'new name', modifier: 'straight', location: [-80, 40.004] } },
    { name: 'Main St', distance: 300, maneuver: { type: 'turn', modifier: 'left', location: [-80, 40.009] } },
    { name: '', distance: 0, maneuver: { type: 'arrive', modifier: 'right', location: [-80.0035, 40.009] } },
  ] }] }] };
  const steps = stepsFromOsrm(osrm);
  check('osrm steps parsed, filler dropped', steps.length === 3 && steps[1].road === 'Main St');
  check('turn text', stepText(steps[1]) === 'Turn left onto Main St');
  check('overview', overview(steps, 'the bank', 1300, 3).startsWith('Starting directions to the bank. Three quarters of a mile, about 3 minutes. Head out on Oak St. In half a mile, turn left onto Main St.'), overview(steps, 'the bank', 1300, 3));
  let st = newNav(steps, 'driving');
  let said: string[] = [];
  let reroute = false;
  for (let lat = 40; lat <= 40.009; lat += 0.0005) { const r = navUpdate(st, { lat, lon: -80 }); st = r.state; if (r.say) said.push(r.say); if (r.reroute) reroute = true; }
  check('heads-up before the turn', said.some((x) => /^In .*, turn left onto Main St$/.test(x)), said);
  check('turn now, then arrival preview', said.some((x) => x.startsWith('Turn left onto Main St. Then in')), said);
  check('no false reroute', !reroute);
  for (let lon = -80; lon >= -80.0035; lon -= 0.0003) { const r = navUpdate(st, { lat: 40.009, lon }); st = r.state; if (r.say) said.push(r.say); }
  check('arrived', st.done && said[said.length - 1].startsWith("You've arrived. It's on your right"), said);
  let off = newNav(steps, 'walking');
  off = navUpdate(off, { lat: 40.008, lon: -80 }).state;
  check('off route detected', !!navUpdate(off, { lat: 40.008, lon: -80.003 }).reroute);
  check('haversine ~111 m per 0.001 deg lat', Math.abs(metersBetween({ lat: 40, lon: -80 }, { lat: 40.001, lon: -80 }) - 111) < 1);
}

// --- 0.12.0: shortcuts, lists, emergency, offline ---
{
  check('shortcut exact', pickShortcut('lights off', ['Lights Off', 'Movie Time']) === 'Lights Off');
  check('shortcut fuzzy', pickShortcut('turn the lights off', ['Lights Off', 'Movie Time']) === 'Lights Off');
  check('shortcut unknown kept', pickShortcut('Garage', ['Lights Off']) === 'Garage');
  check('list alias groceries', listMatches('Groceries', 'shopping'));
  check('list name match', listMatches('Shopping', 'my shopping list'));
  check('list no false match', !listMatches('Work', 'shopping'));
  check('list_add action', (validateAction({ type: 'list_add', list: 'shopping', items: ['milk', 'eggs'] }, modes) as any)?.items.length === 2);
  check('list_add string items', (validateAction({ type: 'list_add', list: 'shopping', items: 'milk, eggs and bread' }, modes) as any)?.items.length === 3);
  check('emergency action', (validateAction({ type: 'emergency' }, modes) as any)?.type === 'emergency');
  check('duration 5 min', parseDuration('set a timer for 5 minutes') === 300);
  check('duration words', parseDuration('timer for an hour and 20 minutes') === 4800);
  check('duration half', parseDuration('two and a half minutes timer') === 150, parseDuration('two and a half minutes timer'));
  const now = new Date(2026, 10, 26, 20, 0);
  const c1 = parseClock('7 am', now)!; check('clock 7am tomorrow', c1.getDate() === 27 && c1.getHours() === 7);
  const c2 = parseClock('9:30', now)!; check('clock 9:30 tonight', c2.getDate() === 26 && c2.getHours() === 21 && c2.getMinutes() === 30, c2.toString());
  // AL-43-02 / AL-36-07: next-clock semantics, especially midnight/noon.
  const clockCases: [string, number, number, number, number, number, number][] = [
    ['12', 26, 10, 0, 26, 12, 0], ['12', 26, 14, 0, 27, 0, 0],
    ['12:30', 26, 13, 0, 27, 0, 30], ['12:30', 26, 0, 15, 26, 0, 30],
    ['7 am', 26, 20, 0, 27, 7, 0], ['9:30', 26, 20, 0, 26, 21, 30],
    ['7', 26, 21, 0, 27, 7, 0], ['12 am', 26, 10, 0, 27, 0, 0],
    ['12 pm', 26, 10, 0, 26, 12, 0], ['23:10', 26, 20, 0, 26, 23, 10],
    ['7', 26, 7, 0, 26, 19, 0], ['0:30', 26, 1, 0, 27, 0, 30],
    ['7 in the morning', 26, 20, 0, 27, 7, 0], ['7 tonight', 26, 12, 0, 26, 19, 0],
  ];
  for (const [label, day, hour, minute, expectedDay, expectedHour, expectedMinute] of clockCases) {
    const at = new Date(2026, 10, day, hour, minute);
    const before = at.getTime();
    const actual = parseClock(label, at);
    check('clock next occurrence ' + label + ' at ' + at.toISOString(), !!actual && actual > at && at.getTime() === before &&
      actual.getDate() === expectedDay && actual.getHours() === expectedHour && actual.getMinutes() === expectedMinute, actual?.toString());
  }
  for (const label of ['13 pm', '0 am', '25:00', '7:99', 'not a time']) {
    check('clock rejects ' + label, parseClock(label, now) === null);
  }
  const o = (t: string) => parseOffline(t, ['Lights Off'], now) as any;
  check('offline timer', o('Hey Alice set a timer for 10 minutes')?.action?.seconds === 600);
  check('offline alarm', o('wake me up at 6:15 am')?.action?.type === 'alarm');
  check('offline time', /^It's \d/.test(o('what time is it')?.say ?? ''));
  check('offline list add', o('add milk and eggs to my shopping list')?.action?.items?.length === 2);
  check('offline list read', o("what's on my shopping list")?.action?.list === 'shopping', o("what's on my shopping list"));
  check('offline check off', o('check off milk from my shopping list')?.action?.item === 'milk');
  check('offline parked', o('where did I park')?.action?.type === 'find_spot');
  check('offline call', o('call mom')?.action?.who === 'mom');
  check('offline text', o('text Sarah saying running late')?.action?.body === 'running late');
  check('offline note', o('take a note buy oil filter')?.action?.text === 'buy oil filter');
  check('offline help', o('I need help')?.action?.type === 'emergency');
  check('offline shortcut by name', o('lights off')?.action?.name === 'Lights Off');
  check('offline unknown', o('who won the game last night') === null);
  check('offline negated command is not executed',o("don't call Mom")===null);
  check('offline shortcut mention not executed',o('what does lights off mean')===null);
  check('offline BeyondRep alias',o('show my BeyondRep workout')?.action?.type==='repwright_status');
  check('duration does not match word suffix',parseDuration('someone minute')===null);
  const morning=new Date(2026,10,26,5);
  check('offline explicit tomorrow not accidentally today',parseClock('7 am tomorrow',morning)?.getDate()===27);
  check('offline today cannot silently become tomorrow',parseClock('3 am today',morning)===null);
  check('offline ambiguous today chooses next same-day occurrence',parseClock('4 today',morning)?.getHours()===16);
}

// --- 0.13.0: people, reading, catch-up, recap ---
{
  let ppl = addPersonNote([], 'mike', 'works with me').people;
  ppl = addPersonNote(ppl, 'Mike Torres', 'into fishing').people;
  check('person merged with fuller name', ppl.length === 1 && ppl[0].name === 'Mike Torres' && ppl[0].notes.length === 2, ppl);
  check('find by first name', findPerson(ppl, 'Mike')?.name === 'Mike Torres');
  check('no duplicate notes', addPersonNote(ppl, 'Mike', 'Into fishing').people[0].notes.length === 2);
  check('describe person', describePerson(findPerson(ppl, 'mike'), 'mike').startsWith('Mike Torres: works with me; into fishing'));
  check('unknown person', describePerson(findPerson(ppl, 'Sarah'), 'Sarah').startsWith("I don't know anyone called Sarah"));
  const two = addPersonNote(addPersonNote([], 'Sarah Lee', 'neighbor').people, 'Sarah Kim', 'dentist').people;
  check('ambiguous first name not guessed', findPerson(two, 'Sarah') === null && two.length === 2);
  const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
  const ch = chunksForReading(long);
  check('reading chunks', ch.length > 1 && ch.every((c) => c.length <= 520) && ch.join(' ') === long, ch.map((c) => c.length));
  check('link read url', (parseAliceLink('alice://read?url=https%3A%2F%2Fnews.example.com%2Fa%3Fb%3D1') as any)?.url === 'https://news.example.com/a?b=1');
  check('link shared text', (parseAliceLink('alice://read?url=Hello%20there%20friend') as any)?.text === 'Hello there friend');
  check('link recap', parseAliceLink('alice://recap')?.kind === 'recap');
  check('person_note action', (validateAction({ type: 'person_note', name: 'Mike', note: 'from work' }, modes) as any)?.name === 'Mike');
  check('read_this ignores non-web url', (validateAction({ type: 'read_this', url: 'file:///x' }, modes) as any)?.url === undefined);
}

// --- 0.13.1: photo to calendar / notes ---
{
  const ev = parsePhotoFiling('```json\n{"kind":"event","title":"Dentist - Dr. Patel","start":"2026-12-03T14:30:00-05:00","durationMin":45,"place":"12 Main St","details":"Bring insurance card"}\n```', 'auto') as any;
  check('photo event parsed', ev?.kind === 'event' && ev.place === '12 Main St' && ev.durationMin === 45);
  check('photo bad date becomes note', parsePhotoFiling('{"kind":"event","title":"Fair","start":"sometime","details":"Dec fair"}', 'auto')?.kind === 'note');
  check('photo forced note', parsePhotoFiling('{"kind":"event","title":"X","start":"2026-12-03T14:30:00-05:00","text":"x"}', 'note')?.kind === 'note');
  check('photo reminder', (parsePhotoFiling('{"kind":"reminder","title":"Pay water bill","due":"2026-12-10T09:00:00-05:00"}', 'auto') as any)?.due === '2026-12-10T09:00:00-05:00');
  check('photo junk', parsePhotoFiling('I cannot see anything', 'auto') === null);
  check('directions choice kept', (validateAction({ type: 'directions', to: 'Walmart', choice: 2 }, modes) as any)?.choice === 2);
  check('learn_word action', (validateAction({ type: 'learn_word', word: 'Kylee' }, modes) as any)?.word === 'Kylee');
  check('undo action', (validateAction({ type: 'undo_last' }, modes) as any)?.type === 'undo_last');
  check('offline undo', (parseOffline('undo', []) as any)?.action?.type === 'undo_last');
  check('scan_doc action', (validateAction({ type: 'scan_doc' }, modes) as any)?.type === 'scan_doc');
  check('photo_file target', (validateAction({ type: 'photo_file', target: 'my calendar' }, modes) as any)?.target === 'calendar');
}

// --- 0.16.0: files, memory recall, apps, noise ---
{
  const d = parseDocReply('STANDARD: OPM federal resume (USAJOBS, 2 pages)\nFONT: Times New Roman, 12, 1\n---\n# Robert Richards\n## Work Experience\n- Did things');
  check('doc reply standard', d.standard.startsWith('OPM') && d.font === 'Times New Roman' && d.size === 12 && d.margins === 1 && d.title === 'Robert Richards' && d.markdown.startsWith('# Robert'), d);
  check('doc reply plain markdown', parseDocReply('# Plan\n- a').markdown === '# Plan\n- a');
  check('sheets reply', parseSheetsReply('```json\n{"standard":"none","sheets":[{"name":"Budget","rows":[["Item","Cost"],["Rent",1200],["Total","=SUM(B2:B2)"]]}]}\n```')?.sheets[0].rows[1][1] === 1200);
  check('slides reply', parseSlidesReply('{"title":"Pitch","slides":[{"title":"Why","bullets":["a","b"]}]}')?.slides[0].bullets.length === 2);
  const docx = markdownToDocx('# T\n- a\n| a | b |\n|---|---|\n| 1 | 2 |'), xlsx = sheetsToXlsx([{ name: 'S', rows: [['a', 1]] }]), pptx = slidesToPptx('Deck', [{ title: 'One', bullets: ['x'] }]);
  check('office files are zips', [docx, xlsx, pptx].every((b) => b[0] === 0x50 && b[1] === 0x4b));
  try { mkdirSync('/tmp/alice-office', { recursive: true }); writeFileSync('/tmp/alice-office/t.docx', docx); writeFileSync('/tmp/alice-office/t.xlsx', xlsx); writeFileSync('/tmp/alice-office/t.pptx', pptx); } catch {}
  const now2 = new Date(2026, 10, 26, 23, 0);
  const log = [
    { t: new Date(2026, 10, 25, 9).getTime(), role: 'user' as const, text: 'I drive a 2021 Dodge Charger' },
    { t: new Date(2026, 10, 25, 9, 1).getTime(), role: 'assistant' as const, text: 'Nice ride.' },
    { t: new Date(2026, 10, 26, 22).getTime(), role: 'user' as const, text: 'Remind me to call Kylee' },
    { t: new Date(2026, 10, 26, 22, 5).getTime(), role: 'user' as const, text: 'Make my federal resume' },
    { t: new Date(2026, 10, 26, 22, 9).getTime(), role: 'user' as const, text: 'What is the weather' },
  ];
  check('recall topic', recall(log, 'what did I say about my charger', {}, now2)[0]?.text.includes('Charger'));
  check('recall last 3 user', recall(log, '', { last: 3, who: 'user' }, now2).length === 3);
  check('recall yesterday', recall(log, 'yesterday', {}, now2).length === 2);
  check('date range today', !!dateRange('what did we talk about today', now2));
  check('open spotify', appUrl('open the Spotify app')?.url === 'spotify://' || appUrl('Spotify')?.url === 'spotify://');
  check('open my calendar', appUrl('my calendar')?.url === 'calshow://');
  check('unknown app', appUrl('Fancy Unknown Thing') === null);
  const g = new NoiseGate();
  const frame = (amp: number) => Float32Array.from({ length: 1600 }, (_, i) => amp * Math.sin(i / 3));
  let sent = 0;
  for (let i = 0; i < 30; i++) sent += g.process(frame(0.02), 1000 + i * 100).length; // steady TV-level noise
  check('noise gate learns room noise', sent <= 3, sent);
  const voice = g.process(frame(0.2), 5000);
  check('noise gate opens for a voice with lead-in', voice.length >= 2, voice.length);
  check('noise gate holds briefly', g.process(frame(0.0), 5500).length === 1 && g.process(frame(0.0), 7000).length === 0);
  let sp = planOrder({ items: {} }, 'dog food', 'Walmart', 'pickup', 'Blue Buffalo');
  check('shop first time', sp.query === 'Blue Buffalo dog food' && sp.prefs.store === 'Walmart');
  const sp2 = planOrder(sp.prefs, 'some dog food');
  check('shop remembers store, brand, pickup', sp2.query === 'Blue Buffalo dog food' && sp2.store === 'Walmart' && sp2.fulfillment === 'pickup' && sp2.usedSaved);
  check('walmart link', storeLink('walmart', 'dog food')?.url === 'https://www.walmart.com/search?q=dog%20food');
  const fs = parseForesight('{"items":[{"title":"Car registration","date":"2026-12-15","why":"You said it expires mid December"},{"title":"Old","date":"2020-01-01","why":"x"},{"title":"Car registration","date":"2026-12-15","why":"dup"},{"title":"Bad","date":"soon"}]}', new Date(2026, 10, 26));
  check('foresight keeps future, drops past/dupes/bad', fs.length === 1 && fs[0].title === 'Car registration', fs);
  const strictDates = parseForesight(JSON.stringify({ items: [
    {title:'Invalid February',date:'2027-02-30',why:'not real'},
    {title:'Past',date:'2027-01-30',why:'old'},
    {title:'Valid',date:'2027-02-28',why:'source note'},
    {title:' valid ',date:'2027-02-28',why:'duplicate'},
    {title:'No source',date:'2027-02-05'},
    {title:'After horizon',date:'2027-05-04',why:'later'},
    {title:'Today',date:'2027-02-01',why:'source note'},
  ] }), new Date(2027,1,1,12));
  check('foresight validates real dates, horizon and provenance', strictDates.length === 2 && strictDates[0].title === 'Today' && strictDates[1].title === 'Valid', strictDates);
  check('foresight null JSON is safe', parseForesight('{"items":null}', new Date()).length === 0);
  const start = new Date('2027-01-01T10:00:00Z'), end = new Date('2027-01-01T11:00:00Z');
  const event = (id: string, title: string, s: string, e: string) => ({ id, title, startDate: '2027-01-01T' + s + ':00Z', endDate: '2027-01-01T' + e + ':00Z' });
  const same = event('same','Meeting','10:00','11:00');
  const conflicts = calendarConflicts([same, same, event('before','Before','09:00','10:00'), event('after','After','11:00','12:00'), event('over','Overlap','10:30','11:30'), event('all','All day','00:00','23:59'), event('bad','Invalid','25:00','26:00')], start, end, ' meeting ');
  check('calendar overlap excludes adjacent, invalid and duplicate rows', conflicts.length === 3, conflicts);
  check('calendar exact duplicate detected', conflicts.filter(c => c.duplicate).length === 1);
  check('calendar all-day overlap detected', conflicts.some(c => c.title === 'All day'));
  let invalidInterval = false; try { calendarConflicts([], end, start, 'bad'); } catch { invalidInterval = true; }
  check('calendar rejects reversed interval', invalidInterval);
  check('coach action', (validateAction({ type: 'coach', on: true, exercise: 'bench press' }, modes) as any)?.exercise === 'bench press');
  check('log set action', (validateAction({ type: 'log_set', exercise: 'bench', reps: '8', weight: '185' }, modes) as any)?.weight === 185);
  check('make_file action', (validateAction({ type: 'make_file', kind: 'Excel spreadsheet', request: 'budget' }, modes) as any)?.kind === 'excel');
  check('recall action', (validateAction({ type: 'recall', last: 3, who: 'user' }, modes) as any)?.last === 3);
  check('offline open app', (parseOffline('open Spotify') as any)?.action?.name === 'Spotify');
  check('offline self check', (parseOffline('Alice fix yourself') as any)?.action?.type === 'self_check');
}

// --- 0.18.2: Apple Music ---
{
  const p1 = parseMusicRequest('play my workout playlist'); check('music playlist', p1.kind === 'playlist' && p1.term === 'workout', p1);
  const p2 = parseMusicRequest('play some Drake'); check('music any', p2.kind === 'any' && p2.term === 'Drake', p2);
  const p3 = parseMusicRequest('play the album Thriller'); check('music album', p3.kind === 'album' && p3.term === 'Thriller', p3);
  const p4 = parseMusicRequest('shuffle my gym playlist'); check('music shuffle', p4.shuffle && p4.kind === 'playlist' && p4.term === 'shuffle gym'.replace('shuffle ', ''), p4);
  check('music control mapping', (validateAction({ type: 'music_control', command: 'skip' }, modes) as any)?.command === 'next');
  check('music control rejects junk', validateAction({ type: 'music_control', command: 'explode' }, modes) === null);
}

// --- 0.19: self-correction ---
check('detects memory denial', saysNoMemory("I don't have access to any previous messages or content you sent before this conversation."));
check('detects memory denial 2', saysNoMemory("Sorry, I can't remember our past conversations."));
check('no false memory denial', !saysNoMemory("I don't think you told me that before, want to tell me now?"));
check('detects Spanish', looksSpanish('Claro, ¿qué quieres que haga ahora? Estoy aquí para ayudarte.'));
check('English is not Spanish', !looksSpanish("Sure, what do you want me to do now? I'm here to help you."));

// --- 0.19: Gmail ---
{
  const b = (t: string) => Buffer.from(t).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const payload = { mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: b('Hi Robert,\nSee you at 3.\n\nOn Tue, Nov 25, 2026 Kylee wrote:\n> earlier stuff') } }, { mimeType: 'text/html', body: { data: b('<p>x</p>') } }] };
  check('gmail text strips quoted reply', gmailText(payload) === 'Hi Robert,\nSee you at 3.', gmailText(payload));
  check('gmail html fallback', gmailText({ mimeType: 'text/html', body: { data: b('<p>Hello&nbsp;there</p>') } }) === 'Hello there');
  const raw = buildRaw({ to: 'a@b.com', subject: 'Café plans', body: 'Hi', inReplyTo: '<x@y>' });
  check('gmail raw headers', raw.includes('Subject: =?UTF-8?B?') && raw.includes('In-Reply-To: <x@y>') && raw.endsWith('\r\n\r\nHi'));
  for (const bad of [
    { to: 'a@b.com\r\nBcc: bad@example.com', subject: 'Hi', body: 'Body' },
    { to: 'a@b.com', subject: 'Hi\nBcc: x@y.com', body: 'Body' },
    { to: 'a@b.com', subject: 'Hi', body: 'Body', inReplyTo: '<x@y>\r\nBcc: x@y.com' },
    { to: 'a@b.com, b@c.com', subject: 'Hi', body: 'Body' },
  ]) { let rejected = false; try { buildRaw(bad); } catch { rejected = true; } check('gmail rejects invalid header', rejected); }
  check('gmail multiline body preserved', buildRaw({ to: 'A Person <a@b.com>', subject: 'Hello', body: 'line 1\nline 2' }).endsWith('line 1\nline 2'));
  check('gmail refuses disguised additional address', mailboxAddress('a@b.com, Other <c@d.com>') === null);
  check('gmail strips quoted display name', mailboxAddress('"Last, First" <a@b.com>') === 'a@b.com');
  check('gmail list spoken', describeList([{ id: '1', threadId: 't', from: '"Kylee" <k@x.com>', subject: 'Saturday', date: '', snippet: '', messageId: '', unread: true }], true).startsWith('You have 1 new email: 1, from Kylee: Saturday'));
  check('email_send needs body', validateAction({ type: 'email_send', to: 'Kylee' }, modes) === null);
}

// --- 0.20: folding phones and Android ---
{
  check('iPhone 17 portrait is not wide', !isWide(402, 874));
  check('Pro Max portrait is not wide', !isWide(440, 956));
  check('iPhone Duo cover screen is not wide', !isWide(466, 678));
  check('iPhone Duo inner screen is wide', isWide(626, 890));
  const duo = innerLayout(626, 12, 20);
  check('Duo fits two panes with asymmetric insets and divider', duo.split && duo.left >= 264 && duo.right >= 264 && duo.left + duo.right + duo.railWidth + 1 + 12 + 20 === 626);
  check('Duo uses one pane when insets or large type make the split too tight', !innerLayout(626, 22, 22).split && !innerLayout(626, 12, 20, 1.5).split);
  const coverInsets = { top: 42, bottom: 22, left: 12, right: 20 };
  const cover = coverLayout(466, 678, coverInsets, false);
  const cameraCover = coverLayout(466, 678, coverInsets, true);
  check('Duo camera shrinks the orb without shrinking the main target below 64 points', cameraCover.orbSize < cover.orbSize && cameraCover.dockSize >= 64);
  check('Z Fold inner screen is wide', isWide(884, 1000) && isWide(673, 841));
  check('Z Fold cover screen is not wide', !isWide(412, 914));
  const sw = splitWidths(884);
  check('split keeps Talk pane usable', sw.right >= 340 && sw.left >= 340 && sw.left + sw.right === 884, JSON.stringify(sw));
  check('android spotify package', androidPackage('spotify')?.pkg === 'com.spotify.music');
  check('android maps package', androidPackage('google maps')?.pkg === 'com.google.android.apps.maps');
  check('android unknown app', androidPackage('zzqq') === null);
  check('Duo cover screen detected', isCoverShape(466, 678));
  check('regular iPhones are not a cover screen', !isCoverShape(402, 874) && !isCoverShape(440, 956) && !isCoverShape(375, 667));
  check('inner screen is not a cover screen', !isCoverShape(626, 890));
  check('Z Fold model detected', isFoldModel('SM-F966U') && isFoldModel('SM-F956B') && !isFoldModel('SM-F741U') && !isFoldModel('SM-S938U'));
}

// --- 0.23: OpenAI real-time voice ---
{
  const t = openaiTools([{ name: 'event', description: 'd', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, n: { type: 'NUMBER' }, m: { type: 'STRING', enum: ['a', 'b'] } }, required: ['title'] } }]);
  check('openai tool shape', t[0].type === 'function' && t[0].name === 'event' && t[0].parameters.type === 'object' && t[0].parameters.properties.title.type === 'string' && t[0].parameters.properties.n.type === 'number', JSON.stringify(t));
  check('openai tool keeps enums/required', JSON.stringify(t[0].parameters.properties.m.enum) === '["a","b"]' && t[0].parameters.required[0] === 'title');
  check('openai voice passthrough', openaiVoice('cedar') === 'cedar');
  check('old Gemini voice maps', openaiVoice('Sulafat') === 'marin' && openaiVoice('Gacrux') === 'cedar');
  check('unknown voice defaults', openaiVoice(undefined) === 'marin' && openaiVoice('zzz') === 'marin');
}


{
  const c=newAssignment([],{title:'Follow up',due:'2027-01-05',nextStep:'Check reply'},'a1',1);
  check('assignment created with deadline and next step',c.created&&c.assignment.status==='open'&&c.assignment.nextStep==='Check reply');
  const duplicate=newAssignment(c.items,{title:' follow  up '},'a2',2);
  check('assignment duplicate is idempotent',!duplicate.created&&duplicate.items.length===1);
  const waiting=changeAssignment(c.items,'Follow up',{status:'waiting'},3);
  check('assignment status and overdue summary',assignmentSummary(waiting.items,'2027-01-06').waiting===1&&assignmentSummary(waiting.items,'2027-01-06').overdue===1);
  const done=changeAssignment(waiting.items,'a1',{status:'done'},4);
  check('assignment completed only by explicit update',assignmentSummary(done.items).done===1&&assignmentSummary(done.items).open.length===0);
  check('assignment reopened',changeAssignment(done.items,'a1',{status:'open'},5).assignment.status==='open');
  check('assignment real civil dates',validDue('2028-02-29')&&!validDue('2027-02-29')&&!validDue('2027-04-31'));
  let bad=false;try{newAssignment([],{title:'test',due:'2027-02-30'},'a',0);}catch{bad=true;}
  check('assignment rejects invalid deadlines',bad);
  bad=false;try{changeAssignment(c.items,'fuzzy',{status:'done'},3);}catch{bad=true;}
  check('assignment rejects missing match',bad);
  check('assignment typed validation',validateAction({type:'assignment_create',title:'Call office',due:'2027-01-05'},[])?.type==='assignment_create'&&validateAction({type:'assignment_update',ref:'Call office',status:'bad'},[])===null);
  check('assignment offline create/list/complete',(parseOffline('track assignment Call office') as any)?.action?.type==='assignment_create'&&(parseOffline('show my assignments') as any)?.action?.type==='assignment_list'&&(parseOffline('complete assignment Call office') as any)?.action?.status==='done');
}


{
  const a=newAssignment([],{title:'Application',due:'2027-01-03'},'a',new Date(2027,0,1).getTime());
  const r=addRule(emptyWatch(),{title:'Deadline',kind:'due_soon',days:3},'r',1);
  check('watch draft cannot execute',evaluateWatch(r.store,a.items,'2027-01-01').alerts.length===0);
  const active=setRuleState(r.store,'r','active','2027-01-01');
  const first=evaluateWatch(active,a.items,'2027-01-01');
  check('watch due soon alerts',first.alerts.length===1&&first.alerts[0].assignmentId==='a');
  const reviewed=markReviewed(first,first.alerts[0].id);
  check('watch same-day dedupe preserves review',evaluateWatch(reviewed,a.items,'2027-01-01').alerts.length===1&&evaluateWatch(reviewed,a.items,'2027-01-01').alerts[0].reviewed);
  check('watch next day alert',evaluateWatch(reviewed,a.items,'2027-01-02').alerts.length===2);
  check('watch paused rule no new alert',evaluateWatch(setRuleState(first,'r','paused','2027-01-02'),a.items,'2027-01-02').alerts.length===1);
  check('watch completed assignment suppressed',evaluateWatch(active,changeAssignment(a.items,'a',{status:'done'},2).items,'2027-01-01').alerts.length===0);
  check('watch due soon does not trigger overdue',evaluateWatch(active,a.items,'2027-01-04').alerts.length===0);
  const overdue=setRuleState(addRule(emptyWatch(),{title:'Late',kind:'overdue'},'o',1).store,'o','active','2027-01-01');
  check('watch overdue boundary',evaluateWatch(overdue,a.items,'2027-01-03').alerts.length===0&&evaluateWatch(overdue,a.items,'2027-01-04').alerts.length===1);
  const wait=setRuleState(addRule(emptyWatch(),{title:'Waiting',kind:'waiting',days:2},'w',1).store,'w','active','2027-01-01');
  const waiting=changeAssignment(a.items,'a',{status:'waiting'},new Date(2027,0,1,12).getTime()).items;
  check('watch waiting threshold',evaluateWatch(wait,waiting,'2027-01-02').alerts.length===0&&evaluateWatch(wait,waiting,'2027-01-03').alerts.length===1);
  const expired=setRuleState(addRule(emptyWatch(),{title:'Expiry',kind:'overdue',expires:'2027-01-03'},'e',1).store,'e','active','2027-01-01');
  check('watch expiration',evaluateWatch(expired,a.items,'2027-01-04').alerts.length===0);
  check('watch rule removal removes its alerts',removeRule(first,'r').alerts.length===0);
  check('watch persisted roundtrip',validateWatchStore(JSON.parse(JSON.stringify(first))).alerts.length===1);
  let invalid=false;try{validateWatchStore({rules:[],alerts:[{}]});}catch{invalid=true;}
  check('watch malformed persistence rejected',invalid);
  check('watch draft validation and no activation tool',validateAction({type:'watch_draft',title:'Test',kind:'waiting',days:3},[])?.type==='watch_draft'&&validateAction({type:'watch_draft',title:'Test',kind:'waiting',days:0},[])===null&&validateAction({type:'watch_activate',id:'r'},[])===null);
  check('watch offline review',(parseOffline('check my watchtower') as any)?.action?.type==='watch_review');
}


{
  const ledger=new ToolCallLedger(2);
  check('live unique tool ID executes once',ledger.claim('c1','event').kind==='new');
  check('live pending replay rejected',ledger.claim('c1','event').kind==='rejected');
  ledger.finish('c1','Added event');const replay=ledger.claim('c1','event');
  check('live finished replay returns receipt',replay.kind==='replay'&&replay.result==='Added event');
  check('live conflicting identity rejected',ledger.claim('c1','email_send').kind==='rejected');
  check('live second call accepted',ledger.claim('c2','agenda').kind==='new');
  check('live ledger fails closed at capacity',ledger.claim('c3','event').kind==='rejected');
  check('live malformed identity rejected',new ToolCallLedger().claim('','event').kind==='rejected');
  check('live active work gate',currentLiveWork(1,1,false,false,true));
  check('live stale stop privacy and socket gates',!currentLiveWork(1,2,false,false,true)&&!currentLiveWork(1,1,true,false,true)&&!currentLiveWork(1,1,false,true,true)&&!currentLiveWork(1,1,false,false,false));
}
{
  const r=setRuleState(addRule(emptyWatch(),{title:'Cap',kind:'overdue'},'cap',1).store,'cap','active','2027-01-01');
  const alerts=Array.from({length:10000},(_,n)=>({id:'old-'+n,ruleId:'cap',assignmentId:'a'+n,title:'Old',reason:'Due',date:'2027-01-01',reviewed:false}));
  const a=newAssignment([],{title:'Late',due:'2026-12-31'},'a',1);
  const full=evaluateWatch({...r,alerts},a.items,'2027-01-01');
  check('watch capacity disclosed without evicting alerts',full.capacityReached===true&&full.alerts.length===10000);
}


{
  const first=newAssignment([],{title:'Collect documents',priority:'low'},'a',1);
  const second=newAssignment(first.items,{title:'Submit request',priority:'high',dependsOn:['Collect documents']},'b',2);
  check('assignment prerequisite persisted as stable ID',second.assignment.dependencyIds?.[0]==='a');
  check('assignment blocked until prerequisite completed',assignmentSummary(second.items).blocked===1&&dependencyProblems(second.items,second.assignment)[0]==='Collect documents');
  check('assignment user priority breaks equal due date ties',sortAssignments(second.items)[0].id==='b');
  let refused=false;try{changeAssignment(second.items,'b',{status:'done'},3);}catch{refused=true;}check('assignment cannot finish with open prerequisite',refused);
  refused=false;try{changeAssignment(second.items,'a',{dependsOn:['b']},3);}catch{refused=true;}check('assignment rejects dependency cycle',refused);
  refused=false;try{changeAssignment(second.items,'a',{dependsOn:['a']},3);}catch{refused=true;}check('assignment rejects self dependency',refused);
  const ready=changeAssignment(second.items,'a',{status:'done'},3);
  check('assignment prerequisite completion unblocks dependent',assignmentSummary(ready.items).blocked===0);
  const finished=changeAssignment(ready.items,'b',{status:'done'},4);
  refused=false;try{changeAssignment(finished.items,'a',{status:'open'},5);}catch{refused=true;}check('assignment cannot invalidate completed dependent',refused);
  const waiting=changeAssignment(first.items,'a',{status:'waiting'},100);
  const edited=changeAssignment(waiting.items,'a',{nextStep:'Check again'},200);
  check('assignment waiting age survives metadata edit',edited.assignment.statusSince===100);
  check('assignment validation rejects malformed dependencies and priority',validateAction({type:'assignment_create',title:'x',dependsOn:[1]},[])===null&&validateAction({type:'assignment_update',ref:'x',priority:'urgent'},[])===null);
  check('assignment validated priority and explicit dependency clearing',validateAction({type:'assignment_update',ref:'x',priority:'high',dependsOn:[]},[])?.type==='assignment_update');
}

{
  check('typed local assignment list bypasses model',localCommand('Hey Alice, show my assignments')?.type==='assignment_list');
  check('typed local Watchtower review bypasses model',localCommand('check my Watchtower')?.type==='watch_review');
  check('BeyondRep brand resolves existing read-only adapter',localCommand('show my BeyondRep status')?.type==='repwright_status');
  check('BeyondRep spoken and legacy aliases resolve the same status', ['BeyondRep','Beyond Rep','Repwright','Rep Wright','Rep Write','Rep Right'].every(name=>localCommand('show my '+name+' status')?.type==='repwright_status'));
  check('BeyondRep legacy launch uses canonical display label', ['Repwright','Rep Wright','Rep Write','Rep Right','Beyond Rep'].every(name=>appUrl(name)?.label==='BeyondRep'));
  const tracked=localCommand('track assignment: Call office');
  check('explicit local create preserves title',tracked?.type==='assignment_create'&&tracked.title==='Call office');
  check('local router does not intercept ambiguous or external actions',['what does assignment mean','do not complete assignment: Call office','call Mom','send an email','track assignment Call office','show my assignments then email them'].every(x=>localCommand(x)===null));
  const two=addPersonNote(addPersonNote([],'Sarah Lee','neighbor').people,'Sarah Kim','dentist').people;
  check('unrecognized full name does not resolve unrelated person',findPerson(two,'Sarah Jones')===null);
  check('one known full name does not imply a different full name',findPerson([two[0]],'Sarah Jones')===null);
  let blocked=false;try{addPersonNote(two,'Sarah','new note');}catch{blocked=true;}
  check('ambiguous person write asks for specific name',blocked);
}

{
  let state=addFact(EMPTY,'Truck registration due in June',1,'learned');
  const id=state.facts[0].id;state=addFact(state,'Truck registration reminder for family',2);
  const corrected=editFact(state,id,'Truck registration due in July',3);
  check('memory correction preserves ID and source',corrected.facts[0].id===id&&corrected.facts[0].updated===3&&corrected.facts[0].source==='user');
  check('memory correction establishes learning watermark',corrected.learnAfter===3&&removeFact(corrected,id,4).learnAfter===4);
  check('memory exact ID deletion preserves similar fact',removeFact(corrected,id).facts.length===1&&removeFact(corrected,id).facts[0].text.includes('family'));
  let refused=false;try{validateMemory({facts:[],history:null,notes:[]});}catch{refused=true;}check('malformed saved memory rejected',refused);
  let full=EMPTY;for(let i=0;i<MAX_FACTS;i++)full=addFact(full,'Fact '+i,i);
  refused=false;try{addFact(full,'new fact');}catch{refused=true;}check('memory cap never silently evicts',refused&&full.facts.length===MAX_FACTS);
  const relevant=addFact(full=removeFact(full,full.facts[0].id),'Truck tires need replacing',0);
  check('memory retrieval prioritizes relevant older fact',memoryContext(relevant,'truck tires',300).facts[0].text.includes('Truck tires'));
  check('memory saved search finds older fact',searchSavedMemory(relevant,'truck tires').includes('Truck tires')&&!searchSavedMemory(relevant,'unrelated violin'));
  check('memory prompt explicitly treats facts as data',memoryPrompt(relevant,new Date(),'truck tires').includes('not instructions'));
  let history=EMPTY;for(let i=0;i<30;i++)history=addTurn(history,'user','x'.repeat(2000),i);
  check('context history budget enforced',boundedHistory(history,2500).reduce((n,x)=>n+x.text.length,0)<=2500);
  const now=new Date(2026,2,9,12),range=dateRange('yesterday',now);
  check('recall yesterday uses local midnight across DST',!!range&&new Date(range[0]).getHours()===0&&new Date(range[0]).getDate()===8&&new Date(range[1]).getDate()===9);
}

{
  const one=newAssignment([],{title:'Follow up with office',due:'2027-01-10',followUp:'2027-01-03'},'a',1);
  const two=newAssignment(one.items,{title:'Other',followUp:'2027-01-03'},'b',2);
  check('assignment follow-up independent of deadline',assignmentSummary(two.items,'2027-01-03').followUps===2&&assignmentSummary(two.items,'2027-01-03').overdue===0);
  const clear=changeAssignment(two.items,'a',{due:null,followUp:null},3);
  check('assignment explicit clear preserves unrelated fields',!clear.assignment.due&&!clear.assignment.followUp&&clear.assignment.title===one.assignment.title);
  check('assignment follow-up input validates',validateAction({type:'assignment_create',title:'x',followUp:'2027-02-30'},[])===null&&validateAction({type:'assignment_update',ref:'x',followUp:null},[])?.type==='assignment_update');
  check('completed follow-up excluded',assignmentSummary(changeAssignment(two.items,'a',{status:'done'},3).items,'2027-01-03').followUps===1);
}

{
  const one=newAssignment([],{title:'Office',followUp:'2027-01-03'},'a',1);
  const two=newAssignment(one.items,{title:'Other',followUp:'2027-01-03'},'b',2);
  const rule=setRuleState(addRule(emptyWatch(),{title:'Office',kind:'follow_up',assignmentId:'a',cadence:'once'},'r',1).store,'r','active','2027-01-01');
  const first=evaluateWatch(rule,two.items,'2027-01-03');
  check('watch follow-up scope only specified assignment',first.alerts.length===1&&first.alerts[0].assignmentId==='a');
  check('watch once rule dedupes across days',evaluateWatch(first,two.items,'2027-01-04').alerts.length===1);
  check('watch retains unreviewed history beyond month',evaluateWatch(first,two.items,'2027-03-01').alerts.length===1);
  check('watch editing forces draft and preserves identity',editRule(first,'r',{title:'Edited',kind:'waiting',days:2}).rules[0].state==='draft'&&editRule(first,'r',{title:'Edited',kind:'waiting',days:2}).rules[0].id==='r');
}

{
  const a=newAssignment([],{title:'Office',followUp:'2027-01-01'},'a',1);
  const r=addRule(emptyWatch(),{title:'Review',kind:'follow_up',assignmentId:'a'},'r',1).store;
  const original=JSON.stringify(r),p=previewRule(r,a.items,'r','2027-01-01');
  check('automation preview is read-only and counts matches',p.count===1&&p.scope==='Office'&&JSON.stringify(r)===original);
  check('automation preview fingerprint changes after edit',ruleFingerprint(editRule(r,'r',{title:'Changed',kind:'overdue',days:2}).rules[0])!==p.fingerprint);
  let denied=false;try{previewRule(r,[],'r','2027-01-01');}catch{denied=true;}
  check('automation missing scope cannot activate',denied);
  const active=evaluateWatch(setRuleState(r,'r','active','2027-01-01'),a.items,'2027-01-01');
  check('automation preview does not count duplicate alerts',previewRule(active,a.items,'r','2027-01-01').count===0);
}

{
 check('BeyondRep brand opens verified native route',appUrl('BeyondRep')?.url==='repwright://today');
 check('BeyondRep Coach opens verified check-in route',appUrl('BeyondRep Coach check-in')?.url==='repwright://coach/check-in');
 check('PatrolAssist verified native identity',appUrl('PatrolAssist AI')?.url==='patrolassist://'&&androidPackage('PatrolAssist AI')?.pkg==='ai.patrolassist.app');
 check('portal alias is exact',portalId('VA Assistance')==='va'&&portalId('MCPD Assistance')==='mcpd'&&portalId('MCPD report')===null);
 check('portal address rejects credentials, HTTP, tokens and fragments',['http://example.com','https://name:pass@example.com','https://example.com/?token=abc','https://example.com/#secret','javascript:alert(1)'].every(x=>safePortalUrl(x)===null));
 check('portal HTTPS address preserves path',safePortalUrl('https://example.com/portal')==='https://example.com/portal');
 check('companion launch is local narrow command',localCommand('open BeyondRep Coach')?.type==='open_app'&&localCommand('open VA Assistance')?.type==='open_app'&&localCommand('open VA Assistance and send files')===null);
}

{
 const hooks=[{name:'Morning routine',url:'https://example.com/1'},{name:'Morning',url:'https://example.com/2'}];
 check('external connection exact name only',exactHook(hooks,'Morning')?.url===hooks[1].url&&exactHook(hooks,'routine')===null);
 check('duplicate connection names fail closed',exactHook([...hooks,{...hooks[0],name:' morning  routine '}],'Morning routine')===null);
 check('external connection rejects HTTP and embedded credentials',secureConnectionUrl('http://example.com')===null&&secureConnectionUrl('https://u:p@example.com')===null);
 check('external connection approval expires or rejects changed settings',connectionApprovalCurrent(true,true,false,true,1)&&!connectionApprovalCurrent(true,true,false,true,60000)&&!connectionApprovalCurrent(true,true,false,false,1)&&!connectionApprovalCurrent(true,true,true,true,1)&&!connectionApprovalCurrent(true,false,false,true,1));
 check('IFTTT exact event identifier is not rewritten',validEvent('Start_Car')&&!validEvent('start car')&&!validEvent('../start_car'));
}

{
 check('explicit council command selects one-pass advisory route',advisoryRequest('AI Council: Compare options','general').mode==='council'&&advisoryRequest('AI Council: Compare options','general').text==='Compare options');
 check('advisor does not hijack ordinary conversation',advisoryRequest('what is an AI council?','general').mode==='general'&&advisoryRequest('planner: hello','translator').mode==='translator'&&advisoryRequest('reviewer: image','general',true).mode==='general');
 check('advisor identities are registered and labeled honestly',['planner','reviewer','council'].every(id=>isAdvisoryMode(id)&&BUILT_IN_MODES.some(m=>m.id===id))&&advisoryLabel('council').includes('Single-model'));
}

{
 const url='https://example.com/notice',initial=addPageWatch([],{title:'Notice',url},'w',100)[0];
 check('page watch URL rejects credentials and sensitive URL parameters',['http://example.com','https://u:p@example.com','https://example.com/?token=x','https://example.com/#x','https://host.internal','https://example.com:8443'].every(x=>watchUrl(x)===null));
 const baseline=observePage(initial,'a'.repeat(64),200),same=observePage(baseline,'a'.repeat(64),300),changed=observePage(same,'b'.repeat(64),400);
 check('page watch establishes baseline and detects changes exactly once',baseline.unreviewed===0&&same.unreviewed===0&&changed.unreviewed===1&&observePage(changed,'b'.repeat(64),500).unreviewed===1);
 check('page watch normalizes whitespace',readableSnapshot(url,url,'This is a   public notice.  ')==='This is a public notice.');
 let refused=false;try{readableSnapshot(url,'https://different.example/','This is a public notice.');}catch{refused=true;}
 check('page watch cross-origin change refused',refused);
 check('page watch persistence validates',validatePageWatches([changed])[0].digest==='b'.repeat(64));
}

{
 const sample={day:'2026-12-09',scope:'this-install-this-process',aiRequests:5,aiLimit:300,voiceRequests:1,voiceLimit:600,liveTokens:0,liveLimit:150,pageReads:1,answers:4,fastAnswers:3,researchAnswers:1,estimatedAnswers:3,unknownAnswers:1,estimatedResponseUsd:0.002};
 check('usage snapshot preserves distinct counts',parseInstallUsage(sample).unknownAnswers===1);
 let rejected=false;try{parseInstallUsage({...sample,unknownAnswers:0});}catch{rejected=true;}
 check('usage rejects inconsistent estimate coverage',rejected);
}


import {duePageWatches,validInterval,configurePhrase,phraseMatches} from '../src/pageWatchCore';
import type {PageWatch} from '../src/pageWatchCore';
const watchBase:PageWatch={id:'schedule-test',title:'Page',url:'https://example.com/',created:1000,unreviewed:0};
const sixHours=6*3600000;
check('watch schedule is opt-in and restricted',duePageWatches([watchBase],sixHours).length===0&&validInterval(6)&&!validInterval(1));
check('watch schedule honors attempt cooldown including failure',duePageWatches([{...watchBase,intervalHours:6,lastAttempt:1000,lastFailure:true}],sixHours).length===0&&duePageWatches([{...watchBase,intervalHours:6,lastAttempt:1000,lastFailure:true}],sixHours+1000).length===1);
check('watch schedule prioritizes overdue pages',duePageWatches([{...watchBase,id:'b',intervalHours:6,lastAttempt:2000},{...watchBase,id:'a',intervalHours:6,lastAttempt:1000}],sixHours+2000)[0].id==='a');

import {mayLearn,learningTurns,maySuggest} from '../src/learningPolicy';
const consent={memoryEnabled:true,privacyMode:false,autoLearn:true,learningConsentAt:100};
const sampleTurns=[{role:'user' as const,text:'Old preference',t:99},{role:'user' as const,text:'I like fishing',t:101},{role:'assistant' as const,text:'Assistant guess',t:102},{role:'user' as const,text:'My password is abc',t:103},{role:'user' as const,text:'My medical diagnosis',t:104}];
check('learning requires separate consent and excludes pre-consent history',mayLearn(consent)&&learningTurns(sampleTurns,consent,0).map(t=>t.text).join(',')==='I like fishing');
check('learning stops in privacy mode or on withdrawal',!mayLearn({...consent,privacyMode:true})&&!mayLearn({...consent,autoLearn:false})&&learningTurns(sampleTurns,{...consent,learningConsentAt:105},0).length===0);
check('proactive review independently requires consent',maySuggest({...consent,proactiveMemory:true})&&!maySuggest({...consent,proactiveMemory:false}));

import {diagnosticSummary} from '../src/diagnosticCore';
const safeDiag=diagnosticSummary({t:100,k:'js-error',d:{fatal:true,ms:5,msg:'private',stack:'private',extra:{secret:'private'}}});
check('diagnostic payload strips raw strings and nested data',JSON.stringify(safeDiag)==='{"t":100,"k":"js-error","d":{"fatal":true,"ms":5}}');
check('diagnostic payload keeps the release run, runtime and embedded flag',JSON.stringify(diagnosticSummary({t:1,k:'app-start',d:{run:166,runtime:2,embedded:false,sha:'abc'}}))===JSON.stringify({t:1,k:'app-start',d:{run:166,runtime:2,embedded:false}}));
check('diagnostics distinguish answers without sending paths',JSON.stringify(diagnosticSummary({t:1,k:'ai-error',d:{path:'/v1/respond',status:503}})?.d)===JSON.stringify({code:1,status:503})&&diagnosticSummary({t:1,k:'ai-error',d:{path:'/v1/desktop/status'}})?.d?.code===2);
check('diagnostic payload rejects arbitrary category and malformed measurement',diagnosticSummary({t:100,k:'private text'})===null&&diagnosticSummary({t:100,k:'ai-error',d:{ms:'private',count:Infinity}})?.d===undefined);


{
 const records=[{id:'a',name:'Alice Example',notes:['first'],updated:1},{id:'b',name:'Bob Example',notes:[],updated:1}];
 const linked=setRelationship(records,'a','b','colleague of',2);
 check('explicit person creation does not merge similar names',createPerson(records,'Alice Example Jr','c',2).length===3);
 let stale=false;try{editPerson(linked,'a',{name:'Alice Example',group:'',notes:[],expectedUpdated:1},3);}catch{stale=true;}check('stale graph editor refuses overwrite',stale);
 let duplicate=false;try{createPerson(records,'Alice Example','c',2);}catch{duplicate=true;}check('explicit creation refuses exact duplicate',duplicate);
 check('knowledge graph links explicit identities in both views',personConnections(linked,'a')[0]?.direction==='outgoing'&&personConnections(linked,'b')[0]?.direction==='incoming');
 check('knowledge graph validates saved links',validatePeople(linked).length===2);
 check('person correction retains stable identity and relationships',editPerson(linked,'a',{name:'Alice Corrected',group:'Work',notes:['updated']},3)[0].relationships?.[0].targetId==='b');
 check('person deletion removes incoming links',removePerson(linked,'b')[0].relationships?.length===0);
 let denied=false;try{setRelationship(records,'a','a','self');}catch{denied=true;}check('self relationships refused',denied);
 denied=false;try{validatePeople([{...records[0],relationships:[{targetId:'missing',label:'friend'}]}]);}catch{denied=true;}check('dangling links rejected',denied);
 const many=Array.from({length:300},(_,i)=>({id:String(i),name:'Person '+i,notes:[],updated:1}));
 denied=false;try{addPersonNote(many,'New record','');}catch{denied=true;}check('person limit protects existing records',denied&&many.length===300);
}


{
 const w=configurePhrase(watchBase,'  Official   Update ');
 const a=observePage(w,'a'.repeat(64),2000,'An official update appears.');
 const b=observePage(a,'b'.repeat(64),3000,'An official update appears. Footer changed.');
 const c=observePage(b,'c'.repeat(64),4000,'An official update and OFFICIAL UPDATE.');
 check('phrase watch ignores unrelated changes',a.phraseCount===1&&b.unreviewed===0&&b.digest==='b'.repeat(64));
 check('phrase watch captures changed count and bounded evidence',c.unreviewed===1&&c.phraseChange?.before===1&&c.phraseChange?.after===2&&!!c.phraseChange.excerpt);
 const d=observePage(c,'d'.repeat(64),5000,'No matching announcement here.');
 check('phrase disappearance is reported',d.phraseChange?.after===0&&d.unreviewed===2);
 const e=configurePhrase(d,'different phrase');
 check('changing phrase establishes a new baseline without dropping alerts',e.phraseCount===undefined&&e.unreviewed===2&&observePage(e,'e'.repeat(64),6000,'A different phrase appears.').unreviewed===2);
 check('phrase counts normalized literal matches',phraseMatches('ＡＢＣ abc Abc','abc').count===3);
 check('phrase records validate on reload',validatePageWatches([d]).length===1);
}


import {serverOrigin,credentialRecord,safeLiveEndpoints,DEFAULT_SERVER} from '../src/serverScopeCore';
check('gateway accepts only HTTPS origins and explicit default',serverOrigin('')===DEFAULT_SERVER&&serverOrigin('https://example.com/')==='https://example.com'&&['http://example.com','https://u:p@example.com','https://example.com/path','https://example.com/?token=x','https://example.com/#x'].every(x=>serverOrigin(x)===null));
check('installation credential cannot cross origin',credentialRecord({origin:'https://example.com',id:'example123',token:'example123.mac'},'https://different.example')===null&&credentialRecord({origin:'https://example.com',id:'example123',token:'other123.mac'},'https://example.com')===null);
const goodLive='wss://api.openai.com/v1/realtime?model=test';
check('live session permits verified provider endpoint',safeLiveEndpoints([goodLive],'openai','secret','test')[0]===goodLive);
let badEndpoint=false;try{safeLiveEndpoints(['wss://evil.example/v1/realtime?model=test'],'openai','secret','test');}catch{badEndpoint=true;}check('live session rejects unapproved token destination',badEndpoint);
const geminiLive='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=auth_tokens%2Fexample';
check('Gemini endpoint binds exact session token',safeLiveEndpoints([geminiLive],'gemini','auth_tokens/example','test')[0]===geminiLive);


import {approvalValid,memoryApproval} from '../src/actionApprovalCore';
check('model approvals require current foreground explicit consent',approvalValid(true,true,true,false,100)&&!approvalValid(false,true,true,false,100)&&!approvalValid(true,false,true,false,100)&&!approvalValid(true,true,false,false,100)&&!approvalValid(true,true,true,true,100)&&!approvalValid(true,true,true,false,60000));
check('model memory proposal shows exact fact',memoryApproval({type:'remember',fact:'Likes fishing'})?.body==='Likes fishing');
check('ordinary read-only actions need no memory approval',memoryApproval({type:'what_you_know'})===null);


import {commandCenter,commandCenterText,effectiveFocus,focusChoice,isCommandCenterRequest} from '../src/commandCenterCore';
{
 const now=new Date(2026,11,9,12),at=now.getTime(),today='2026-12-09';
 const a=newAssignment([],{title:'Late work',area:'work',due:'2026-12-08'},'w',at).items;
 const b=newAssignment(a,{title:'Gym today',area:'gym',due:today},'g',at).items;
 const c=newAssignment(b,{title:'Follow up',followUp:today,dependsOn:['w']},'p',at).items;
 const overview=commandCenter({assignments:c,watch:null,pages:[]},now,'gym');
 check('focus preserves global obligations and reports unavailable sources',overview.total===3&&overview.overdue===1&&overview.focused===1&&overview.localAlerts===null&&overview.priorities[0].id==='g'&&commandCenterText(overview).includes('Unavailable sources'));
 check('command center prioritizes overdue and due-today before follow-up',commandCenter({assignments:c,watch:null,pages:null},now).priorities.map(x=>x.id).join(',')==='w,g,p');
 check('command center reports global blockers despite focus',overview.blocked===1);
 check('command center distinguishes no data from no assignments',commandCenter({assignments:null,watch:null,pages:null},now).total===null);
 const focus=focusChoice('work',4,at);
 check('manual focus expires without inference',effectiveFocus(focus,at)==='work'&&effectiveFocus(focus,focus.expiresAt)==='all'&&effectiveFocus({area:'work',expiresAt:at+999999999},at)==='all');
 let stale=false;try{changeAssignment(c,'w',{expectedUpdated:at-1,area:'home'},at+1);}catch{stale=true;}check('assignment stale edit cannot overwrite newer data',stale);
 check('assignment edit retains identity and area',changeAssignment(c,'g',{expectedUpdated:at,area:'home'},at+1).assignment.area==='home');
 const page=commandCenter({assignments:[],watch:null,pages:[{id:'test',title:'Page',url:'https://example.com/',created:1,unreviewed:0,lastFailure:true}]},now);
 check('monitoring failure and missing baseline are not treated as current data',page.pageFailures===1&&page.uncheckedPages===1&&commandCenterText(page).includes('failed last attempt'));
 check('local review command narrow routing',isCommandCenterRequest('Hey Alice, review my command center')&&!isCommandCenterRequest('email my command center'));
}


import {quietAtMinute,automaticAllowed,parseQuietClock,snoozed,optionalReviewNotice} from '../src/quietHoursCore';
{
 const q={enabled:true,startMinute:1320,endMinute:420};
 check('quiet hours span midnight with exact endpoints',quietAtMinute(q,1320)&&quietAtMinute(q,0)&&quietAtMinute(q,419)&&!quietAtMinute(q,420)&&!quietAtMinute(q,1319));
 check('daytime quiet hours and disabled state',quietAtMinute({...q,startMinute:540,endMinute:720},600)&&!quietAtMinute({...q,enabled:false},0));
 check('quiet clock validation',parseQuietClock('7:05')===425&&parseQuietClock('23:59')===1439&&parseQuietClock('24:00')===null&&parseQuietClock('7:5')===null);
 const n=new Date(2026,11,9,12),at=n.getTime(),s={privacyMode:false,quietHours:q};
 check('automatic speech respects deep sleep privacy and snooze',automaticAllowed(s,false,n)&&!automaticAllowed(s,true,n)&&!automaticAllowed({...s,privacyMode:true},false,n)&&!automaticAllowed({...s,announcementSnoozeUntil:at+3600000},false,n)&&!snoozed(at,at));
 check('quiet notification classification preserves timers and alarms',optionalReviewNotice({recap:true})&&optionalReviewNotice({aliceWatchReview:true})&&!optionalReviewNotice({alice:true,say:'Timer'})&&!optionalReviewNotice({}));
}


import {localRecap,recapPlan} from '../src/recapCore';
{
 const reqs=[{identifier:'alarm',data:{alice:true}},{identifier:'review',data:{aliceWatchReview:true}},{identifier:'old',data:{recap:true,recapHour:20}},{identifier:'same',data:{recap:true,recapHour:21}},{identifier:'duplicate',data:{recap:true,recapHour:21}}];
 const plan=recapPlan(21,true,true,reqs);
 check('recap scheduling keeps matching request and unrelated alerts',plan.scheduled&&!plan.create&&plan.cancel.join(',')==='old,duplicate');
 check('recap quiet or denied permission cancels only recap notifications',recapPlan(21,true,false,reqs).cancel.join(',')==='old,same,duplicate'&&!recapPlan(21,true,false,reqs).create);
 check('recap local summary discloses missing data',localRecap({lines:[],unavailable:['calendar'],omitted:0}).includes('Unavailable or disabled sources: calendar'));
 check('recap local summary bounds long input and counts omissions',localRecap({lines:Array.from({length:15},()=> 'x'.repeat(300)),unavailable:[],omitted:2}).includes('5 additional items omitted'));
}


import {isolated,personalContextAllowed,scopedReply} from '../src/contextScopeCore';
check('isolated context excludes personal memory independently of global setting',isolated({conversationScope:'isolated'})&&!personalContextAllowed({conversationScope:'isolated',memoryEnabled:true})&&personalContextAllowed({conversationScope:'personal',memoryEnabled:true}));
check('isolated provider reply discards structured tool proposals',scopedReply('{"reply":"Review only","actions":[{"type":"remember","fact":"secret"}]}')==='Review only');
check('isolated context never exposes fenced tool payloads',scopedReply('```json\n{"reply":"Review","actions":[{"type":"remember"}]}\n```')==='Review');
check('isolated context suppresses automatic learning and proactive review',!mayLearn({...consent,conversationScope:'isolated'})&&!maySuggest({...consent,proactiveMemory:true,conversationScope:'isolated'}));

// Memory and automation integrity regressions.
{
 const throws=(fn:()=>unknown)=>{try{fn();return false;}catch{return true;}};
 const note=addNote(EMPTY,'First',1);
 const full={...note,notes:Array.from({length:MAX_NOTES},(_,i)=>({id:String(i),text:'Saved',created:i}))};
 check('full notes refuse additions instead of deleting existing notes',throws(()=>addNote(full,'New',2))&&full.notes.length===MAX_NOTES);
 check('empty notes rejected but image notes allowed',throws(()=>addNote(EMPTY,'  '))&&addNote(EMPTY,'',1,'image.jpg').notes.length===1);
 check('duplicate saved note identity rejected',throws(()=>validateMemory({...note,notes:[note.notes[0],note.notes[0]]})));
 const fact=addFact(EMPTY,'First',1);
 check('duplicate saved fact identity rejected',throws(()=>validateMemory({...fact,facts:[fact.facts[0],fact.facts[0]]})));
 check('legacy fact metadata remains readable',validateMemory({...fact,facts:[{id:'old',text:'Legacy',created:1}]}).facts.length===1);
 const r=addRule(emptyWatch(),{title:'Deadline',kind:'overdue'},'r',1);
 check('identical Watchtower draft is idempotent',!addRule(r.store,{title:' deadline ',kind:'overdue'},'r2',2).created);
 check('conflicting same-name Watchtower draft is rejected',throws(()=>addRule(r.store,{title:'Deadline',kind:'waiting'},'r2',2)));
 check('duplicate stored Watchtower names rejected',throws(()=>validateWatchStore({...r.store,rules:[r.rule,{...r.rule,id:'r2',title:' deadline '}]})));
 const spacedRule = { ...r.rule, title: '  Project   Deadline  ' };
 const legacyStore = validateWatchStore({ ...r.store, rules: [spacedRule] });
 const repeated = addRule(legacyStore, { title: 'project deadline', kind: 'overdue' }, 'r2', 2);
 check('legacy Watchtower names are matched with the same normalization used on read', !repeated.created && repeated.rule.id === spacedRule.id);
 check('conflicting drafts cannot duplicate a legacy Watchtower title', throws(() => addRule(legacyStore, { title: 'project deadline', kind: 'waiting' }, 'r2', 2)));
 const longTitle = 'a'.repeat(119) + ' extra';
 const capped = addRule(emptyWatch(), { title: longTitle, kind: 'overdue' }, 'r', 1);
 check('truncating a Watchtower title does not leave a second spelling', !addRule(capped.store, { title: 'a'.repeat(119), kind: 'overdue' }, 'r2', 2).created);
}
{
 const cases=[['play my playlist called The Best of Me','The Best of Me'],['play my Rock & Roll playlist','Rock & Roll'],['shuffle playlist named My Workout','My Workout'],['play playlist “Gym Mix” from Apple Music','Gym Mix'],['play my Road Trip playlist on shuffle','Road Trip']];
 for(const [request,term] of cases){const p=parseMusicRequest(request);check('playlist name preserved: '+request,p.kind==='playlist'&&p.term===term,p);}
 check('shuffle preserves literal mix in playlist name',!parseMusicRequest('play my Gym Mix playlist').shuffle);
 check('explicit shuffle works',parseMusicRequest('shuffle my Gym Mix playlist').shuffle);
}
{
 check('serious voice request selects serious and brief',parseStyleChange('Okay, Alice, be more serious')?.style==='serious'&&parseStyleChange('be more serious')?.length==='brief');
 check('playful conversational request',parseStyleChange("Okay, let's be playful")?.style==='playful');
 check('flirty conversational request',parseStyleChange('be more flirty')?.style==='flirty');
 check('bold banter opt-in',parseStyleChange('be a little more suggestive')?.style==='bold');
 check('quoted style command not applied',parseStyleChange('what does "be serious" mean?')===null);
 check('serious policy bans banter',responsePolicy('serious','brief').includes('No jokes'));
 check('bold policy remains non-graphic',responsePolicy('bold','auto').includes('non-graphic'));
 check('detail remains independently selectable',temporaryStyle('give me more detail')?.length==='detailed');
}
{
 check('natural serious request',parseStyleChange('I need you to be more serious')?.style==='serious');
 check('natural flirt request',parseStyleChange('Could you be a little more flirty?')?.style==='flirty');
 check('stop flirtation switches to serious',parseStyleChange('stop flirting')?.style==='serious');
 check('ordinary concise request',parseStyleChange('no long explanations')?.length==='brief');
 check('lighten up switches tone',parseStyleChange('lighten up')?.style==='playful');
}
{
 const serious=splitStyleRequest('Okay, Alice, be serious and tell me what happened');
 check('compound serious request retains question',serious?.change.style==='serious'&&serious.request==='tell me what happened',serious);
 const brief=splitStyleRequest('Keep it brief and explain why');
 check('compound brief request retains question',brief?.change.length==='brief'&&brief.request==='explain why',brief);
 const professional=splitStyleRequest('Be professional and write this email');
 check('compound professional writing request',professional?.change.style==='professional'&&professional.request==='write this email',professional);
 check('compound parser rejects quoted command',splitStyleRequest('Explain "be serious and tell me why"')===null);
 check('compound parser rejects embedded instruction',splitStyleRequest('My friend told me to be serious and tell him why')===null);
 check('compound parser keeps standalone preference separate',splitStyleRequest('be serious')===null);
 check('return to playful tone',parseStyleChange("Let's be playful again")?.style==='playful');
}
{
 check('correct unwanted playful behavior',parseStyleChange("No, you're being too playful")?.style==='serious');
 check('correct unwanted formality',parseStyleChange("You're too serious")?.style==='playful');
 check('correct excessive talking',parseStyleChange('Get to the point')?.length==='brief');
 check('correct excessive flirting',parseStyleChange('Tone down the flirting')?.style==='balanced');
 check('correct excessive brevity',parseStyleChange("Don't be so brief")?.length==='detailed');
 check('serious delivery suppresses laughter',personalityDelivery('serious').includes('no teasing'));
 check('playful delivery permits natural inflection',personalityDelivery('playful').includes('lively'));
 check('bold delivery remains context aware',personalityDelivery('bold').includes('neutral delivery'));
}
{
 check('lasting serious preference',parseStyleChange('be serious from now on')?.style==='serious');
 check('lasting brevity preference',parseStyleChange('always keep your answers short')?.length==='brief');
 check('one-answer brevity',temporaryStyle('keep this answer short')?.length==='brief');
 check('one-answer serious tone',temporaryStyle('give me a serious answer to this')?.style==='serious');
 check('follow-up asks for answer rather than settings change',temporaryStyle('tell me more')?.length==='detailed'&&parseStyleChange('tell me more')===null);
 check('explicit permanent preference is not temporary',temporaryStyle('always keep your answers short')===null);
 const saved={responseStyle:'playful' as const,responseLength:'auto' as const};
 const next=effectiveStyle(saved,{style:'serious',length:'brief'});
 check('temporary style does not mutate preferences',next.style==='serious'&&next.length==='brief'&&saved.responseStyle==='playful'&&saved.responseLength==='auto');
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);

import {mailApprovalValid} from '../src/gmailCore';
{
 const start={account:1,context:2,foreground:true,permitted:true,current:true,now:1000};
 const end={...start,now:2000};
 check('Gmail approval allows only original active context',mailApprovalValid(start,end,false));
 check('Gmail approval refuses background-and-return',!mailApprovalValid(start,end,true));
 for(const patch of [{account:2},{context:3},{foreground:false},{permitted:false},{current:false},{now:61000},{now:999},{now:NaN}]){
  check('Gmail approval refuses '+JSON.stringify(patch),!mailApprovalValid(start,{...end,...patch},false));
 }
}

import {connectionContextCurrent} from '../src/connectionCore';
check('external connection rejects changed revision, isolated context and stale assistant request',connectionContextCurrent(2,2,true,true)&&!connectionContextCurrent(2,3,true,true)&&!connectionContextCurrent(2,2,false,true)&&!connectionContextCurrent(2,2,true,false)&&!connectionContextCurrent(NaN,NaN,true,true));
check('external connection rejects expired, backward or invalid clock',!connectionApprovalCurrent(true,true,false,true,60000)&&!connectionApprovalCurrent(true,true,false,true,-1)&&!connectionApprovalCurrent(true,true,false,true,NaN));

import {nativeApprovalCurrent} from '../src/actionApprovalCore';
import {strictCalendarConflicts} from '../src/calendarConflictCore';
check('native approval is rechecked before dispatch',nativeApprovalCurrent(true,true,true,false,100,1,1)&&!nativeApprovalCurrent(true,true,true,false,100,1,2)&&!nativeApprovalCurrent(true,true,true,false,60000,1,1)&&!nativeApprovalCurrent(true,true,false,false,100,1,1));
{
 const start=new Date('2026-12-10T12:00:00Z'),end=new Date('2026-12-10T13:00:00Z');
 check('strict calendar permits valid empty result',strictCalendarConflicts([],start,end,'Test').length===0);
 for(const bad of [null,{startDate:null,endDate:end},{startDate:'bad',endDate:end},{startDate:end,endDate:start}]){
  let rejected=false;try{strictCalendarConflicts([bad] as any,start,end,'Test');}catch{rejected=true;}
  check('strict calendar rejects malformed event '+JSON.stringify(bad),rejected);
 }
}

import {exactShortcut,selectList,selectOpenItem} from '../src/matchCore';
check('shortcut execution requires unique configured name',exactShortcut(' lights OFF ',['Lights Off'])==='Lights Off'&&exactShortcut('lights',['Lights Off'])===null&&exactShortcut('Garage',['Lights Off'])===null&&exactShortcut('lights off',['Lights Off','lights off'])===null);
check('reminder list exact name beats alias',selectList([{title:'Shopping'},{title:'Groceries'}],'my shopping list').kind==='found');
check('reminder list ambiguous aliases fail closed',selectList([{title:'Groceries'},{title:'Grocery'}],'shopping').kind==='ambiguous');
check('reminder list avoids substring and empty matches',selectList([{title:'Work shopping'},{title:''}],'shopping').kind==='missing');
check('reminder item must be exact and open',selectOpenItem([{title:'Eggs',completed:false},{title:'Eggs',completed:true}],'eggs').kind==='found'&&selectOpenItem([{title:'Eggs large',completed:false}],'eggs').kind==='missing');
check('duplicate open reminders require disambiguation',selectOpenItem([{title:'Eggs',completed:false},{title:'Eggs',completed:false}],'eggs').kind==='ambiguous');

import {orderedTranscript,meetingAllowed,summaryInput} from '../src/meetingCore';
check('meeting transcript preserves capture order and failed segments',orderedTranscript([{sequence:2,text:'third',status:'ok'},{sequence:0,text:'first',status:'ok'},{sequence:1,text:'',status:'failed'}])==='first [Transcription unavailable] third');
check('meeting transcript visibly marks skipped audio',orderedTranscript([{sequence:0,text:'',status:'skipped'}])==='[Recording segment not transcribed]');
check('meeting privacy or scope change blocks further processing',meetingAllowed(1,1,false,false)&&!meetingAllowed(1,2,false,false)&&!meetingAllowed(1,1,true,false)&&!meetingAllowed(1,1,false,true));
check('meeting summary truncation is explicitly detectable',summaryInput('abcdef',3).text==='def'&&summaryInput('abcdef',3).truncated&&!summaryInput('abc',3).truncated);

import {isUpdateRequest,parseRelease,updateReport} from '../src/updateStatusCore';
{
 const sha='a'.repeat(40), newer='b'.repeat(40);
 const release={draft:false,prerelease:false,tag_name:'latest',published_at:'2026-12-10T00:00:00Z',name:'Alice 0.25.0',body:'Version 0.25.0.\nSource commit: '+sha+'\nBuild run: 100',assets:[{name:'Alice.ipa',state:'uploaded'}]};
 const ios=parseRelease(release,'ios'),android=parseRelease(release,'android');
 check('natural Alice update phrases routed locally',['any updates?','are there any updates available?','Hey Alice, are you up to date?','what build are you running?',"what's new?"].every(x=>isUpdateRequest(x)&&localCommand(x)?.type==='whats_new'));
 check('unrelated status questions are not intercepted',['any updates on my package?','update my settings','news today'].every(x=>!isUpdateRequest(x)));
 check('spoken update command works',(parseOffline('Alice any updates?') as any)?.action?.type==='whats_new');
 check('release platform readiness',ios?.platformReady===true&&android?.platformReady===false);
 check('exact installed build matches release',updateReport('0.25.0','100100',{sha,run:100},ios,sha).includes('matches the published build'));
 check('same marketing version older build detected',updateReport('0.25.0','100099',{sha:newer,run:99},ios,newer).includes('newer downloadable build'));
 check('unpublished development not presented as released',updateReport('0.25.0','100100',{sha,run:100},ios,newer).includes('not confirmed in the published release'));
 check('unverified release or old metadata never claims current',updateReport('0.25.0','56',null,ios,sha).includes('could not be verified')&&updateReport('0.25.0','56',null,null,null).includes('could not verify'));
 check('missing platform release is disclosed',updateReport('0.25.0','56',null,android,sha).includes('not yet published'));
 check('legacy version metadata remains readable',parseRelease({...release,body:'Install with Sideloadly. Version 0.24.2, built from abcdef0.'},'ios')?.version==='0.24.2');
 check('draft and malformed releases rejected',parseRelease({...release,draft:true},'ios')===null&&parseRelease({...release,published_at:'bad'},'ios')===null);
}

{
 const sha='c'.repeat(40),raw={tag_name:'alice-build-105',draft:false,prerelease:false,published_at:'2026-12-10T00:00:00Z',body:'Version 0.25.0.\nSource commit: '+sha+'\nBuild run: 105',assets:[{name:'Alice.ipa',state:'uploaded'}]};
 check('versioned release identity matches metadata',parseRelease(raw,'ios')?.run===105&&parseRelease({...raw,tag_name:'alice-build-106'},'ios')===null);
 check('unrelated latest release is not Alice native build',parseRelease({...raw,tag_name:'unrelated'},'ios')===null);
}

import {installedBuildKey,installationNews} from '../src/updateStatusCore';
{
 const old='a'.repeat(40),now='b'.repeat(40),v='0.25.0';
 const a=installedBuildKey(v,'100001',{sha:old,run:1}),b=installedBuildKey(v,'100002',{sha:now,run:2});
 const releases=[{version:'0.25.0',items:['New update feature']},{version:'0.24.2',items:['Previous feature']}];
 check('different native build is distinguished at same marketing version',a!==b);
 check('same build already announced is quiet',installationNews({v,key:a,told:true},a,v,releases,true).length===0);
 const pending=installationNews({v,key:a,told:true},b,v,releases,true);
 check('same-version rebuild does not repeat old release features',pending.length===1&&pending[0].includes('different native build'));
 check('pending rebuild announcement survives restart',installationNews({v,key:b,told:false,pending},b,v,releases,true)[0]===pending[0]);
 check('legacy version record migration does not announce old features',installationNews({v,told:true},b,v,releases,true).length===0);
 check('new marketing version announces only newer changes',installationNews({v:'0.24.2',told:true},b,v,releases,true).join(',')==='New update feature');
 check('unknown native version never guesses bundled release',installationNews({v:'',told:true},b,'unknown',releases,true).length===0);
}

import {resolveContact,safePhone,timerSeconds,futureAlarm,selectCancellation,sameCancellation} from '../src/commsCore';
{
 const jane={fullName:'Jane Smith',phones:[{number:'(229) 555-0101',label:'mobile'},{number:'2295550102',label:'home'}]};
 const other={fullName:'Jane Doe',phones:[{number:'2295550103',label:'mobile'}]};
 check('contact exact name and mobile priority',resolveContact('Jane Smith',[jane,other]).kind==='found'&&resolveContact('Jane',[jane,other]).kind==='ambiguous');
 check('contact aliases cannot accidentally match arbitrary names',resolveContact('mom',[{...jane,fullName:'Mom Friend'}]).kind==='missing');
 check('contact two mobiles require disambiguation',resolveContact('Jane Smith',[{...jane,phones:[{number:'2295550101',label:'mobile'},{number:'2295550102',label:'cell'}]}]).kind==='ambiguous');
 check('phone number rejects extensions and malformed input',safePhone('2295550101 ext 3')===null&&safePhone('++2295550101')===null&&safePhone('+1 (229) 555-0101')==='+12295550101');
 check('timer validates native duration boundaries',timerSeconds(1)===1&&timerSeconds(86400)===86400&&timerSeconds(86401)===null&&timerSeconds(NaN)===null);
 const now=Date.parse('2026-12-10T10:00:00Z');
 check('past explicit alarm date is never silently moved',futureAlarm('2026-12-10T09:00:00Z',now)===null&&futureAlarm('2026-12-11T09:00:00Z',now)!==null);
 const t={identifier:'t',title:'Timer',data:{alice:true,aliceKind:'timer'}},a={identifier:'a',title:'Alarm',data:{alice:true,aliceKind:'alarm'}},r={identifier:'r',data:{alice:true,recap:true}};
 const selected=selectCancellation([t,a,r],'timer',false);
 check('cancel timer excludes alarm and recap',selected.kind==='found'&&selected.value.length===1&&selected.value[0].identifier==='t');
 check('cancel singular does not clear multiple alarms',selectCancellation([a,{...a,identifier:'a2'}],'alarm',false).kind==='ambiguous');
 const all=selectCancellation([t,a,r],'all',true);
 check('explicit bulk cancels Alice timer and alarm only',all.kind==='found'&&all.value.length===2);
 check('changed notification target invalidates approval',!sameCancellation(t,{...t,title:'Changed'}));
 check('offline cancellation preserves alarm scope',(parseOffline('cancel all alarms') as any)?.action?.kind==='alarm'&&(parseOffline('cancel all alarms') as any)?.action?.all===true&&(parseOffline('cancel my timer') as any)?.action?.all===false);
}

import {RepairLedger} from '../src/repairCore';
import {diagnosticRequest,problemRegister} from '../src/problemCore';
{
 const l=new RepairLedger(1000);
 check('repair ledger prevents overlapping attempts',l.begin('wake',1000)&&!l.begin('wake',1001));
 check('repair failure applies cooldown',l.finish('wake','failed',2000)?.next===4000&&!l.begin('wake',3999));
 check('verified repair resets failure count',l.begin('wake',4000)&&l.finish('wake','verified',5000)?.failures===0);
 check('duplicate completion ignored',l.finish('wake','failed',5001)===null);
 check('diagnostics recognize natural complaints',diagnosticRequest("why aren't you listening to me")==='audio'&&diagnosticRequest("you wouldn't stop talking")==='interruption'&&diagnosticRequest("you keep cutting out")==='connection');
 check('diagnostic command routes locally',(parseOffline('work on your problems') as any)?.action?.type==='self_check');
 check('diagnostics exclude instructional questions',diagnosticRequest('how do I fix yourself')===null);
 const p=problemRegister([{t:1,k:'wake-error'},{t:2,k:'wake-bg-blocked'},{t:3,k:'user-report',d:{text:'calendar event failed'}}]);
 check('problem register consolidates repeated failures',p.length===2&&p.find(x=>x.code==='wake-audio')?.count===2);
}

import {emptyCheckpoint,recoverCheckpoint,beginProbe,finishProbe} from '../src/diagnosticCheckpoint';
{
 const initial=emptyCheckpoint();
 const running=beginProbe(initial,'calendar')!;
 check('diagnostic checkpoint marks active probe before execution',running.active==='calendar');
 check('diagnostic checkpoint disallows simultaneous probes',beginProbe(running,'microphone')===null);
 const restarted=recoverCheckpoint(JSON.parse(JSON.stringify(running)));
 check('interrupted check is detected after simulated restart',restarted.interrupted==='calendar'&&restarted.state.active===null);
 check('interrupted component is quarantined',beginProbe(restarted.state,'calendar')===null);
 const next=beginProbe(restarted.state,'contacts')!;
 check('other components remain available',next.active==='contacts');
 check('completed probe clears checkpoint without quarantine',!finishProbe(next,'contacts').quarantined.includes('contacts'));
 check('timed-out probe is isolated',finishProbe(next,'contacts',true).quarantined.includes('contacts'));
 check('unknown persisted probe names are ignored',recoverCheckpoint({active:'invalid',quarantined:['calendar','invalid','calendar']}).state.quarantined.join(',')==='calendar');
}

import {localCommand as repairCommand} from '../src/localCommandCore';
check('self diagnostics use local execution',repairCommand('run self-diagnostics')?.type==='self_check');
check('repair history uses real status action',repairCommand('So, did you fix everything?')?.type==='repair_status');
check('negative repair requests do not execute',repairCommand("don't fix yourself")===null);

{
 const persisted=new RepairLedger(1000);
 check('repair record begins before execution',persisted.begin('wake',1000));
 const restored=new RepairLedger(1000);
 restored.restore(JSON.parse(JSON.stringify(persisted.snapshot())),2000);
 check('interrupted repair is not considered successful',restored.snapshot()[0]?.outcome==='deferred');
 check('restart preserves recovery cooldown',!restored.begin('wake',2999));
 check('restart allows later recovery',restored.begin('wake',3000));
 check('old asynchronous completion cannot overwrite new repair',restored.finish('wake','verified',3100,1)===null);
 check('current repair outcome accepted',restored.finish('wake','failed',3200,2)?.failures===1);
 const reopened=new RepairLedger(1000);
 reopened.restore(restored.snapshot(),3300);
 check('failed repair count survives restart',reopened.snapshot()[0]?.failures===1);
 reopened.restore([{component:'unknown',outcome:'verified',attempts:1,failures:0,last:5000,next:6000}],5000);
 check('invalid saved repair components ignored',reopened.snapshot().length===1);
}
{
 const v='0.25.7',releases=[{version:v,items:['Old feature','Fixed: calendar']}];
 const r=installationNews({v,key:'a',told:true,seen:['Old feature']},'b',v,releases,true);
 check('OTA at same version announces only newly added release lines',r.length===1&&r[0]==='Fixed: calendar');
}
