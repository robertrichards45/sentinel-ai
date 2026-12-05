import { Buffer } from 'buffer';
import { GLASSES, glassesInfo } from '../src/glasses/catalog';
import { markdownToDocx, sheetsToXlsx, slidesToPptx } from '../src/officeCore';
import { parseDocReply, parseSheetsReply, parseSlidesReply } from '../src/makeFileCore';
import { recall, dateRange } from '../src/recallCore';
import { appUrl, androidPackage } from '../src/appsCore';
import { isWide, splitWidths, isCoverShape, isFoldModel } from '../src/layoutCore';
import { openaiTools, openaiVoice } from '../src/liveCore';
import { entryFromUrl } from '../src/entryCore';
import { resolveSpan, allDaySpan, describeSpan, parseWhen, titleScore, rankMatches, editedTimes } from '../src/calendarCore';
import { parseScan, timesFor, sameEvent, toICS, canSave, needsReview, isPink } from '../src/scanCalendarCore';
import { parseNotes, buildLines, transcriptForAI, toMarkdown, searchNotes, modeFromWords, locate, fmtTime, recordedSec } from '../src/notesCore';
import { planOrder, storeLink } from '../src/shopCore';
import { parseForesight } from '../src/foresightCore';
import { parseMusicRequest } from '../src/musicCore';
import { gmailText, buildRaw, describeList } from '../src/gmailCore';
import { NoiseGate, saysNoMemory, looksSpanish } from '../src/liveCore';
import { writeFileSync, mkdirSync } from 'fs';
import { routeState, describeDevices, routeChange, classify } from '../src/deviceRouteCore';
import { choosePictureSize } from '../src/vision';
import { clashes, describeOverlaps, sameTitle } from '../src/calendarCore';
import * as mc from '../src/memoryCore';
import { pickHints, hintsPrompt } from '../src/proactiveCore';
import { zipSync, strToU8, zlibSync } from 'fflate';
import { xlsxText, docxText, pdfText, timeHint, searchIndex, describeHit, difference, concepts, datesIn } from '../src/fileSearchCore';
import { parsePhotoFiling } from '../src/photoCore';
import { addPersonNote, findPerson, describePerson } from '../src/peopleCore';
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
import { addFact, forget, addTurn, memoryPrompt, EMPTY, MAX_HISTORY } from '../src/memoryCore';
import { BUILT_IN_MODES, importModes } from '../src/modes';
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
check('long duration is kept, not silently cut to 1 hour', (validateAction({ type: 'event', title: 'x', start: '2026-12-01T10:00:00Z', durationMin: 2880 }, modes) as any).durationMin === 2880);
check('all-day range validated', JSON.stringify(validateAction({ type: 'event', title: 'Trip', allDay: true, startDate: '2026-12-11', endDate: '2026-12-13' }, modes)) === JSON.stringify({ type: 'event', title: 'Trip', allDay: true, startDate: '2026-12-11', endDate: '2026-12-13' }));
check('edit_event needs a target', validateAction({ type: 'edit_event', newTime: '15:00' }, modes) === null && (validateAction({ type: 'edit_event', query: 'dentist', newDate: '2026-12-10', newTime: '3:00' }, modes) as any).newTime === '03:00');
check('navigate defaults to walking', (validateAction({ type: 'navigate', destination: 'Union Station', mode: 'teleport' }, modes) as any).mode === 'walking');

// ---- memory ----
let m = addFact(EMPTY, 'My truck is a 2019 F-150');
m = addFact(m, 'my truck is a 2019  f-150'); // duplicate (case/space)
check('duplicate facts ignored', m.facts.length === 1);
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
  check('music my songs = library', parseMusicRequest('play my songs').kind === 'library' && parseMusicRequest('shuffle my music').kind === 'library');
  check('music liked songs = favorites', parseMusicRequest('play my Liked Songs').kind === 'favorites' && parseMusicRequest('play my favorites').kind === 'favorites');
  check('music workout playlist unchanged', parseMusicRequest('play my workout playlist').kind === 'playlist');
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
  check('gmail list spoken', describeList([{ id: '1', threadId: 't', from: '"Kylee" <k@x.com>', subject: 'Saturday', date: '', snippet: '', messageId: '', unread: true }], true).startsWith('You have 1 new email: 1, from Kylee: Saturday'));
  check('email_send needs body', validateAction({ type: 'email_send', to: 'Kylee' }, modes) === null);
}

