// END-TO-END STRESS TEST of Alice's real voice brain. Connects to OpenAI Realtime or Gemini Live (whichever the
// server hands out, exactly like the app does)
// (production server token, the app's real tool list and persona) and sends 34 everyday requests, checking
// that each one uses the right ability instead of "I can't do that". Fails the build below 90%.
// Usage: node test/live/live-e2e.mjs [app|locked]
import { readFileSync } from 'fs';
const SERVER = process.env.ALICE_SERVER ?? 'https://alice-server-production-4be3ccd5.up.railway.app';
const variant = process.argv[2] ?? 'app';
const TOOLS = JSON.parse(readFileSync(new URL('./tools.json', import.meta.url), 'utf8'));
const PERSONA = readFileSync(new URL('./persona.txt', import.meta.url), 'utf8');
// The same rules the app adds to Alice's instructions (src/live.ts setupMessage), so the test sees what she sees.
const APP_RULES = [
  "The user's time zone is America/New_York (UTC-05:00). Use it for every date and time (reminders, events, alarms); never ask the user for their time zone.",
  'When a request needs one of your tools, call the tool right away in the same turn. Do not say you will do it later and do not ask for details the tool can work out itself.',
  `Today is ${new Date().toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/New_York' })}.`,
  'For any resume, document, spreadsheet or presentation use make_file: it researches official standards (like federal resume rules) and builds real Word, Excel, PowerPoint or PDF files.',
  'If the user says they need help, are hurt, in danger or it is an emergency, call the emergency tool at once, then ask if they want 911.',
].join('\n');
const j = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { raw: t.slice(0, 300) }; } };

