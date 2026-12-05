import { note } from './diary';
import { AppState } from 'react-native';
import { whenSleeping, goToSleep, isDeepAsleep } from './quiet';

/** Phrases that end the conversation immediately, whatever the AI makes of them. */
export const STOP_WORDS = /\b(stop listening|stop listening to me|go to sleep|turn (?:off )?(?:the |your )?(?:mic|microphone)(?: off)?|mic off|microphone off|turn off hey alice|stop listening completely|that'?s all(?: for now)?|good ?bye,? alice|bye,? alice|alice,? stop|be quiet|quit listening|you can stop|stop the conversation|end the conversation)\b/i;
/**
 * Of those, the ones that also turn the microphone fully off ("Hey Alice" too) until you wake her by hand.
 * Only an explicit "microphone off" does that: plain "stop listening" ends the conversation and leaves
 * "Hey Alice" on (user report 2026-12-05: "after stop listening, Hey Alice doesn't wake her").
 */
export const DEEP_STOP_WORDS = /\b(turn (?:off )?(?:the |your )?(?:mic|microphone)(?: off)?|mic off|microphone off|turn off hey alice|stop listening completely|stop listening for good)\b/i;
import { setLiveRestarter } from './liveRestart';
import { setPhoneMic, releaseWakeMic, returnMicToWake } from './micState';
/**
 * Real-time conversation with Alice (Gemini Live), ChatGPT-voice style:
 * the microphone streams continuously, Alice answers in ~1-2 s, and you can interrupt her.
 *
 * Flow: Alice's server issues a short-lived token (the API key never reaches the phone)
 * -> WebSocket straight to Google -> 16 kHz PCM up, 24 kHz PCM down.
 * Tools let Alice set reminders, make documents, etc. through the same checked actions
 * as the rest of the app (src/actions.ts), including the confirmation prompts.
 */
import { AudioContext, AudioRecorder, AudioManager, decodePCMInBase64 } from 'react-native-audio-api';
import type { AudioBufferQueueSourceNode } from 'react-native-audio-api';
import { Buffer } from 'buffer';
import { liveSession } from './ai';
import { validateAction, Action } from './intents';
import { peopleNames } from './people';
import { vocabHint } from './vocab';
import { selfKnowledge, markNewsTold, pendingNews } from './whatsNew';
import { CAPABILITIES_SPOKEN } from './capabilities';
import { runAction, byVoice } from './actions';
import { allModes } from './modeStore';
import { getSettings } from './settings';
import { memory } from './memory';
import { describeNow, glassesAudioArrived, onDevices, deviceState, setCamera } from './deviceRoute';
import { latestFrame, sharpFrame, cameraOpen, Frame } from './vision';
import { proactiveLine } from './proactive';
import { floatToPcm16, resampleLinear, frameText, NoiseGate, saysNoMemory, looksSpanish, openaiTools, openaiVoice } from './liveCore';
import { VOICE_STYLES, setLiveSpeaker } from './voice';

export type LiveState = 'off' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'error';
export type LiveLine = { who: 'you' | 'alice' | 'done'; text: string; t: number };
type Events = { state: (s: LiveState, detail?: string) => void; line: (l: LiveLine) => void };
type Sub = Partial<Events>;

const NATURAL = ['Sulafat', 'Aoede', 'Laomedeia', 'Achernar', 'Vindemiatrix', 'Despina', 'Gacrux', 'Kore', 'Callirrhoe', 'Erinome', 'Leda', 'Zephyr', 'Autonoe', 'Pulcherrima'];

/** Function declarations: what Alice may do during a live conversation. */
const TOOLS = [
  { name: 'remember', description: 'Save a lasting fact about the user: ALWAYS call it when they tell you something about themselves worth knowing later (their car, family, job, home, likes, plans, preferences) or say remember. Write it as a short standalone sentence, e.g. "Drives a 2021 Dodge Charger".', parameters: { type: 'OBJECT', properties: { fact: { type: 'STRING' } }, required: ['fact'] } },
  { name: 'reminder', description: 'Create an iPhone reminder. due is ISO 8601 with the user UTC offset.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, due: { type: 'STRING' } }, required: ['title'] } },
  { name: 'event', description: 'Add an event to the phone calendar right away (it can be undone), without asking first: if no title is given use a plain one from the words ("an all-day trip" = "Trip"), and a weekday means the next one coming. Any length. Timed: start and end as local wall time "YYYY-MM-DDTHH:MM" with no offset (or durationMin). All-day or multi-day trips: allDay true with startDate and endDate "YYYY-MM-DD", both days included ("Friday through Sunday" = Fri..Sun). place (optional) adds a time-to-leave alert. Read back exactly what the result says was saved.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, start: { type: 'STRING' }, end: { type: 'STRING' }, durationMin: { type: 'NUMBER' }, allDay: { type: 'BOOLEAN' }, startDate: { type: 'STRING' }, endDate: { type: 'STRING' }, place: { type: 'STRING' }, notes: { type: 'STRING' } }, required: ['title'] } },
  { name: 'find_events', description: 'Search the calendar (past and future, every calendar Alice can read) by partial title and/or dates "YYYY-MM-DD". when: "last" for the most recent past one ("when was my last eye exam"), "next" for the next one. Read back what it finds; it returns a numbered list when there are several.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, from: { type: 'STRING' }, to: { type: 'STRING' }, when: { type: 'STRING', enum: ['next', 'last', 'any'] } } } },
  { name: 'edit_event', description: 'Change an existing calendar event in place: move it (newDate "YYYY-MM-DD" and/or newTime "HH:MM", or newStart), newEnd, newTitle, newLocation. Keeps its length and everything else. Find it with query (+ from/to/when) or match = its number from the last list. If the result lists several, ask which one; never guess. For a repeating event, ask "just this one or the whole series?" then call again with scope "one" or "series". Only say it changed when the result says Done.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, match: { type: 'NUMBER' }, from: { type: 'STRING' }, to: { type: 'STRING' }, when: { type: 'STRING', enum: ['next', 'last', 'any'] }, newTitle: { type: 'STRING' }, newDate: { type: 'STRING' }, newTime: { type: 'STRING' }, newStart: { type: 'STRING' }, newEnd: { type: 'STRING' }, newLocation: { type: 'STRING' }, scope: { type: 'STRING', enum: ['one', 'series'] } } } },
  { name: 'email', description: 'Open an email draft for the user to send.', parameters: { type: 'OBJECT', properties: { to: { type: 'STRING' }, subject: { type: 'STRING' }, body: { type: 'STRING' } }, required: ['subject', 'body'] } },
  { name: 'navigate', description: 'Start Apple Maps directions.', parameters: { type: 'OBJECT', properties: { destination: { type: 'STRING' }, mode: { type: 'STRING', enum: ['walking', 'driving', 'transit'] } }, required: ['destination'] } },
  { name: 'save_spot', description: 'Remember the user\'s current location, e.g. where they parked. label defaults to car.', parameters: { type: 'OBJECT', properties: { label: { type: 'STRING' } } } },
  { name: 'find_spot', description: 'Where did I park / take me back to a saved spot. Opens walking directions.', parameters: { type: 'OBJECT', properties: { label: { type: 'STRING' } } } },
  { name: 'place_reminder', description: 'Reminder that goes off when the user arrives at or leaves a place ("remind me when I get home"). place: home, work, a saved spot, an address or a store name.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, place: { type: 'STRING' }, when: { type: 'STRING', enum: ['arrive', 'leave'] } }, required: ['title', 'place'] } },
  { name: 'what_you_know', description: 'List what Alice remembers about the user ("what do you know about me?").', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'forget', description: 'Forget a remembered fact. match: the exact fact text as it appears in what you know.', parameters: { type: 'OBJECT', properties: { match: { type: 'STRING' } }, required: ['match'] } },
  { name: 'take_notes', description: 'Take Notes: records audio on the iPhone (keeps going when locked), then makes a transcript and notes. mode meeting ("take notes", "start taking notes", "record this meeting": summary, decisions, action items) or quick ("take a quick note": a cleaned-up note). action start / pause / resume / stop. Say the result back briefly.', parameters: { type: 'OBJECT', properties: { action: { type: 'STRING', enum: ['start', 'stop', 'pause', 'resume'] }, mode: { type: 'STRING', enum: ['meeting', 'quick'] }, title: { type: 'STRING' } }, required: ['action'] } },
  { name: 'directions', description: 'Spoken turn-by-turn directions through the glasses from where the user is now (the app knows their location). to: address, business or place; mode: driving or walking. If the result lists options and asks which one, read them, let the user pick, then call again with the same to and choice 1-3. Otherwise read back the overview.', parameters: { type: 'OBJECT', properties: { to: { type: 'STRING' }, mode: { type: 'STRING', enum: ['driving', 'walking'] }, choice: { type: 'NUMBER' } }, required: ['to'] } },
  { name: 'stop_directions', description: 'Stop turn-by-turn directions.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'catch_up', description: 'What did I miss: rest of today, next events, timers, weather. Say the result.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'person_note', description: 'Remember something about a person the user introduces or describes ("this is Mike from work", "Sarah\'s birthday is May 3").', parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' }, note: { type: 'STRING' } }, required: ['name', 'note'] } },
  { name: 'person_info', description: 'What Alice knows about a person ("who is Mike?", "what do I know about Sarah?").', parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } }, required: ['name'] } },
  { name: 'read_this', description: 'Read an article or text aloud: what the user copied, or url. summarize true to sum it up instead. If it says it is reading, just say okay.', parameters: { type: 'OBJECT', properties: { url: { type: 'STRING' }, summarize: { type: 'BOOLEAN' } } } },
  { name: 'daily_recap', description: 'Recap the user\'s day (calendar, finished reminders, notes, meetings). Say the result.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'learn_word', description: 'Learn how to hear and spell a name or word the user says ("learn the name Kylee, K-Y-L-E-E"), or one you got wrong.', parameters: { type: 'OBJECT', properties: { word: { type: 'STRING' } }, required: ['word'] } },
  { name: 'undo_last', description: 'Undo the event or reminder just added ("undo", "remove that").', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'scan_doc', description: 'Scan a paper document (one or more pages) into a PDF with its text, saved in Files. Say the result.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'photo_file', description: 'Take a picture (flyer, appointment card, ticket, receipt, whiteboard...) and file it: target calendar, reminder, note or auto. fromLibrary true to pick an existing photo. Say the result.', parameters: { type: 'OBJECT', properties: { target: { type: 'STRING', enum: ['auto', 'calendar', 'reminder', 'note'] }, fromLibrary: { type: 'BOOLEAN' } } } },
  { name: 'run_shortcut', description: 'Run one of the user\'s Siri Shortcuts by name (e.g. smart-home lights, thermostat, scenes).', parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } }, required: ['name'] } },
  { name: 'list_add', description: 'Add items to a list in iPhone Reminders (shopping, to-do, any name; created if missing).', parameters: { type: 'OBJECT', properties: { list: { type: 'STRING' }, items: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['list', 'items'] } },
  { name: 'list_read', description: 'Read what is on a list.', parameters: { type: 'OBJECT', properties: { list: { type: 'STRING' } }, required: ['list'] } },
  { name: 'list_check', description: 'Check off / remove an item from a list.', parameters: { type: 'OBJECT', properties: { list: { type: 'STRING' }, item: { type: 'STRING' } }, required: ['list', 'item'] } },
  { name: 'emergency', description: 'User needs help: prepares a text with their location to their emergency contacts.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'call_911', description: 'Call 911. ONLY after the user clearly says yes to calling 911.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'call', description: 'Phone call to a contact ("call Mom").', parameters: { type: 'OBJECT', properties: { who: { type: 'STRING' } }, required: ['who'] } },
  { name: 'text', description: 'Text message to a contact; opens Messages filled in.', parameters: { type: 'OBJECT', properties: { who: { type: 'STRING' }, body: { type: 'STRING' } }, required: ['who', 'body'] } },
  { name: 'timer', description: 'Countdown timer in seconds, optional label.', parameters: { type: 'OBJECT', properties: { seconds: { type: 'NUMBER' }, label: { type: 'STRING' } }, required: ['seconds'] } },
  { name: 'alarm', description: 'Alarm at a local date-time (ISO 8601 with offset), optional label.', parameters: { type: 'OBJECT', properties: { at: { type: 'STRING' }, label: { type: 'STRING' } }, required: ['at'] } },
  { name: 'show_camera', description: 'Turn the live camera view on so you can SEE: use it when the user asks what they are looking at, to read something, identify something, or "look at this". Then describe what you see in the incoming frames. on:false to close it.', parameters: { type: 'OBJECT', properties: { on: { type: 'BOOLEAN' } }, required: ['on'] } },
  { name: 'cancel_timers', description: 'Cancel the timers and alarms Alice set.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'play_music', description: 'Play an artist, song, album or playlist. app: apple (default) or spotify.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, app: { type: 'STRING' } }, required: ['query'] } },
  { name: 'translator', description: 'Turn the two-way interpreter on (with a language) or off.', parameters: { type: 'OBJECT', properties: { language: { type: 'STRING' }, on: { type: 'BOOLEAN' } }, required: ['on'] } },
  { name: 'briefing', description: 'Daily briefing: today\'s schedule, the weather here and the top headlines. Use for "brief me", "good morning", "what does my day look like".', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'look_up', description: 'Search the web for current, live information: news, sports scores, stock and crypto prices, events, opening hours, people in the news, anything recent or that changes. Use it whenever you are not sure your knowledge is current.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } }, required: ['query'] } },
  { name: 'stop_listening', description: 'End the conversation and stop listening when the user says stop listening, go to sleep, that\'s all, be quiet, or similar.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'report_problem', description: 'Add a problem report to Alice\'s diagnostic log, in the user\'s words, when they say something went wrong ("log that", "that didn\'t work", "note a problem").', parameters: { type: 'OBJECT', properties: { text: { type: 'STRING' } }, required: ['text'] } },
  { name: 'weather', description: 'Live weather and forecast. Omit place for the user\'s current location.', parameters: { type: 'OBJECT', properties: { place: { type: 'STRING' }, days: { type: 'NUMBER' } } } },
  { name: 'where_am_i', description: "Tell the user where they are (street/city).", parameters: { type: 'OBJECT', properties: {} } },
  { name: 'find_files', description: 'Search files on the phone in the folders the user approved (Settings > Choose folders), by file name AND by what is inside (PDF, Word, text, scans). Use for "find the receipt for the tires I bought last summer", "where is my lease". Pass the user\'s own words as query. Read back the file name, where it is and what matched; if two files could be right, say both and the difference.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } }, required: ['query'] } },
  { name: 'open_file', description: 'Open file number n (default 1) from the last file search, e.g. "open it", "open the second one".', parameters: { type: 'OBJECT', properties: { n: { type: 'NUMBER' } } } },
  { name: 'open_made_file', description: 'Open the file you just made (preview / send / save). Only when the user says yes to opening it.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'set_voice', description: 'Change your own voice (marin, cedar, coral, sage, shimmer, alloy, ash, ballad, echo, verse), style/accent (natural, american, british, futuristic, refined, calm, energetic…) or speaking speed (0.5-1.6), when the user asks. Never imitate a real person\'s voice.', parameters: { type: 'OBJECT', properties: { voice: { type: 'STRING' }, style: { type: 'STRING' }, speed: { type: 'NUMBER' } } } },
  { name: 'open_settings', description: 'Open Alice\'s page in the iPhone Settings app so the user can turn on a permission that is off (location, microphone, contacts, photos…). Use after self_check reports something not working.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'show_photo', description: 'Open the photo library so the user can pick a picture to show you ("look at this photo", "I want to show you my workout plan"). The picture then arrives in the conversation; describe or read it.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'look_closer', description: 'Take a sharp, high-resolution picture with the phone camera right now (Show Alice must be open). Call it for "read this", "what does this say", "look closer", small print, labels, screens, or whenever the live view is not clear enough to read. Then read only what is actually legible.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'device_status', description: 'Which microphone, speaker/earpiece/glasses output and camera Alice is using right now, read from the phone. Call it when asked "are you using my glasses?", "what mic are you using?" and say exactly what it returns.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'agenda', description: 'What is coming up: calendar events and reminders for the next N days (default 7). Use for "what do I have today/this week/on Tuesday".', parameters: { type: 'OBJECT', properties: { days: { type: 'NUMBER' } } } },
  { name: 'glasses_status', description: 'Glasses connection, battery and photo count.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'recall', description: 'Search everything the user and Alice said in past conversations (any day). query: topic words and/or a time ("yesterday", "last week"). last: N for "the last N things I said". who: user, assistant or any.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, last: { type: 'NUMBER' }, who: { type: 'STRING', enum: ['user', 'assistant', 'any'] } } } },
  { name: 'shop', description: 'Order or buy something from a store (Walmart, Target, Amazon, Instacart, Kroger, Costco, Chewy...): opens the store app at that item. Remembers the usual store, brand and pickup/delivery, so only pass what the user said. The user confirms payment themselves.', parameters: { type: 'OBJECT', properties: { item: { type: 'STRING' }, store: { type: 'STRING' }, fulfillment: { type: 'STRING', enum: ['delivery', 'pickup'] }, brand: { type: 'STRING' } }, required: ['item'] } },
  { name: 'explain', description: 'List the actions Alice took recently with their results, to explain why ("why did you do that?").', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'coach', description: 'Workout coach mode with the camera: counts reps and gives form cues. on false to stop.', parameters: { type: 'OBJECT', properties: { on: { type: 'BOOLEAN' }, exercise: { type: 'STRING' } }, required: ['on'] } },
  { name: 'log_set', description: 'Log a finished set (exercise, reps, weight in lb).', parameters: { type: 'OBJECT', properties: { exercise: { type: 'STRING' }, reps: { type: 'NUMBER' }, weight: { type: 'NUMBER' } }, required: ['exercise', 'reps'] } },
  { name: 'workout_history', description: 'Workout history for the last N days (default 7).', parameters: { type: 'OBJECT', properties: { days: { type: 'NUMBER' } } } },
  { name: 'home_control', description: 'Control smart-home devices through Home Assistant with a plain command ("turn off the kitchen lights", "set the thermostat to 70", "lock the front door", "open the garage"). Try this first for devices; fall back to run_shortcut.', parameters: { type: 'OBJECT', properties: { command: { type: 'STRING' } }, required: ['command'] } },
  { name: 'ifttt', description: 'Fire an IFTTT webhook applet by event name (e.g. start_car), optional value.', parameters: { type: 'OBJECT', properties: { event: { type: 'STRING' }, value: { type: 'STRING' } }, required: ['event'] } },
  { name: 'webhook', description: 'Run one of the user\'s custom connections by name (Zapier/Make/any URL).', parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' }, value: { type: 'STRING' } }, required: ['name'] } },
  { name: 'music_control', description: 'Control Apple Music playback: pause, resume, next, previous, restart, shuffle_on, shuffle_off, repeat_on, repeat_off, stop, now_playing ("what\'s playing?").', parameters: { type: 'OBJECT', properties: { command: { type: 'STRING', enum: ['pause', 'resume', 'next', 'previous', 'restart', 'shuffle_on', 'shuffle_off', 'repeat_on', 'repeat_off', 'stop', 'now_playing'] } }, required: ['command'] } },
  { name: 'email_check', description: 'Gmail inbox: new (unread) emails, or a Gmail search query (from:, subject:, words).', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, count: { type: 'NUMBER' } } } },
  { name: 'email_read', description: 'Read an email aloud from the last list: which = number (1,2,3), sender name or subject words.', parameters: { type: 'OBJECT', properties: { which: { type: 'STRING' } } } },
  { name: 'email_reply', description: 'Reply to the email just read. FIRST read the reply text back and get a clear yes; only then call this.', parameters: { type: 'OBJECT', properties: { body: { type: 'STRING' }, which: { type: 'STRING' } }, required: ['body'] } },
  { name: 'email_send', description: 'Send a new email (to: contact name or address). FIRST read recipient, subject and text back and get a clear yes; only then call this.', parameters: { type: 'OBJECT', properties: { to: { type: 'STRING' }, subject: { type: 'STRING' }, body: { type: 'STRING' } }, required: ['to', 'body'] } },
  { name: 'email_archive', description: 'Archive an email from the last list (which = number, sender or "that").', parameters: { type: 'OBJECT', properties: { which: { type: 'STRING' } } } },
  { name: 'whats_new', description: 'What changed in Alice\'s latest update ("what\'s new?").', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'capabilities', description: 'What Alice can do (a short spoken overview). Use for "what can you do?".', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'health_summary', description: 'Apple Health: last night\'s sleep, steps and active calories today, resting heart rate, HRV, workouts this week. Use it to tailor workout intensity and advice (general guidance, not medical).', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'foresight', description: 'Upcoming deadlines, renewals and dates found in the user\'s notes, meetings and conversations that are not on the calendar yet. Offer to add reminders.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'self_check', description: 'Run a self-check and repair ("fix yourself", "something is wrong with you"): permissions, server, glasses, wake word. Say the result.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'open_app', description: 'Open an app on the iPhone by name (Spotify, Instagram, Uber, Calendar, Settings...).', parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } }, required: ['name'] } },
  { name: 'make_file', description: 'Create a real file: a resume, letter, report, form, plan (word or pdf), a spreadsheet/budget/tracker (excel) or a presentation (powerpoint). It looks up and follows any official standard (e.g. federal resume / USAJOBS rules) and uses a file the user just gave you. request: everything the user asked for, in detail. Say the result; never read the document aloud.', parameters: { type: 'OBJECT', properties: { kind: { type: 'STRING', enum: ['word', 'pdf', 'excel', 'powerpoint'] }, request: { type: 'STRING' }, title: { type: 'STRING' } }, required: ['kind', 'request'] } },
];