// --- 0.20: folding phones and Android ---
{
  check('iPhone 17 portrait is not wide', !isWide(402, 874));
  check('Pro Max portrait is not wide', !isWide(440, 956));
  check('iPhone Duo cover screen is not wide', !isWide(466, 678));
  check('iPhone Duo inner screen is wide', isWide(626, 890));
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

// --- one-tap entries ---
check('entry urls', entryFromUrl('alice://talk') === 'talk' && entryFromUrl('alice://scan') === 'scan' && entryFromUrl('alice://note') === 'note'
  && entryFromUrl('alice://meeting') === 'meeting' && entryFromUrl('alice://meeting/stop') === 'meeting-stop' && entryFromUrl('alice://read?x') === null && entryFromUrl('https://x') === null);

// --- Take Notes ---
{
  const segs = [{ file: 'a', offsetSec: 0, durSec: 30, text: 'Robert will send the updated roster by Tuesday. We still need somebody to cover Friday night.' },
                { file: 'b', offsetSec: 30, durSec: 30, text: 'Next item is the budget.' }];
  const lines = buildLines(segs);
  check('notes: sentences split with times', lines.length === 3 && lines[0].t === 0 && lines[1].t > 10 && lines[1].t < 30 && lines[2].t === 30, JSON.stringify(lines));
  check('notes: AI transcript has times', transcriptForAI(lines).startsWith('[0:00] Robert'));
  check('notes: recorded length', recordedSec({ segments: segs } as any) === 60);
  check('notes: locate piece', locate(segs as any, 45).index === 1 && locate(segs as any, 45).within === 15 && locate(segs as any, 5).index === 0);
  check('notes: fmtTime', fmtTime(65) === '1:05' && fmtTime(3725) === '1:02:05');
  const ai = '```json\n{"title":"Roster","summary":"Roster and coverage.","keyPoints":[],"decisions":["None"],"suggestions":[],"actionItems":[{"task":"Send the updated roster","owner":"Robert","dueText":"by Tuesday","dueISO":null,"at":"0:00"},{"task":"Find Friday cover","owner":"null","dueText":null,"dueISO":"2026-12-11","at":"0:12"}],"openQuestions":["Who will cover Friday night?"],"unclear":[]}\n```';
  const n = parseNotes(ai, 'meeting')!;
  check('notes: parse action items', n.actionItems!.length === 2 && n.actionItems![0].owner === 'Robert' && n.actionItems![0].dueText === 'by Tuesday' && n.actionItems![0].dueISO === undefined && n.actionItems![0].t === 0, JSON.stringify(n.actionItems));
  check('notes: null owner stays blank', n.actionItems![1].owner === undefined && n.actionItems![1].dueISO === '2026-12-11' && n.actionItems![1].t === 12);
  check('notes: "None" dropped', n.decisions!.length === 0 && n.openQuestions![0].startsWith('Who will cover'));
  check('notes: quick parse', parseNotes('{"title":"Groceries","cleaned":"Buy milk."}', 'quick')?.cleaned === 'Buy milk.' && parseNotes('nope', 'quick') === null);
  const sess: any = { id: 'x', mode: 'meeting', title: 'Roster', started: Date.now(), status: 'ready', input: 'iPhone microphone', segments: segs, lines, notes: n, events: [] };
  const md = toMarkdown(sess);
  check('notes: markdown', md.includes('# Roster') && md.includes('- [ ] Send the updated roster (owner: Robert) (due: by Tuesday) [0:00]') && md.includes('## Transcript'));
  const found = searchNotes([sess], 'friday night');
  check('notes: search finds line', found.length === 1 && found[0].t !== undefined && /Friday/.test(found[0].snippet ?? ''));
  check('notes: search misses', searchNotes([sess], 'zebra').length === 0);
  check('notes: mode words', modeFromWords('take a quick note') === 'quick' && modeFromWords('start taking notes') === 'meeting');
}

// --- Scan to Calendar ---
{
  const ai = 'Here you go: {"kind":"roster","rows":["Robert","Kylee"],"text":"...","events":[' +
    '{"title":"Shift","date":"2026-12-08","dateText":"Mon 12/8","start":"7:00","end":"15:00","row":"Robert","source":"Robert 7-3","issues":[]},' +
    '{"title":"Shift","date":"2026-12-09","start":"23:00","end":"07:00","row":"Kylee","issues":[]},' +
    '{"title":"Dentist","date":null,"dateText":"3/4","start":"10:30","issues":["ambiguous date"]},' +
    '{"title":"Game","date":"2026-12-12","start":null,"timeZone":"America/Chicago","issues":[]},' +
    '{"title":"Call","date":"2026-12-10","start":"14:00","timeZone":"America/Chicago","issues":[]}]}';
  const r = parseScan(ai)!;
  check('scan: roster read', r.kind === 'roster' && r.rows.length === 2 && r.events.length === 5);
  check('scan: times normalized', r.events[0].start === '07:00' && r.events[0].durationMin === 480 && r.events[1].durationMin === 480, JSON.stringify(r.events[1]));
  check('scan: missing date flagged', !canSave(r.events[2]) && needsReview(r.events[2]) && r.events[2].issues.includes('ambiguous date'));
  check('scan: missing time flagged', r.events[3].issues.some((x) => /time/.test(x)) && !canSave(r.events[3]));
  const t = timesFor(r.events[0])!;
  check('scan: local times', t.start.getHours() === 7 && (t.end.getTime() - t.start.getTime()) === 8 * 3600_000);
  const cz = timesFor(r.events[4])!;
  check('scan: printed time zone wins', cz.start.toISOString() === '2026-12-10T20:00:00.000Z', cz.start.toISOString());
  check('scan: overnight shift', timesFor(r.events[1])!.end.getDate() === 10);
  check('scan: all-day', timesFor({ ...r.events[3], allDay: true })!.allDay === true);
  check('scan: duplicates', sameEvent({ title: 'Shift!', start: t.start }, { title: 'shift', start: new Date(t.start.getTime() + 60000) }) && !sameEvent({ title: 'Shift', start: t.start }, { title: 'Shift', start: new Date(t.start.getTime() + 600000) }));
  const ics = toICS([r.events[0], r.events[2]]);
  check('scan: ics', ics.startsWith('BEGIN:VCALENDAR') && ics.includes('SUMMARY:Shift') && !ics.includes('Dentist') && ics.trim().endsWith('END:VCALENDAR'));
  check('scan: junk', parseScan('no json') === null);
  check('scan: pink', isPink('#FF2D92') && !isPink('#1BADF8') && !isPink('#FF9500'));
}

// --- calendar: multi-day, all-day, search, edit (run with TZ=America/New_York for the DST cases) ---
{
  const conf = resolveSpan({ start: '2026-12-11T14:00', end: '2026-12-13T12:00' }, 'ios') as any;
  check('cal: conference exact times', conf.start.getHours() === 14 && conf.end.getDate() === 13 && conf.end.getHours() === 12 && !conf.allDay, JSON.stringify(conf));
  check('cal: describe multi-day', describeSpan(conf) === 'Friday, December 11 at 2:00 PM until Sunday, December 13 at 12:00 PM', describeSpan(conf));
  const tripI = resolveSpan({ allDay: true, startDate: '2026-12-11', endDate: '2026-12-13' }, 'ios') as any;
  check('cal: all-day iPhone spans Fri..Sun', tripI.allDay && tripI.start.getDate() === 11 && tripI.start.getHours() === 0 && tripI.end.getDate() === 13 && tripI.end.getHours() === 23);
  check('cal: all-day readback', describeSpan(tripI) === 'Friday, December 11 through Sunday, December 13 (all day)', describeSpan(tripI));
  const tripA = resolveSpan({ allDay: true, startDate: '2026-12-11', endDate: '2026-12-13' }, 'android') as any;
  check('cal: all-day Android UTC exclusive end', tripA.timeZone === 'UTC' && tripA.start.toISOString() === '2026-12-11T00:00:00.000Z' && tripA.end.toISOString() === '2026-12-14T00:00:00.000Z');
  check('cal: all-day Android readback', describeSpan(tripA) === 'Friday, December 11 through Sunday, December 13 (all day)', describeSpan(tripA));
  check('cal: one all-day day', describeSpan(allDaySpan('2026-12-25', undefined, 'ios')!) === 'Friday, December 25 (all day)');
  const short = resolveSpan({ start: '2026-12-11T09:00' }, 'ios') as any;
  check('cal: short default 1h', short.end.getTime() - short.start.getTime() === 3600000);
  const long = resolveSpan({ start: '2026-12-11T09:00', durationMin: 2880 }, 'ios') as any;
  check('cal: 48h no longer becomes 1h', long.end.getDate() === 13 && long.end.getHours() === 9);
  // DST (US): clocks go back Nov 1 2026 at 2 AM. A 3-day stay keeps its wall-clock end.
  const dst = resolveSpan({ start: '2026-10-31T15:00', end: '2026-11-02T11:00' }, 'ios') as any;
  check('cal: DST exact wall times', dst.start.getHours() === 15 && dst.end.getHours() === 11 && dst.end.getDate() === 2);
  const dstDays = resolveSpan({ start: '2026-10-31T15:00', durationMin: 2 * 1440 }, 'ios') as any;
  check('cal: DST whole-day durations keep the clock time', dstDays.end.getHours() === 15 && dstDays.end.getDate() === 2, dstDays.end.toString());
  const dstAll = allDaySpan('2026-10-31', '2026-11-02', 'ios')!;
  check('cal: DST all-day', dstAll.start.getHours() === 0 && dstAll.end.getDate() === 2 && dstAll.end.getHours() === 23);
  check('cal: end before start rejected', 'error' in (resolveSpan({ start: '2026-12-11T14:00', end: '2026-12-11T13:00' }, 'ios') as any));
  check('cal: offset honored', parseWhen('2026-12-11T14:00:00Z')!.toISOString() === '2026-12-11T14:00:00.000Z' && parseWhen('2026-02-30T10:00') === null);
  // search
  check('cal: partial title', titleScore('Dr. Patel Dentistry', 'my dentist appointment') > 0 && titleScore('Eye exam - Dr. Lee', 'eye exam') >= 80 && titleScore('Budget review', 'dentist') === 0);
  const now = new Date(2026, 11, 4, 12);
  const mk = (title: string, d: Date, h = 1) => ({ id: title + d.getTime(), calendarId: 'c', calendarTitle: 'Home', writable: true, title, start: d, end: new Date(d.getTime() + h * 3600000), allDay: false, recurring: false });
  const evs = [mk('Eye exam', new Date(2025, 2, 3, 10)), mk('Eye exam', new Date(2026, 5, 9, 10)), mk('Eye exam follow-up', new Date(2027, 0, 9, 10)), mk('Dentist', new Date(2027, 0, 12, 9))];
  check('cal: last eye exam is the latest past one', rankMatches(evs as any, 'eye exam', now, 'last')[0].start.getFullYear() === 2026);
  check('cal: next eye exam', rankMatches(evs as any, 'eye exam', now, 'next')[0].start.getFullYear() === 2027);
  // edit keeps duration
  const den: any = mk('Dentist', new Date(2027, 0, 12, 9), 1.5);
  const moved: any = editedTimes(den, { newDate: '2027-01-14', newTime: '15:00' });
  check('cal: move keeps length', moved.start.getDate() === 14 && moved.start.getHours() === 15 && moved.end.getTime() - moved.start.getTime() === 1.5 * 3600000);
  const onlyTime: any = editedTimes(den, { newTime: '08:30' });
  check('cal: time only keeps the date', onlyTime.start.getDate() === 12 && onlyTime.start.getHours() === 8 && onlyTime.start.getMinutes() === 30);
  check('cal: no time change = null', editedTimes(den, { newTitle: 'x' }) === null);
}

// ---- device route (truthful "what am I using") ----
{
  const iphoneBuiltIn = { currentInputs: [{ name: 'iPhone Microphone', category: 'MicrophoneBuiltIn' }], currentOutputs: [{ name: 'Speaker', category: 'BuiltInSpeaker' }] };
  const glassesOut = { currentInputs: [{ name: 'iPhone Microphone', category: 'MicrophoneBuiltIn' }], currentOutputs: [{ name: 'G2 Glasses', category: 'BluetoothA2DPOutput' }] };
  const glassesBoth = { currentInputs: [{ name: 'G2 Glasses', category: 'BluetoothHFP' }], currentOutputs: [{ name: 'G2 Glasses', category: 'BluetoothHFP' }] };
  const a = routeState(iphoneBuiltIn, { now: 1 });
  check('dev: phone only', describeDevices(a) === 'I’m listening through your phone’s microphone and playing audio through your phone’s speaker.');
  const b = routeState(glassesOut, { now: 2 });
  check('dev: phone mic + glasses audio', describeDevices(b) === 'I’m listening through your phone’s microphone and playing audio through your glasses (G2 Glasses).');
  const c = routeState(glassesBoth, { now: 3, camera: 'phone' });
  check('dev: glasses both + phone camera', /listening through your glasses \(G2 Glasses\).*playing audio through your glasses.*seeing through your phone’s camera/.test(describeDevices(c)));
  check('dev: disconnect is reported', routeChange(c, a)! === 'Audio route update: microphone changed from your glasses (G2 Glasses) to your phone’s microphone; audio output changed from your glasses (G2 Glasses) to your phone’s speaker.');
  check('dev: no change = null', routeChange(a, routeState(iphoneBuiltIn, { now: 9 })) === null);
  check('dev: other BT headset is not called glasses', classify({ name: 'AirPods Pro', category: 'BluetoothHFP' }, 'out').kind === 'bluetooth');
  const an = routeState({ currentInputs: [], currentOutputs: [] }, { android: true, now: 4 });
  check('dev: Android says it cannot confirm', !an.mic.verified && !an.output.verified && /can’t confirm/.test(describeDevices(an)));
  check('dev: no route info = unverified', !routeState(null, { now: 5 }).mic.verified);
  check('dev: glasses data-link mic only while audio arrives', routeState(iphoneBuiltIn, { now: 10000, glassesStreamAt: 9000 }).mic.kind === 'glasses' && routeState(iphoneBuiltIn, { now: 20000, glassesStreamAt: 9000 }).mic.kind === 'phone');
  check('dev: shared picture is not a live camera', /picture you shared with me, not a live camera/.test(describeDevices(routeState(iphoneBuiltIn, { camera: 'shared' }))));
}

// ---- Show Alice picture size ----
{
  const ios = ['Photo', 'High', 'Medium', 'Low', '3840x2160', '1920x1080', '1280x720', '640x480', '352x288'];
  check('cam: iOS presets prefer 1920x1080 over 640x480', choosePictureSize(ios) === '1920x1080');
  const andr = ['4000x3000', '2048x1536', '1920x1440', '1920x1080', '1600x1200', '1280x960', '640x480'];
  check('cam: Android picks ~2MP 4:3, not full sensor', ['1920x1440', '1600x1200'].includes(choosePictureSize(andr)!));
  check('cam: nothing usable = default', choosePictureSize(['640x480']) === undefined);
  check('cam: only High preset', choosePictureSize(['High', 'Low']) === 'High');
}

// ---- file search ----
{
const docx = zipSync({'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r></w:p><w:p><w:r><w:t>Line two</w:t></w:r></w:p></w:body></w:document>')});
check('docx', docxText(docx)==='Hello & welcome\nLine two');
const xlsx = zipSync({'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="Workout" sheetId="1"/></sheets></workbook>'), 'xl/sharedStrings.xml': strToU8('<sst><si><t>Exercise</t></si><si><t>Bench press</t></si></sst>'), 'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Sets</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>4</v></c></row></sheetData></worksheet>')});
check('xlsx', xlsxText(xlsx)==='Sheet: Workout\nExercise\tSets\nBench press\t4');
const content = 'BT /F1 12 Tf 72 700 Td (Discount Tire Invoice) Tj T* [(4 ) -300 (tires) ] TJ (Date: 07/12/2026) Tj ET';
const z = zlibSync(strToU8(content));
const pdf = new Uint8Array([...strToU8('%PDF-1.4\n1 0 obj << /Length '+z.length+' /Filter /FlateDecode >>\nstream\n'), ...z, ...strToU8('\nendstream\nendobj\n%%EOF')]);
const pt = pdfText(pdf); check('pdf text', /Discount Tire Invoice/.test(pt) && /4 tires/.test(pt) && /07\/12\/2026/.test(pt));
const now = new Date(2026, 11, 5);
const r = timeHint('the receipt for the tires I bought last summer', now)!;
check('last summer in Dec = 2026', new Date(r.from).getFullYear()===2026 && new Date(r.from).getMonth()===5 && new Date(r.to).getMonth()===8);
check('last summer in July = previous', new Date(timeHint('last summer', new Date(2027,6,1))!.from).getFullYear()===2026);
check('this winter in Jan', new Date(timeHint('this winter', new Date(2027,0,10))!.from).getFullYear()===2026);
check('in March', new Date(timeHint('my lease from March', now)!.from).getMonth()===2);
check('concepts', JSON.stringify(concepts('Find the receipt for the tires I bought last summer').map(c=>c[0]))==='["receipt","tire"]');
check('dates', datesIn('Date: 07/12/2026 and June 3, 2026').length===2);
const E=(rel:string,text:string,mtime:number,size=1000)=>({folderId:'f',folderName:'Documents',rel,uri:'x',size,mtime,text,method:rel.endsWith('pdf')?'pdf-ocr':'text'});
const idx=[E('Scans/scan_004.pdf','DISCOUNT TIRE  Invoice 88123\n4 x Michelin tires  Total $812.44\nDate 07/12/2026',new Date(2026,6,12).getTime()),
 E('Scans/scan_005.pdf','Costco receipt groceries total $120.10 06/30/2026',new Date(2026,5,30).getTime()),
 E('Work/tire_notes.txt','ideas for tire rotation schedule',new Date(2025,1,1).getTime()),
 E('Car/tires_quote_2025.pdf','Quote for tires total $790.00 05/02/2025',new Date(2025,4,2).getTime())];