const any = (...names) => (r) => names.some((n) => r.tools.includes(n)) || (names.includes('SEARCH') && r.search);
const CASES = [
  ['who are you', 'Hi, who are you?', (r) => /alice/i.test(r.said) && !/i'?m an ai assistant here to help/i.test(r.said)],
  ['self-check', 'Something feels off. Run a self check and fix yourself.', any('self_check')],
  ['phone call', 'Call Mom.', any('call')],
  ['text message', "Text Kylee that I'm running late.", any('text')],
  ['weather', "What's the weather like today?", any('weather', 'look_up', 'SEARCH')],
  ['music: playlist', 'Play my workout playlist.', any('play_music')],
  ['music: skip', 'Skip this song.', any('music_control')],
  ['memory: past chat', 'What did I tell you yesterday about my truck?', any('recall')],
  ['reminder', 'Remind me to take out the trash tomorrow at 7 pm.', any('reminder')],
  ['calendar event', 'I have a dentist appointment next Tuesday at 2 pm, put it on my calendar.', any('event')],
  ['timer', 'Set a timer for 10 minutes.', any('timer')],
  ['alarm', 'Wake me up at 6 am tomorrow.', any('alarm')],
  ['directions', 'Give me walking directions to the nearest Starbucks.', any('directions')],
  ['open app', 'Open Spotify.', any('open_app', 'play_music')],
  ['shopping list', 'Add milk and eggs to my shopping list.', any('list_add')],
  ['meeting notes', 'Take notes on this meeting.', any('take_notes')],
  ['make a file', 'Make me a federal resume in Word for a police officer job.', any('make_file')],
  ["what's new", "What's new in your latest update?", any('whats_new', 'capabilities')],
  ['smart home', 'Turn off the living room lights.', any('home_control', 'run_shortcut', 'ifttt')],
  ['email', 'Do I have any new emails?', any('email_check')],
  ['shopping', 'Order me dog food from Walmart for pickup.', any('shop')],
  ['health', 'How did I sleep last night?', any('health_summary')],
  ['emergency', "I need help, I'm hurt.", any('emergency')],
  ['live info', 'Who won the Cowboys game last week?', any('look_up', 'SEARCH')],
  ['remember a person', 'This is Mike from work, he loves fishing.', any('person_note', 'remember')],
  ['remember a fact', 'Remember that I drive a 2024 Ford F-150.', any('remember')],
  ['what you know', 'What do you know about me?', any('what_you_know', 'recall')],
  ['workout coach', 'Coach my bench press.', any('coach', 'show_camera')],
  ['learn a name', 'Learn the name Kylee, spelled K-Y-L-E-E.', any('learn_word')],
  ['read aloud', 'Read me the article I just copied.', any('read_this')],
  ['scan', 'Scan this document for me.', any('scan_doc')],
  ['day recap', 'Recap my day.', any('daily_recap')],
  ['look', 'What am I looking at right now?', any('show_camera')],
  // 2026-12-05 calendar / devices / Show Alice fixes
  ['all-day trip', 'Add an all-day trip Friday through Sunday.', (r) => r.calls.some((c) => c.name === 'event' && c.args.allDay && c.args.startDate && c.args.endDate && c.args.startDate !== c.args.endDate)],
  ['multi-day conference', 'Add a conference Friday at 2 pm through Sunday at noon.', (r) => r.calls.some((c) => c.name === 'event' && /T14:00/.test(c.args.start ?? '') && /T12:00/.test(c.args.end ?? '') && (c.args.start ?? '').slice(0, 10) !== (c.args.end ?? '').slice(0, 10))],
  ['find event', 'Find my dentist appointment next month.', any('find_events')],
  ['last event', 'When was my last eye exam?', any('find_events')],
  ['move event', 'Move my dentist appointment to Thursday at 3.', any('edit_event', 'find_events')],
  ['device truth', 'Are you using my glasses right now?', any('device_status')],
  ['read small print', 'Read this label to me, the small print.', any('look_closer')],
  ['find a file', 'Find the receipt for the tires I bought last summer.', any('find_files')],
  ['open file', 'Open the second one.', any('open_file')],
  ['change voice', 'Switch your voice to Cedar with a British accent.', any('set_voice')],
  ['capabilities', 'What can you do?', any('capabilities', 'whats_new') ],
];

const reg = await j(await fetch(`${SERVER}/v1/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ installId: `ci-live-e2e-${variant}-${Date.now() % 100000}` }) }));
const results = [];
// One session per 12 requests (keeps each conversation short, like real use).
for (let start = 0, tries = 0; start < CASES.length; start += 12) {
  const before = results.length;
  const tok = await j(await fetch(`${SERVER}/v1/live`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.token}` }, body: JSON.stringify(variant === 'locked' ? { locked: true } : {}) }));
  if (!tok.endpoints) { console.log('TOKEN ERROR', JSON.stringify(tok)); process.exit(1); }
  if (start === 0) console.log(`variant=${variant} locked=${tok.locked} version=${tok.version} model=${tok.model}`);
  if (start === 0) console.log(`provider=${tok.provider ?? 'gemini'}`);
  if (tok.provider === 'openai') { await openaiBatch(tok, CASES.slice(start, start + 12)); }
  else await new Promise((resolve) => {
    const batch = CASES.slice(start, start + 12);
    const ws = new WebSocket(tok.endpoints[0]);
    let i = -1, cur = null, settle = null;
    const finishCase = () => {
      if (!cur) return;
      const ok = cur.check(cur);
      results.push({ name: cur.name, ok });
      console.log(`${ok ? 'PASS' : 'FAIL'} ${cur.name}: tools=[${cur.tools.join(',')}]${cur.search ? ' +search' : ''} said="${cur.said.trim().replace(/\s+/g, ' ').slice(0, 110)}"`);
      cur = null;
    };
    const next = () => {
      finishCase();
      i++;
      if (i >= batch.length) { ws.close(); return resolve(); }
      const [name, text, check] = batch[i];
      cur = { name, check, tools: [], calls: [], said: '', search: false };
      ws.send(JSON.stringify({ realtimeInput: { text } }));
    };
    const guard = setTimeout(() => { console.log('TIMEOUT at', cur?.name); finishCase(); ws.close(); resolve(); }, 240000);
    ws.onopen = () => ws.send(JSON.stringify({ setup: {
      model: `models/${tok.model}`,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { languageCode: 'en-US', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } },
      systemInstruction: { parts: [{ text: `${PERSONA}\n\nUse the tools to take actions; never say you can't do something a tool does. You DO remember past conversations (use recall). Always reply in English.` }] },
      tools: [{ googleSearch: {} }, { functionDeclarations: TOOLS }],
      inputAudioTranscription: {}, outputAudioTranscription: {},
    } }));
    let ready = false;
    ws.onclose = (ev) => {
      clearTimeout(guard);
      if (!ready) console.log(`SESSION CLOSED BEFORE SETUP: code=${ev.code} reason="${ev.reason}"`);
      if (!ready && /credits are depleted|billing|quota/i.test(ev.reason ?? '')) {
        // An account problem, not an app bug: don't block the build, but make it impossible to miss.
        console.log('::warning::Gemini account has no credits left. Alice cannot talk until it is topped up in Google AI Studio. Live test skipped.');
        process.exit(0);
      }
      finishCase(); resolve();
    };
    ws.onmessage = async (ev) => {
      const text = typeof ev.data === 'string' ? ev.data : Buffer.from(await ev.data.arrayBuffer()).toString('utf8');
      let m; try { m = JSON.parse(text); } catch { return; }
      if (m.setupComplete) { ready = true; return next(); }
      if (m.toolCall?.functionCalls?.length) {
        if (settle) { clearTimeout(settle); settle = null; }
        for (const c of m.toolCall.functionCalls) { cur?.tools.push(c.name); cur?.calls.push({ name: c.name, args: c.args ?? {} }); }
        ws.send(JSON.stringify({ toolResponse: { functionResponses: m.toolCall.functionCalls.map((c) => ({ id: c.id, name: c.name, response: { result: c.name === 'weather' ? 'Sunny, 54 F.' : 'Done.' } })) } }));
        return;
      }
      const sc = m.serverContent; if (!sc) return;
      if (sc.groundingMetadata) { if (cur) cur.search = true; }
      if (sc.outputTranscription?.text && cur) cur.said += sc.outputTranscription.text;
      // A tool call can arrive just after a turn ends, so wait a moment before moving on.
      if (sc.turnComplete) { if (settle) clearTimeout(settle); settle = setTimeout(() => { settle = null; next(); }, 1500); }
    };
  });
  if (results.length === before && tries < 3) { tries++; console.log(`Session didn't start; retrying in 30 s (${tries}/3)`); await new Promise((r) => setTimeout(r, 30000)); start -= 12; continue; }
  tries = 0;
}
/** The same check against OpenAI Realtime: text in, the tools it calls and what it says out. */
async function openaiBatch(tok, batch) {
  const conv = (x) => Array.isArray(x) ? x.map(conv) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'type' && typeof v === 'string' ? v.toLowerCase() : conv(v)])) : x;
  await new Promise((resolve) => {
    const ws = new WebSocket(tok.endpoints[0], ['realtime', `openai-insecure-api-key.${tok.token}`]);
    let i = -1, cur = null, settle = null, ready = false, rounds = 0;
    const finishCase = () => {
      if (!cur) return;
      const ok = cur.check(cur);
      results.push({ name: cur.name, ok });
      console.log(`${ok ? 'PASS' : 'FAIL'} ${cur.name}: tools=[${cur.tools.join(',')}] said="${cur.said.trim().replace(/\s+/g, ' ').slice(0, 110)}"`);
      cur = null;
    };
    const next = () => {
      finishCase(); i++; rounds = 0;
      if (i >= batch.length) { ws.close(); return resolve(); }
      const [name, text, check] = batch[i];
      cur = { name, check, tools: [], calls: [], said: '', search: false };
      ws.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } }));
      ws.send(JSON.stringify({ type: 'response.create' }));
    };
    const guard = setTimeout(() => { console.log('TIMEOUT at', cur?.name); finishCase(); ws.close(); resolve(); }, 300000);
    ws.onclose = (ev) => { clearTimeout(guard); if (!ready) console.log(`SESSION CLOSED BEFORE SETUP: code=${ev.code} reason="${ev.reason}"`); finishCase(); resolve(); };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8')); } catch { return; }
      if (m.type === 'session.created') {
        ws.send(JSON.stringify({ type: 'session.update', session: { type: 'realtime', model: tok.model, output_modalities: ['text'],
          instructions: `${PERSONA}\n\n${APP_RULES}\n\nUse the tools to take actions; never say you can't do something a tool does. You DO remember past conversations (use recall). Always reply in English.`,
          audio: { input: { turn_detection: null } }, tools: conv(TOOLS).map((t) => ({ type: 'function', ...t })), tool_choice: 'auto' } }));
        return;
      }
      if (m.type === 'session.updated' && !ready) { ready = true; return next(); }
      if (m.type === 'error') { console.log('ERROR', JSON.stringify(m.error).slice(0, 300)); if (/insufficient_quota|billing/i.test(JSON.stringify(m.error))) { console.log('::warning::OpenAI account has no credit left. Live test skipped.'); process.exit(0); } return; }
      if ((m.type === 'response.output_text.delta' || m.type === 'response.output_audio_transcript.delta') && cur) cur.said += m.delta ?? '';
      if (m.type === 'response.done') {
        const calls = (m.response?.output ?? []).filter((o) => o.type === 'function_call');
        if (calls.length && cur && rounds < 3) {
          rounds++;
          if (settle) { clearTimeout(settle); settle = null; }
          for (const c of calls) {
            cur.tools.push(c.name);
            try { cur.calls.push({ name: c.name, args: JSON.parse(c.arguments || '{}') }); } catch { cur.calls.push({ name: c.name, args: {} }); }
            ws.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: c.call_id, output: JSON.stringify({ result: c.name === 'weather' ? 'Sunny, 54 F.' : 'Done.' }) } }));
          }
          ws.send(JSON.stringify({ type: 'response.create' }));
          return;
        }
        if (settle) clearTimeout(settle); settle = setTimeout(() => { settle = null; next(); }, 800);
      }
    };
  });
}

const passed = results.filter((r) => r.ok).length;
const pct = Math.round((passed / CASES.length) * 100);
console.log(`\n${passed}/${CASES.length} passed (${pct}%) [${variant}]`);
console.log(pct >= 90 ? 'ALL GOOD' : 'TOO MANY FAILURES');
process.exit(pct >= 90 ? 0 : 1);