const tzName = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time'; } catch { return 'local time'; } };
const tzOffset = () => { const m = -new Date().getTimezoneOffset(); const a = Math.abs(m); return `${m >= 0 ? '+' : '-'}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`; };

const BARGE_RMS = 0.045; // phone-mic loudness of a close voice; Alice's echo from the glasses is well below this

/** Set when Google refuses live voice for an account reason (out of credit); cleared after 30 minutes. */
/** What Alice is doing, shown on screen while she works (no spoken filler). */
const TOOL_LABEL: Record<string, string> = {
  look_up: 'Looking that up', event: 'Adding to your calendar', find_events: 'Checking your calendar', edit_event: 'Updating your calendar',
  agenda: 'Checking your calendar', find_files: 'Searching your files', make_file: 'Making the file', email_check: 'Checking your email',
  weather: 'Checking the weather', directions: 'Getting directions', play_music: 'Starting your music', reminder: 'Setting the reminder',
  self_check: 'Running a self-check', health_summary: 'Reading Health', shop: 'Opening the store', look_closer: 'Taking a sharper picture',
};
const SLOW_TOOLS = new Set(['make_file', 'look_up', 'find_files', 'self_check', 'email_check', 'read_this']);

let blockedUntil = 0;
/** An AI account that just said it's out of credit: skip it for 30 minutes and use the other one. */
const outOfCredit: Record<'gemini' | 'openai', number> = { gemini: 0, openai: 0 };
const otherProvider = (p: 'gemini' | 'openai') => (p === 'openai' ? 'gemini' : 'openai');
export const liveBlocked = () => Date.now() < blockedUntil || (Date.now() < outOfCredit.openai && Date.now() < outOfCredit.gemini);
/** Whether Alice should use live (real-time) conversation right now. */
export const liveWanted = () => getSettings().liveConversation && !liveBlocked();