const s=searchIndex(idx,'Find the receipt for the tires I bought last summer',now);
check('vague-named scan found first', s.hits[0].e.rel==='Scans/scan_004.pdf');
check('describe has name/where/match', /scan_004\.pdf, in Documents\/Scans/.test(describeHit(s.hits[0])) && /07\/12\/2026/.test(describeHit(s.hits[0])) && /scan/.test(describeHit(s.hits[0])));
const two=[E('A/receipt_tires.pdf','Tire receipt total $812.44 07/12/2026',new Date(2026,6,12).getTime()), E('B/receipt_tires (1).pdf','Tire receipt total $640.00 08/20/2026',new Date(2026,7,20).getTime())];
const s2=searchIndex(two,'tire receipt last summer',now); check('two similar = close', s2.close);
check('difference mentions dates/amounts', /07\/12\/2026|08\/20\/2026/.test(difference(s2.hits[0],s2.hits[1])) && /\$/.test(difference(s2.hits[0],s2.hits[1])));
check('no match = empty', searchIndex(idx,'passport photo',now).hits.length===0);
}


// ---- calendar clashes (2026-12-05 requests) ----
{
  const mk = (title: string, a: Date, b: Date, allDay = false) => ({ id: title, calendarId: 'c', calendarTitle: 'Home', writable: true, title, start: a, end: b, allDay, recurring: false });
  const d = (h: number, m = 0) => new Date(2026, 11, 8, h, m);
  const ex = [mk('Dentist', d(15), d(16)), mk('Gym', d(15, 30), d(16, 30)), mk('Trip', new Date(2026, 11, 8), new Date(2026, 11, 8, 23, 59), true)];
  const c1 = clashes({ start: d(15), end: d(16), allDay: false }, 'dentist appointment', ex);
  check('clash: same title + start = duplicate', c1.duplicate?.title === 'Dentist');
  const c2 = clashes({ start: d(15, 45), end: d(16, 15), allDay: false }, 'Call with Sam', ex);
  check('clash: overlaps listed, all-day ignored', c2.overlaps.length === 2 && !c2.duplicate);
  check('clash: described', /overlaps Dentist .* and Gym/.test(describeOverlaps(c2.overlaps)));
  check('clash: different people\'s leave is not a duplicate', !sameTitle('Green leave', 'Mitchell leave') && !sameTitle('Mitchell leave', 'Ortega leave') && sameTitle('Dentist', 'dentist appointment') && sameTitle('Team meeting', 'team'));
  check('clash: no overlap', clashes({ start: d(17), end: d(18), allDay: false }, 'Dinner', ex).overlaps.length === 0);
}