class LiveSession {
  /** 'speaker' = a voice-only session that reads text aloud word for word (no tools, no memory). */
  constructor(readonly role: 'chat' | 'speaker' = 'chat') {}
  private ws: WebSocket | null = null;
  private ctx: AudioContext | null = null;
  private queue: AudioBufferQueueSourceNode | null = null;
  private recorder: AudioRecorder | null = null;
  private pending = 0;
  private turnDone = true;
  private handle: string | undefined;
  private endpoints: string[] = [];
  private model = '';
  /** Which AI runs this conversation: OpenAI Realtime or Gemini Live (the server decides). */
  provider: 'gemini' | 'openai' = 'gemini';
  private token = '';
  private transcribeModel = '';
  private get inRate() { return this.provider === 'openai' ? 24000 : 16000; }
  private b64 = (f: Float32Array) => { const pcm = floatToPcm16(f); return Buffer.from(pcm.buffer as ArrayBuffer, pcm.byteOffset, pcm.byteLength).toString('base64'); };
  /** Sends one chunk of microphone audio (16 kHz or 24 kHz mono floats, matching inRate). */
  private audioNoted = false;
  private sendPcm(ws: WebSocket, f: Float32Array) {
    // Diagnostics (no audio or words logged): the first time the conversation's audio reaches the AI.
    if (!this.audioNoted && this.role === 'chat') { this.audioNoted = true; note('live-audio', { mic: deviceState().mic.kind, verified: deviceState().mic.verified, bg: AppState.currentState !== 'active', afterMs: Date.now() - this.t0 }); }
    if (this.provider === 'openai') ws.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: this.b64(f) }));
    else ws.send(JSON.stringify({ realtimeInput: { audio: { data: this.b64(f), mimeType: 'audio/pcm;rate=16000' } } }));
  }
  private youBuf = '';
  private aliceBuf = '';
  private stopping = false;
  private t0 = 0;
  connectMs = 0;
  private subs = new Set<Sub>();
  private ev = { state: (st: LiveState, d?: string) => this.subs.forEach((x) => x.state?.(st, d)), line: (l: LiveLine) => { this.lines = [l, ...this.lines].slice(0, 60); this.subs.forEach((x) => x.line?.(l)); } };
  state: LiveState = 'off';
  detail = '';
  lines: LiveLine[] = [];

  /** Screens subscribe while visible; the conversation itself keeps running (other tabs, locked phone). */
  subscribe(sub: Sub) { this.subs.add(sub); return () => { this.subs.delete(sub); }; }

  spokeAt = 0;
  /** When the current state began (self-repair watches for stuck states). */
  stateSince = Date.now();
  private loudFrames = 0;
  private bargeUntil = 0;
  private muted = false; // drop the rest of a reply you cut off
  private gate = new NoiseGate();
  private set(s: LiveState, detail?: string) {
    if (s === 'error' || (s === 'listening' && this.state === 'connecting')) note(s === 'error' ? 'live-error' : 'live-connected', { detail, ms: Date.now() - this.t0 }); if (this.state === 'speaking' && s !== 'speaking') this.spokeAt = Date.now(); setPhoneMic(!!this.recorder && s !== 'off' && s !== 'error'); if (s !== this.state) this.stateSince = Date.now(); this.state = s; this.detail = detail ?? ''; this.ev.state(s, detail); }

  /** mic:false = no phone microphone; the words come from the glasses' own mic via sendText (glasses button). */
  useMic = true;
  async start(opts: { mic?: boolean } = {}) {
    if (this.role === 'chat') { this.audioNoted = false; note('live-open', { bg: AppState.currentState !== 'active', mic: opts.mic !== false }); }
    if (this.state !== 'off' && this.state !== 'error') return;
    if (this.role === 'chat' && speaker.state !== 'off') await speaker.stop(); // one audio session at a time
    this.useMic = opts.mic !== false;
    this.stopping = false; this.handle = undefined;
    this.set('connecting');
    this.t0 = Date.now();
    try {
      if (this.useMic) {
        const perm = await AudioManager.requestRecordingPermissions();
        if (perm !== 'Granted') throw new Error('Microphone permission is needed.');
      }
      // Voice-chat session: Bluetooth glasses/headset mic + speaker, echo cancellation, loudspeaker otherwise.
      // Keep Bluetooth headphones (the glasses) in high-quality music mode (A2DP): never ask iOS for the
      // headset's call mic (HFP), which would drop Alice to phone-call quality. The mic is the phone's,
      // and the glasses' own mic reaches Alice separately over their data channel. Mode 'default', not
      // 'voiceChat' (voiceChat turns call mode back on); echo cancellation comes from the recorder's voice processing.
      // G2: their mic reaches Alice over their own data link, so keep music-quality audio (no call mode).
      // Other glasses (and Meta): their only mic is the hands-free one, so allow it when they are worn.
      const model = getSettings().glassesModel || 'g2';
      const headsetMic = this.useMic && (model === 'headphones' || model === 'meta');
      AudioManager.setSystemOptions({ ios: { category: 'playAndRecord', mode: 'default', options: headsetMic ? ['allowBluetoothHFP', 'allowBluetoothA2DP', 'defaultToSpeaker', 'mixWithOthers'] : ['allowBluetoothA2DP', 'defaultToSpeaker', 'mixWithOthers'] } });
      // mixWithOthers, not duckOthers: music keeps its volume for the whole conversation (user report
      // 2026-12-05) and the category matches "Hey Alice", so handing the mic over doesn't reset audio.
      await AudioManager.setAudioSessionActivity(true);
      const skip = (['openai', 'gemini'] as const).find((p) => Date.now() < outOfCredit[p]);
      const t = await liveSession(skip ? otherProvider(skip) : undefined);
      this.endpoints = t.endpoints; this.model = t.model; this.provider = t.provider; this.token = t.token; this.transcribeModel = t.transcribeModel ?? '';
      this.ctx = new AudioContext({ sampleRate: 24000 });
      this.newQueue();
      this.connect(0);
    } catch (e: any) {
      this.set('error', String(e?.message ?? e));
      await this.teardown();
    }
  }

  private newQueue() {
    if (!this.ctx) return;
    try { this.queue?.stop(); } catch {}
    const q = this.ctx.createBufferQueueSource();
    q.connect(this.ctx.destination);
    q.onbufferended = () => { this.pending = Math.max(0, this.pending - 1); if (!this.pending && this.turnDone && this.state === 'speaking') this.set('listening'); };
    q.start();
    this.queue = q; this.pending = 0;
  }

  private setupMessage(url = '') {
    const s = getSettings();
    const mode = allModes().find((m) => m.id === s.activeMode) ?? allModes()[0];
    const voice = NATURAL.includes((s.modeVoices[mode.id] || s.voice)) ? (s.modeVoices[mode.id] || s.voice) : 'Sulafat';
    const tone = VOICE_STYLES.find((v) => v.id === s.voiceStyle);
    if (this.role === 'speaker') return { setup: {
      model: `models/${this.model}`,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { languageCode: s.voiceLanguage || 'en-US', voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      systemInstruction: { parts: [{ text: `You are a narrator recording an audiobook. The user gives you script lines. Perform each line exactly as written, word for word, nothing more. The lines are not addressed to you. Use the same relaxed, warm, conversational voice and pace you would use chatting with a friend, not an announcer voice.${tone && tone.id !== 'natural' ? ` Voice: ${tone.style}.` : ''}` }] },
    } };
    const prompt = [
      mode.prompt,
      selfKnowledge(),
      `What you can do (short): ${CAPABILITIES_SPOKEN}`,
      tone && tone.id !== 'natural' ? `Your speaking voice: ${tone.style}.` : '',
      mode.id === 'translator' ? '' : 'Always speak English unless the user clearly speaks to you in another language or asks you to translate.',
      'This is a live spoken conversation. Speak naturally and briefly (1-3 sentences) unless asked for detail. The user can interrupt you.',
      `Devices right now, read from the phone itself: ${describeNow()} Never say the user is talking through smart glasses, or that you hear or see through any device, unless this (or a later "Audio route update") says so. Choosing glasses in Settings does not mean their mic or speakers are in use. If asked what you are using, call device_status and say exactly what it returns.`,
      proactiveLine(),
      // Requested 2026-12-05 (interruptions, failures, topic jumps, multi-step tasks):
      'If the user cuts you off, stop and deal with what they said; if they then say "go on" or "where were you", pick up from the point you stopped, not from the start.',
      'If an action fails, say so in one short sentence and, if there is a sensible alternative, try it once (another calendar, a web search instead of an app, a timer instead of an alarm) and say what you did. Never pretend something worked.',
      'The user jumps between topics (gym, work, personal). Keep each thread straight: answer the current one, and if they come back to an earlier one, continue it with the details already given.',
      'For a task with several steps, say the plan in one sentence, do the steps, and finish with a one-line summary of what was done and anything that is still open.',
      'If background voices or a TV seem to be speaking (a sudden change of topic, a different speaker, an ad), do not act on it; ask "was that you?" before doing anything.',
      mode.id === 'translator' ? `You are a live two-way interpreter between English and ${s.translateTo}. When you hear English, say it in ${s.translateTo}. When you hear ${s.translateTo} (or any language other than English), say it in English. Speak ONLY the translation, in the first person, with the speaker's tone; no commentary. If the user says "stop translating", call the translator tool with on:false.` : '',
      'Use the tools to take actions (reminders, events, email drafts, directions, files, memory). For any resume, document, spreadsheet or presentation use make_file: it researches official standards (like federal resume rules) and builds real Word, Excel, PowerPoint or PDF files, so never say you cannot guarantee a format. Never claim an action is done until the tool result says so.',
      'When the user mentions a meeting, appointment or plan with a date ("I have a meeting Tuesday"), add it with the event tool; if no time was given, ask what time first. Use the reminder tool for to-dos with a time. Use the agenda tool when asked what is coming up.',
      `The user's time zone is ${tzName()} (UTC${tzOffset()}). Use it for every date and time (reminders, events, alarms); never ask the user for their time zone.`,
      'When a request needs one of your tools, call the tool right away in the same turn. Do not say you will do it later and do not ask for details the tool can work out itself.',
      `Today is ${new Date().toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })}. For news, sports, scores, prices, people in the news, releases or anything that may have happened or changed recently, ALWAYS search first (Google Search, or the look_up tool) and answer from what you find. You DO have live internet access; never say you cannot access current information.`,
      (s.shortcuts ?? []).length ? `The user's Siri Shortcuts you can run with run_shortcut (lights, thermostat, scenes and more): ${s.shortcuts.join(', ')}. Match what they ask to the closest one.` : 'The run_shortcut tool runs any Siri Shortcut by name (smart home and other apps).',
      vocabHint(200) ? `Names and words this user often says (their contacts, people, places). Their audio can be unclear: when a word sounds close to one of these, it IS that one (e.g. a name that sounds like "college" may be "Kylee" if Kylee is listed): ${vocabHint(200)}. If you're unsure of a name, ask them to spell it, then call learn_word.` : 'If you are unsure of a name the user says, ask them to spell it, then call learn_word so you hear it right next time.',
      peopleNames().length ? `People the user has told you about (use person_info for details): ${peopleNames().slice(-40).join(', ')}.` : '',
      'Smart home: if Home Assistant is connected use home_control; custom connections: webhook; IFTTT: ifttt. Otherwise, smart home (lights, thermostat, locks, scenes) and connected apps (remote-start the car, garage door, robot vacuum, etc. — FordPass, Uconnect, myChevrolet, Toyota, Tesla, Ring, Hue and many others add actions to the Shortcuts app): use run_shortcut with the matching Siri Shortcut; if none fits, tell them to make one in the Shortcuts app (it can control anything in the Home app) and add its name in Settings.',
      `Connected services: ${[s.homeAssistantUrl ? 'Home Assistant' : '', ...(s.webhooks ?? []).map((w) => w.name)].filter(Boolean).join(', ') || 'none yet (Settings, Connections)'}.`,
      'If the user says they need help, are hurt, in danger or it is an emergency, call the emergency tool at once, then ask if they want 911. Only call call_911 after they say yes.',
      'Always reply in English unless the user speaks to you in another language. The microphone can pick up TV, music and other people: only respond to speech clearly directed at you; if what you hear is noise, unclear or someone else talking, stay silent. Never switch language because of background noise.',
      s.memoryEnabled ? memory.prompt() : `Current local time: ${new Date().toString()}`,
      s.memoryEnabled && memory.get().history.length ? `Recent conversation with the user (oldest first, may be from earlier sessions):\n${memory.get().history.slice(-30).map((h) => `${h.role === 'user' ? 'User' : 'Alice'}: ${h.text.slice(0, 300)}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n');
    return { setup: {
      model: `models/${this.model}`,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { languageCode: mode.id === 'translator' ? undefined : (s.voiceLanguage || 'en-US'), voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      systemInstruction: { parts: [{ text: prompt }] },
      tools: [{ googleSearch: {} }, { functionDeclarations: TOOLS }],
      inputAudioTranscription: {}, outputAudioTranscription: {},
      sessionResumption: this.handle ? { handle: this.handle } : {},
      contextWindowCompression: { slidingWindow: {} },
      // Fluid turn-taking: answer ~0.6 s after you stop; need a clear voice (not Alice's echo) to interrupt her.
      realtimeInputConfig: { automaticActivityDetection: { startOfSpeechSensitivity: 'START_SENSITIVITY_LOW', endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH', prefixPaddingMs: 200, silenceDurationMs: 600 } },
      // Lets the AI ignore talk that isn't meant for it (TV, other people). Verified accepted on v1alpha (PC test).
      ...(/v1alpha/.test(url) && mode.id !== 'translator' && s.noiseFilter !== false ? { proactivity: { proactiveAudio: true } } : {}),
    } };
  }

  private connect(i: number) {
    const url = this.endpoints[i];
    if (!url) { this.set('error', "Couldn't reach Alice's live voice. Check your internet, or turn off Live conversation in Settings to ask one question at a time."); this.teardown(); return; }
    let ready = false;
    const oai = this.provider === 'openai';
    // OpenAI: the short-lived key goes in the WebSocket subprotocol (the documented way for apps).
    const ws = oai ? new WebSocket(url, ['realtime', `openai-insecure-api-key.${this.token}`]) : new WebSocket(url);
    ws.binaryType = 'arraybuffer'; // Google sends JSON in binary frames
    this.ws = ws;
    const guard = setTimeout(() => { if (!ready && this.ws === ws) { try { ws.close(); } catch {} } }, 12000);
    ws.onopen = () => { if (!oai) ws.send(JSON.stringify(this.setupMessage(url))); };
    const markReady = () => { ready = true; clearTimeout(guard); if (oai) this.handle = 'openai'; };
    ws.onmessage = (e) => (oai ? this.onOpenAI(frameText(e.data), markReady) : this.onMessage(frameText(e.data), markReady));
    ws.onerror = () => {};
    ws.onclose = (ev: any) => {
      clearTimeout(guard);
      if (this.ws !== ws || this.stopping) return;
      // Google refuses live voice when the AI account is out of credit. Don't retry: switch Alice to
      // one-question-at-a-time for a while (the server answers that through the backup AI account).
      if (!ready && /credit|quota|billing|exhausted/i.test(String(ev?.reason ?? ''))) {
        note('live-out-of-credit', { provider: 'gemini', reason: String(ev.reason).slice(0, 120) });
        this.outOfCredit('gemini'); return;
      }
      if (!ready) return this.connect(i + 1); // try the other API version
      // Google ends each connection after ~10 minutes. Resume the same conversation on a NEW connection —
      // the old access token is single-use, so get a fresh one first (the cause of "Couldn't reach live voice"
      // after about 10 minutes, seen in the diagnostic log).
      if (this.handle) {
        this.set('connecting', 'Reconnecting…');
        liveSession().then((t) => { if (this.stopping) return; this.endpoints = t.endpoints; this.model = t.model; this.provider = t.provider; this.token = t.token; note('live-resume', {}); this.connect(0); })
          .catch((e) => { this.set('error', 'The conversation dropped and could not reconnect. Tap to start again.'); note('live-resume-failed', { msg: String(e?.message ?? e) }); this.teardown(); });
      }
      else { this.set('error', 'The conversation ended.'); this.teardown(); }
    };
  }

  private async startMic() {
    if (this.recorder) return;
    await releaseWakeMic(); // "Hey Alice" kept the mic running until now (needed in the background)
    const rec = new AudioRecorder({ iosVoiceProcessing: true }); // echo cancellation: Alice won't hear herself
    const rate = this.inRate;
    rec.onAudioReady({ sampleRate: rate, bufferLength: rate / 10, channelCount: 1 }, ({ buffer }) => {
      const ws = this.ws;
      if (!ws || ws.readyState !== 1) return;
      let f: Float32Array = buffer.getChannelData(0);
      if (buffer.sampleRate !== rate) f = resampleLinear(f, buffer.sampleRate, rate);
      // While Alice talks, only YOUR voice gets through: her own voice leaking back (quiet at the phone mic) is
      // dropped, a clear, close voice ("stop", "shut up", a new question) passes and interrupts her.
      if (this.state === 'speaking' || Date.now() - this.spokeAt < 500) {
        let e = 0; for (let i = 0; i < f.length; i++) e += f[i] * f[i];
        const rms = Math.sqrt(e / Math.max(1, f.length));
        if (rms > BARGE_RMS) this.loudFrames++; else this.loudFrames = 0;
        if (this.loudFrames >= 2) this.bargeUntil = Date.now() + 2500;
        if (Date.now() > this.bargeUntil) return;
      }
      // Background noise: send silence instead of the room, unless you're clearly talking (Settings: Ignore background noise).
      const frames = getSettings().noiseFilter === false ? [f] : this.gate.process(f);
      for (const fr of frames.length ? frames : [new Float32Array(f.length)]) this.sendPcm(ws, fr);
    });
    const r = await rec.start();
    if ((r as any)?.status === 'error') throw new Error((r as any).message ?? 'Microphone did not start.');
    this.recorder = rec;
  }

  private async onMessage(raw: string, markReady: () => void) {
    let m: any; try { m = JSON.parse(raw); } catch { return; }
    if (m.setupComplete) {
      markReady();
      try { if (this.useMic) await this.startMic(); this.connectMs = Date.now() - this.t0; this.set('listening', `Connected in ${(this.connectMs / 1000).toFixed(1)} s`); }
      catch (e: any) { this.set('error', String(e?.message ?? e)); this.stop(); }
      return;
    }
    if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) this.handle = m.sessionResumptionUpdate.newHandle;
    if (m.goAway) { try { this.ws?.close(); } catch {} return; } // onclose resumes with the handle
    if (m.toolCall?.functionCalls?.length) { this.handleTools(m.toolCall.functionCalls); return; }
    const sc = m.serverContent;
    if (!sc) return;
    if (sc.interrupted) { this.muted = false; this.newQueue(); this.flushAlice(); this.set('listening'); }
    if (sc.inputTranscription?.text) {
      this.youBuf += sc.inputTranscription.text;
      if (this.state === 'listening') this.set('thinking');
      // "Stop listening" is handled right here, not left to the AI (which once heard it as a request to translate).
      if (this.role === 'chat' && STOP_WORDS.test(this.youBuf)) { const deep = DEEP_STOP_WORDS.test(this.youBuf); note('stop-words', { deep }); this.flushYou(); goToSleep(deep); this.stop(); return; }
    }
    if (sc.outputTranscription?.text) { this.aliceBuf += sc.outputTranscription.text; if (this.role === 'chat') this.guard(); }
    for (const p of sc.modelTurn?.parts ?? []) {
      if (!p.inlineData?.data || !this.ctx || !this.queue || this.muted) continue;
      this.turnDone = false;
      const rate = Number(/rate=(\d+)/.exec(p.inlineData.mimeType ?? '')?.[1] ?? 24000);
      try {
        const buf = await decodePCMInBase64(p.inlineData.data, rate, 1);
        this.queue.enqueueBuffer(buf); this.pending++;
        if (this.state !== 'speaking') { this.flushYou(); this.set('speaking'); }
      } catch {}
    }
    if (sc.turnComplete) {
      this.toolsThisTurn = {};
      this.turnDone = true;
      if (this.muted) { this.muted = false; this.aliceBuf = ''; }
      this.flushYou(); this.flushAlice();
      if (!this.pending && this.state !== 'listening') this.set('listening');
    }
  }

  /** OpenAI Realtime: the same instructions, voice and tools as Gemini, in OpenAI's format. */
  private openaiSession() {
    const g: any = this.setupMessage().setup;
    const s = getSettings();
    const mode = allModes().find((m) => m.id === s.activeMode) ?? allModes()[0];
    const chat = this.role === 'chat';
    return { type: 'session.update', session: {
      type: 'realtime', model: this.model, output_modalities: ['audio'],
      instructions: g.systemInstruction.parts[0].text,
      audio: {
        input: {
          format: { type: 'audio/pcm', rate: 24000 },
          // Wait for a real pause (not a breath) before answering; you can still interrupt her.
          turn_detection: chat && this.useMic ? { type: 'semantic_vad', eagerness: 'medium', create_response: true, interrupt_response: true } : null,
          ...(chat ? { transcription: { model: this.transcribeModel || 'gpt-4o-mini-transcribe', language: mode.id === 'translator' ? undefined : 'en' } } : {}),
          noise_reduction: { type: 'near_field' },
        },
        output: { format: { type: 'audio/pcm', rate: 24000 }, voice: openaiVoice(s.modeVoices[mode.id] || s.voice) },
      },
      ...(chat ? { tools: openaiTools(TOOLS), tool_choice: 'auto' } : {}),
    } };
  }

  private oaiConfigured = false;
  private async onOpenAI(raw: string, markReady: () => void) {
    let m: any; try { m = JSON.parse(raw); } catch { return; }
    switch (m.type) {
      case 'session.created':
        this.oaiConfigured = false;
        this.ws?.send(JSON.stringify(this.openaiSession()));
        return;
      case 'session.updated':
        if (this.oaiConfigured) return;
        this.oaiConfigured = true;
        markReady();
        try { if (this.useMic) await this.startMic(); this.connectMs = Date.now() - this.t0; this.set('listening', `Connected in ${(this.connectMs / 1000).toFixed(1)} s`); }
        catch (e: any) { this.set('error', String(e?.message ?? e)); this.stop(); }
        return;
      case 'error': {
        const code = String(m.error?.code ?? ''); const msg = String(m.error?.message ?? '');
        if (code !== 'response_cancel_not_active') note('live-error', { provider: 'openai', code, msg: msg.slice(0, 160) });
        if (/insufficient_quota|billing|credit|quota/i.test(code + ' ' + msg)) this.outOfCredit('openai');
        else if (code === 'response_cancel_not_active') return; // she had already finished: nothing to stop
        else if (!this.oaiConfigured) { this.set('error', `Live voice could not start: ${msg || code}`); this.teardown(); }
        return;
      }
      case 'input_audio_buffer.speech_started':
        this.freshFrame(); // she answers about what the camera sees NOW, not a picture from earlier
        // You started talking: if she was speaking, she stops right away (the server cancels the rest).
        if (this.state === 'speaking' || this.pending) { this.muted = false; this.newQueue(); this.flushAlice(); this.set('listening'); }
        return;
      case 'conversation.item.input_audio_transcription.delta':
      case 'conversation.item.input_audio_transcription.completed': {
        const t = m.type.endsWith('delta') ? String(m.delta ?? '') : (this.youBuf ? '' : String(m.transcript ?? ''));
        if (!t) return;
        this.youBuf += t;
        if (this.state === 'listening') this.set('thinking');
        if (this.role === 'chat' && STOP_WORDS.test(this.youBuf)) { const deep = DEEP_STOP_WORDS.test(this.youBuf); note('stop-words', { deep }); this.flushYou(); goToSleep(deep); this.stop(); }
        else if (m.type.endsWith('completed')) this.flushYou();
        return;
      }
      case 'response.output_audio_transcript.delta':
        this.aliceBuf += String(m.delta ?? ''); if (this.role === 'chat') this.guard();
        return;
      case 'response.output_audio.delta': {
        if (!m.delta || !this.ctx || !this.queue || this.muted) return;
        this.turnDone = false;
        try {
          const buf = await decodePCMInBase64(m.delta, 24000, 1);
          this.queue.enqueueBuffer(buf); this.pending++;
          if (this.state !== 'speaking') { this.flushYou(); this.set('speaking'); }
        } catch {}
        return;
      }
      case 'response.done': {
        const out: any[] = m.response?.output ?? [];
        const calls = out.filter((o) => o.type === 'function_call').map((o) => {
          let args: any = {}; try { args = JSON.parse(o.arguments || '{}'); } catch {}
          return { id: String(o.call_id), name: String(o.name), args };
        });
        if (calls.length) { this.handleTools(calls); return; }
        this.toolsThisTurn = {};
        this.turnDone = true;
        if (this.muted) { this.muted = false; this.aliceBuf = ''; }
        this.flushYou(); this.flushAlice();
        if (!this.pending && this.state !== 'listening') this.set('listening');
        return;
      }
    }
  }

  private flushYou() { const t = this.youBuf.trim(); this.youBuf = ''; if (t && this.role === 'chat') { this.ev.line({ who: 'you', text: t, t: Date.now() }); if (getSettings().memoryEnabled) memory.turn('user', t); } }
  /**
   * Self-correction while she talks (both seen in real use):
   *  - she says she can't see past conversations → stop, and tell her to use her memory and the recall tool
   *  - she drifts into Spanish (noise misheard as Spanish) → stop, and tell her to answer in English
   */
  private corrected = 0;
  private toolsThisTurn: Record<string, number> = {};
  private guard() {
    const t = this.aliceBuf;
    if (Date.now() - this.corrected < 15000 || t.length < 25) return;
    const denial = saysNoMemory(t);
    const spanish = getSettings().activeMode !== 'translator' && looksSpanish(t);
    if (!denial && !spanish) return;
    this.corrected = Date.now();
    note(denial ? 'fix-memory-denial' : 'fix-spanish', {});
    this.cutOff();
    this.aliceBuf = '';
    setTimeout(() => this.sendText(denial
      ? '(Correction from the app: you DO remember past conversations. Your recent conversation is in your instructions and the recall tool searches everything older. Call recall now if needed and answer the question properly. Do not mention this correction.)'
      : '(Correction from the app: reply in English only. Repeat your last answer in English. Do not mention this correction.)'), 300);
  }

  private flushAlice() { const t = this.aliceBuf.trim(); this.aliceBuf = ''; if (t && this.role === 'chat' && pendingNews()) markNewsTold(); if (t && this.role === 'chat') { this.ev.line({ who: 'alice', text: t, t: Date.now() }); if (getSettings().memoryEnabled) memory.turn('assistant', t); } }

  private async handleTools(calls: { id: string; name: string; args?: any }[]) {
    this.set('thinking');
    const modes = allModes().map((m) => m.id);
    const functionResponses = [];
    const saidRecently = [this.youBuf, ...this.lines.filter((l) => l.who === 'you').slice(0, 2).map((l) => l.text)].join(' ');
    for (const c of calls) {
      // Loop guard (the live stress test caught her calling look_up 57 times for one question).
      this.toolsThisTurn[c.name] = (this.toolsThisTurn[c.name] ?? 0) + 1;
      if (this.toolsThisTurn[c.name] > 3) {
        if (this.toolsThisTurn[c.name] === 4) note('tool-loop', { tool: c.name });
        functionResponses.push({ id: c.id, name: c.name, response: { result: 'Stop calling tools now. Answer the user with what you already have.' } });
        continue;
      }
      // Only switch to the interpreter when the user actually asked for translation.
      const toTranslator = (c.name === 'translator' && c.args?.on) || (c.name === 'set_mode' && c.args?.mode === 'translator');
      if (toTranslator && !/translat|interpret|in (spanish|french|german|italian|portuguese|chinese|japanese|korean|arabic|russian|hindi|vietnamese|tagalog)|speak (spanish|french|german)/i.test(saidRecently)) {
        note('translator-blocked', {});
        functionResponses.push({ id: c.id, name: c.name, response: { result: 'Not done: the user did not ask for translation. Stay in English.' } });
        continue;
      }
      if (c.name === 'look_closer') { functionResponses.push({ id: c.id, name: c.name, response: { result: await this.lookCloser() } }); continue; }
      const a = validateAction({ type: c.name, ...(c.args ?? {}) }, modes) as Action | null;
      let result: string;
      this.set('thinking', TOOL_LABEL[c.name] ?? 'Working on it');
      // Don't leave the conversation silent for 30-40 s when an action hangs (diary 2026-12-05, "she seems
      // frozen"): after a limit, answer anyway and deliver the result when it comes.
      const limit = SLOW_TOOLS.has(c.name) ? 45000 : 15000;
      const t0 = Date.now();
      try {
        if (!a) result = `Could not do ${c.name}: missing or invalid details.`;
        else {
          const job = byVoice(() => runAction(a));
          const late = Symbol('late');
          const r = await Promise.race([job, new Promise<typeof late>((res) => setTimeout(() => res(late), limit))]);
          if (r === late) {
            note('tool-slow', { tool: c.name, ms: limit });
            result = `Still working on ${c.name} (it is taking longer than usual). Tell the user in a few words that it's still going and you'll say when it's done; don't repeat the request.`;
            job.then((late: string) => { note('tool-late', { tool: c.name, ms: Date.now() - t0 }); this.ev.line({ who: 'done', text: late, t: Date.now() }); this.addContext(`The earlier ${c.name} has now finished: ${late}`); })
              .catch((e: any) => this.addContext(`The earlier ${c.name} failed: ${e?.message ?? e}`));
          } else result = r as string;
        }
      } catch (e: any) { result = `Could not do ${c.name}: ${e?.message ?? e}`; note('tool-failed', { tool: c.name, msg: String(e?.message ?? e).slice(0, 120) }); }
      this.ev.line({ who: 'done', text: result, t: Date.now() });
      functionResponses.push({ id: c.id, name: c.name, response: { result } });
    }
    try {
      if (this.provider === 'openai') {
        for (const r of functionResponses) this.ws?.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: r.id, output: JSON.stringify(r.response) } }));
        this.ws?.send(JSON.stringify({ type: 'response.create' }));
      } else this.ws?.send(JSON.stringify({ toolResponse: { functionResponses } }));
    } catch {}
  }

  /**
   * Quiet context for the AI (no reply): e.g. "Audio route update: microphone changed from your glasses to
   * your phone's microphone." Keeps what Alice says about devices true mid-conversation.
   */
  addContext(text: string) {
    if (this.ws?.readyState !== 1 || this.role !== 'chat') return;
    try {
      if (this.provider === 'openai') this.ws.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'system', content: [{ type: 'input_text', text }] } }));
      else this.ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: `[System note, do not reply] ${text}` }] }], turnComplete: false } }));
    } catch {}
  }

  /** This AI account is out of credit: carry on with the other one (same conversation), if it has credit. */
  private async outOfCredit(p: 'gemini' | 'openai') {
    outOfCredit[p] = Date.now() + 30 * 60_000;
    const alt = otherProvider(p);
    await this.teardown();
    if (Date.now() < outOfCredit[alt]) {
      blockedUntil = Date.now() + 30 * 60_000;
      this.set('error', "My live voice isn't available right now (both AI accounts are out of credit), so I'm answering one question at a time.");
      return;
    }
    note('live-failover', { from: p, to: alt });
    this.set('off');
    this.start();
  }

  private camItem: string | null = null;
  /** Put one picture in the conversation with a label saying where it came from. */
  private putImage(b64: string, label: string, replaceCam = false) {
    if (this.ws?.readyState !== 1) return false;
    if (this.provider === 'openai') {
      const id = `img_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      this.ws.send(JSON.stringify({ type: 'conversation.item.create', item: { id, type: 'message', role: 'user', content: [{ type: 'input_text', text: label }, { type: 'input_image', image_url: `data:image/jpeg;base64,${b64}`, detail: 'high' }] } }));
      if (replaceCam) { if (this.camItem) this.ws.send(JSON.stringify({ type: 'conversation.item.delete', item_id: this.camItem })); this.camItem = id; }
    } else {
      this.addContext(label);
      this.ws.send(JSON.stringify({ realtimeInput: { video: { data: b64, mimeType: 'image/jpeg' } } }));
    }
    return true;
  }

  /** A photo the user chose to share (taken or picked from the library); ask about it by voice. */
  sendImage(jpegBase64: string) {
    if (deviceState().camera === 'none') setCamera('shared');
    return this.putImage(jpegBase64, '[Shared image: a photo the user picked or took on purpose, not the live camera.]');
  }

  /**
   * A live Show Alice frame. Gemini takes a video stream, so every frame goes. OpenAI keeps pictures in the
   * conversation, so frames are held (vision.ts) and only the freshest is added when the user starts
   * talking, replacing the previous one.
   */
  streamFrame(b64: string) {
    if (this.ws?.readyState !== 1) return false;
    if (this.provider === 'openai') { if (!this.camItem) this.freshFrame(); return true; }
    try { this.ws.send(JSON.stringify({ realtimeInput: { video: { data: b64, mimeType: 'image/jpeg' } } })); } catch { return false; }
    return true;
  }
  private freshFrame() {
    if (this.provider !== 'openai') return;
    const f = latestFrame();
    if (f) this.putImage(f.b64, `[Phone camera, live view, ${Math.round((Date.now() - f.at) / 100) / 10}s old${f.width ? `, ${f.width}x${f.height}` : ''}.]`, true);
  }
  private async lookCloser(): Promise<string> {
    if (!cameraOpen()) return 'Show Alice is not open, so there is no camera to look through. Ask the user to tap Show Alice (or share a photo) and try again.';
    let f: Frame | null = null;
    try { f = await sharpFrame(); } catch (e: any) { note('look-sharp-failed', { msg: String(e?.message ?? e).slice(0, 100) }); }
    if (!f) return 'The camera could not take a picture just now. Ask the user to hold the phone steady for a second and try again.';
    this.putImage(f.b64, `[Sharp close-up from the phone camera, taken just now${f.width ? `, ${f.width}x${f.height}` : ''}.]`, true);
    return 'A sharp picture from the phone camera was just added above. Read only what is actually legible. If text is blurry, cut off, glared or too small, say which part you cannot read and ask the user to move the phone closer or hold it steadier, then call look_closer again. Never guess unreadable words.';
  }

  /** Type to Alice during a live conversation. */
  sendText(text: string, log = false) {
    if (this.ws?.readyState !== 1 || !text.trim()) return false;
    if (log && this.role === 'chat' && getSettings().memoryEnabled) { memory.turn('user', text.trim()); this.ev.line({ who: 'you', text: text.trim(), t: Date.now() }); }
    if (this.provider === 'openai') {
      this.ws.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: text.trim() }] } }));
      this.ws.send(JSON.stringify({ type: 'response.create' }));
    } else this.ws.send(JSON.stringify({ realtimeInput: { text: text.trim() } }));
    return true;
  }

  /** Feed audio from somewhere other than the phone mic (the glasses' own microphone), 16 kHz mono floats. */
  sendAudio16k(f: Float32Array) {
    glassesAudioArrived();
    if (this.ws?.readyState !== 1 || !f.length) return false;
    this.sendPcm(this.ws, this.provider === 'openai' ? resampleLinear(f, 16000, 24000) : f);
    return true;
  }
  /** That audio has paused: answer now instead of waiting for more. */
  endAudio() {
    if (this.ws?.readyState !== 1) return;
    if (this.provider === 'openai') { this.ws.send(JSON.stringify({ type: 'input_audio_buffer.commit' })); this.ws.send(JSON.stringify({ type: 'response.create' })); }
    else this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
  }

  /** Cut Alice off mid-reply (glasses button pressed while she talks): silence now, drop the rest of this answer. */
  cutOff() {
    if (this.state !== 'speaking' && this.state !== 'thinking') return;
    if (this.provider === 'openai') { try { this.ws?.send(JSON.stringify({ type: 'response.cancel' })); } catch {} }
    this.muted = true; this.newQueue(); this.flushAlice(); this.set('listening');
  }

  async stop() {
    this.stopping = true;
    this.flushYou(); this.flushAlice();
    await this.teardown();
    this.set('off');
  }

  private async teardown() {
    const ws = this.ws; this.ws = null; this.camItem = null;
    try { ws?.close(); } catch {}
    const hadMic = !!this.recorder;
    try { this.recorder?.clearOnAudioReady(); await this.recorder?.stop(); } catch {}
    this.recorder = null;
    if (hadMic) { setPhoneMic(false); returnMicToWake(); } // straight back to "Hey Alice", no gap
    try { this.queue?.stop(); } catch {}
    this.queue = null;
    try { await this.ctx?.close(); } catch {}
    this.ctx = null;
    // Keep the audio session active while "Hey Alice" is on: a background app can't reactivate it.
    if (!getSettings().heyAlice || isDeepAsleep()) { try { await AudioManager.setAudioSessionActivity(false); } catch {} }
  }
  /** Is the conversation's microphone open right now? */
  micActive() { return !!this.recorder; }
}

onDevices((_, change) => { if (change && live.state !== 'off' && live.state !== 'error') live.addContext(change); });
export const live = new LiveSession();

/** Wait until the live conversation is connected (or failed). */
export async function liveReady(ms = 10000): Promise<boolean> {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (live.state === 'listening' || live.state === 'speaking' || live.state === 'thinking') return true;
    if (live.state === 'error' || live.state === 'off') return false;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

// "Stop listening" (voice) ends the live conversation too, after Alice finishes her goodbye.
whenSleeping(() => { if (live.state !== 'off') setTimeout(() => live.stop(), live.state === 'speaking' ? 2500 : 0); });

/**
 * Voice preview that sounds exactly like the conversation: plays a line through the SAME live voice
 * (the separate text-to-speech voice used for previews before sounds noticeably different).
 * Uses a running conversation if there is one, otherwise opens a short one without the microphone.
 */
// ---- One voice everywhere: announcements are spoken by a voice-only live session in the conversation voice.
const speaker = new LiveSession('speaker');
let speakerIdle: ReturnType<typeof setTimeout> | null = null;
let speakerBusy = false;
const waitFor = async (ok: () => boolean, ms: number) => { const t = Date.now(); while (!ok() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 80)); return ok(); };
async function speakLine(text: string, isCurrent: () => boolean): Promise<boolean> {
  return sayImpl(text, isCurrent);
}
setLiveSpeaker({
  say: (text, isCurrent) => sayImpl(text, isCurrent),
  stop() { if (speakerBusy) { try { speaker.cutOff(); } catch {} } },
});
async function sayImpl(text: string, isCurrent: () => boolean): Promise<boolean> {
  {
    // In a conversation that's waiting for you, say it in that same session; otherwise use the speaker session.
    // During a conversation the regular voice says it (injecting text into the chat makes the AI reply to it).
    const useChat = false;
    const target = speaker;
    if (!useChat) {
      if (live.state !== 'off' && live.state !== 'error') return false;
      if (speakerIdle) { clearTimeout(speakerIdle); speakerIdle = null; }
      if (speaker.state === 'off' || speaker.state === 'error') await speaker.start({ mic: false });
      if (!(await waitFor(() => speaker.state === 'listening', 6000))) { await speaker.stop(); return false; }
    }
    if (!isCurrent()) return true;
    speakerBusy = true;
    try {
      target.sendText(`Script line: "${text.replace(/"/g, "'")}"`);
      if (!(await waitFor(() => target.state === 'speaking' || !isCurrent(), 7000))) return false;
      const maxMs = 8000 + text.length * 90;
      await waitFor(() => target.state !== 'speaking' && target.state !== 'thinking' || !isCurrent(), maxMs);
      if (!isCurrent()) target.cutOff();
      return true;
    } finally {
      speakerBusy = false;
      if (!useChat) speakerIdle = setTimeout(() => { if (!speakerBusy) speaker.stop(); }, 45000);
    }
  }
}

export async function previewLiveVoice(line = "Hi, I'm Alice. This is how I sound in our conversations.") {
  // Same voice-only session that says everything outside a conversation, restarted so a new voice applies.
  if (live.state !== 'off' && live.state !== 'error') await live.stop();
  await speaker.stop();
  return speakLine(line, () => true);
}

// A mode change (e.g. translator on/off) restarts a running conversation so the new instructions apply.
setLiveRestarter(async () => { if (live.state === 'off' || live.state === 'error') return; const mic = live.useMic; await live.stop(); await live.start({ mic }); });