// ---- memory contexts (2026-12-05 request) ----
{
  check('ctx: gym', mc.contextOf('Prefers 90 second rest between sets') === 'gym');
  check('ctx: work', mc.contextOf('Works night shift on patrol') === 'work');
  check('ctx: people', mc.contextOf('His wife is called Angela') === 'people');
  check('ctx: general', mc.contextOf('Likes short answers') === 'personal');
  let m = mc.EMPTY; m = mc.addFact(m, 'Prefers 90 second rest between sets'); m = mc.addFact(m, 'Likes short answers'); m = mc.addFact(m, 'Works night shift on patrol');
  const p = mc.memoryPrompt(m);
  check('ctx: prompt grouped', /General:\n- Likes short answers/.test(p) && /Work:\n- Works night shift/.test(p) && /Gym and training:\n- Prefers 90/.test(p) && /only in its own part/.test(p));
}

// ---- proactive hints ----
{
  const now = new Date(2026, 11, 5, 9, 0);
  const inp = { now, agenda: [{ when: new Date(2026, 11, 5, 9, 40), text: 'Dentist' }, { when: new Date(2026, 11, 5, 15, 0), text: 'Gym' }], foresee: [{ title: 'Car registration renewal', date: '2026-12-07', why: 'from your scanned letter' }] };
  check('hints: off = none', pickHints(inp, 'off').length === 0);
  const light = pickHints(inp, 'light');
  check('hints: light = one, the soonest', light.length === 1 && /Dentist starts in 40 minutes/.test(light[0].text));
  check('hints: normal = two incl. foresight', pickHints(inp, 'normal').length === 2 && /registration/.test(pickHints(inp, 'normal')[1].text));
  check('hints: prompt says at most one', /at most ONE/.test(hintsPrompt(light)) && hintsPrompt([]) === '');
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
