import Constants from 'expo-constants';
/**
 * Alice knows what she can do and what changed. After an update she mentions the new things once (at the start
 * of the next conversation, and on the Home screen), and "what's new?" / "what can you do now?" always works.
 * Add a line to RELEASES with every update.
 */
import * as Application from 'expo-application';
import { readJson, writeJson } from './storage';
import { getSettings } from './settings';

export const RELEASES: { version: string; date: string; items: string[] }[] = [
  { version: '0.28.1', date: '2026-12-05', items: [
    '"Hey Alice" comes back by itself after a phone call, Siri or another app interrupts it (it used to stay off until you opened Alice)',
    'Calendar: adding leave or events for different people is no longer flagged as a duplicate',
    'Memory keeps gym, work, health, home and family preferences apart, and uses each one only where it belongs',
    'Suggestions (Settings): Alice may mention one useful thing, like an event starting soon or a date she noticed that is not on your calendar. Light by default; she never acts on it without asking',
  ] },
  { version: '0.28.0', date: '2026-12-05', items: [
    'Change Alice\'s voice by asking: "switch to Cedar with a British accent", "talk faster". New styles: gravelly, dramatic, whisper',
    'Smoother conversations: she picks up where she was cut off, tries another way when something fails, keeps gym, work and personal topics apart, and asks "was that you?" when the TV talks',
    'Alice updates herself: new versions download over the internet and start the next time you open her (Settings > App updates). Only updates signed by you are accepted. Bigger changes still need Sideloadly',
  ] },
  { version: '0.27.3', date: '2026-12-05', items: [
    'Fixed: Alice closing as soon as she opened (since 0.25). The Take Notes banner called a function that was not loaded yet',
    'Fixed: a crash in "Hey Alice" when the microphone changed (Bluetooth or glasses connecting). If Alice hits a problem while starting, she now shows it on screen and sends it to her diagnostics log instead of closing',
    'Fixed: Alice closing as soon as she opened after sideloading (the iPhone download no longer carries the widget add-on or permissions a free Apple ID can\'t use)',
    '"Stop listening" ends the conversation and "Hey Alice" keeps working; say "turn the microphone off" to switch the mic off completely',
    'No more long silent pauses: Alice shows what she is doing on screen ("Checking your calendar… still here, 8 s"), and a slow action no longer freezes the conversation',
    'Calendar: she won\'t add the same event twice, and tells you when a new event overlaps another',
    'Workout mode: few words, timers and logging first, music left alone',
    'What Alice can use (Settings): every permission at a glance with a one-tap Fix; say "open my settings" to jump to Alice in the Settings app',
    'Files Alice makes are saved and she asks before opening them',
    'Health stays unavailable in the sideloaded build (a free Apple ID can\'t carry that permission); everything else works',
    'Clearer text, and the diagnostic log no longer sends the same entry twice',
  ] },
  { version: '0.26.1', date: '2026-12-05', items: [
    'If one AI account runs out of credit mid-conversation, Alice switches to the other one and keeps talking',
    'Music keeps its volume while you talk to Alice; "skip" keeps playing; "play my songs" and "play my Liked Songs" play your library and Favorite Songs',
    'Timers: Alice says "your timer is done" herself, no phone notification',
    'Self-check no longer cuts the conversation off; Alice can reach her server with the phone locked',
    'Show Alice a photo from your library ("look at this photo"); Excel files can be opened and searched',
    'Calendar events can span days: "an all-day trip Friday through Sunday" or "a conference Friday at 2 through Sunday at noon", and Alice reads back exactly what she saved',
    'Find and change calendar events: "find my dentist appointment next month", "when was my last eye exam?", "move my dentist appointment to Thursday at 3"',
    'Alice tells you truthfully which microphone, speaker and camera she is using, and notices when your glasses disconnect',
    'Show Alice sees much more clearly, uses the newest picture, and takes a sharp close-up when you say "read this"',
    '"Hey Alice" keeps working in the background after a conversation ends (the microphone is handed straight back instead of switching off)',
    'Find files by voice or text: choose folders in Settings, then say "find the receipt for the tires I bought last summer". Alice searches names and contents (PDF, Word, text, and scans on iPhone) on the phone and gives you an Open button',
    'Android: a "Alice is listening" notification keeps "Hey Alice" working in the background',
  ] },
  { version: '0.25.0', date: '2026-12-05', items: [
    'One-tap Alice: put Talk to Alice or Take Notes on your Action button, add Alice widgets to your Home and Lock Screen, and add Alice to Control Center',
    'Take Notes is rebuilt: it keeps recording with the phone locked, has Pause and Resume, saves the audio as it goes, and makes searchable notes with action items you can turn into reminders',
    'A recording timer on your Lock Screen with a Stop button',
    'Scan to Calendar: one photo, screenshot or PDF becomes all its events. Check and edit them, pick your shifts on a roster and the calendar to use, then save',
  ] },
  { version: '0.24.0', date: '2026-12-04', items: [
    'A new app icon and opening screen',
    'Home now shows what\'s next on your calendar, plus one-tap shortcuts: My day, Look, Remind me and Music',
    'Settings shows whether I can hear Hey Alice while you\'re in other apps',
  ] },
  { version: '0.23.0', date: '2026-12-04', items: [
    'My voice and brain now run on OpenAI, with new natural voices to pick from in Settings (Marin is the default)',
    'Real-time back-and-forth conversation works again, and you can still interrupt me any time',
  ] },
  { version: '0.22.0', date: '2026-12-04', items: [
    'Hey Alice is now on, so I can hear you while you use other apps or with the phone locked. Just don\'t swipe me closed',
    'If my main AI account runs out of credit, I automatically switch to the backup so I keep answering',
  ] },
  { version: '0.21.0', date: '2026-11-28', items: [
    'A more polished look: glass that catches the light, a gliding tab highlight, smooth screen changes and a soft tap you can feel',
    'If my live voice is ever unavailable, I keep going one question at a time instead of going quiet',
  ] },
  { version: '0.20.1', date: '2026-11-28', items: [
    'On iPhone Duo I now fill the whole inner screen instead of sitting in a small window',
    'When your phone is folded I show a clean glance screen: the time, me, what I just said, and one big Talk button',
    'Opened up, there is a side rail on the left and I stay ready to talk on the right',
  ] },
  { version: '0.20.0', date: '2026-11-27', items: [
    'I fit folding phones: open an iPhone Duo or Galaxy Z Fold and I spread out, with your screen on the left and me ready to talk on the right',
    'There is now an Android version of me for the Galaxy Z Fold and other Android phones',
  ] },
  { version: '0.19.3', date: '2026-11-27', items: [
    'Gmail is ready: tap Connect Gmail in Settings once, then ask me to check, read, reply to, send or archive email',
  ] },
  { version: '0.19.2', date: '2026-11-27', items: [
    'Fixed the big one: my abilities, instructions and your chosen voice were being ignored in conversations. Calls, self-check, memory, weather and everything else now work by voice',
    'Every build is now tested against my real AI with 34 everyday requests before it reaches you',
  ] },
  { version: '0.19.0', date: '2026-11-27', items: [
    'If I ever say I can\'t remember our past conversations, or slip into Spanish, I catch it and correct myself right away',
    'Hey Alice is steadier in the background',
    'When I read you something, it\'s in my normal conversation voice',
    'Gmail by voice, once you connect it in Settings',
  ] },
  { version: '0.18.2', date: '2026-11-27', items: [
    'I control Apple Music: play any song, artist, album or playlist in your library, pause, skip, go back, shuffle, and tell you what\'s playing',
  ] },
  { version: '0.18.1', date: '2026-11-27', items: [
    'Say good morning and I give you a full briefing: your day, weather, the drive to work, deadlines coming up and the news',
  ] },
  { version: '0.18.0', date: '2026-11-27', items: [
    'I can control your smart home through Home Assistant, IFTTT or your own webhooks (Settings, Connections)',
    'I read your Apple Health (sleep, steps, heart rate, workouts) if you install the Health version and allow it',
    'I coach workouts with the camera: counting reps and calling out form',
    'I spot deadlines and dates in your notes and conversations that aren\'t on your calendar yet',
    'I can explain what I did and why, and I tell you what\'s new after each update',
    'Long conversations no longer drop after about 10 minutes',
    'There\'s a tour of everything I can do in Settings',
  ] },
  { version: '0.16.0', date: '2026-11-26', items: [
    'Real Word, Excel, PowerPoint and PDF files that follow official standards like federal resumes',
    'I remember everything from past conversations and can look things up in them',
    'I open apps, shop for you, ignore background noise, and fix myself when something gets stuck',
  ] },
  { version: '0.15.0', date: '2026-11-26', items: [
    'Calendar events by voice no longer get stuck, and you can say undo',
    'Better at names you teach me, nearby place choices for directions, Hey Alice in the background',
  ] },
];

// The JavaScript's own version (from app.json, carried by over-the-air updates), not the installed app's.
export const appVersion = () => (Constants.expoConfig?.version as string | undefined) ?? Application.nativeApplicationVersion ?? RELEASES[0].version;

let freshUpdate: string[] | null = null;
/** Call once at app start: remembers which version you last used. */
export async function checkUpdated() {
  const v = appVersion();
  const st = await readJson<{ v: string; told: boolean }>('version.json', { v: '', told: true });
  if (st.v && st.v !== v) {
    freshUpdate = RELEASES.filter((r) => cmp(r.version, st.v) > 0 && cmp(r.version, v) <= 0).flatMap((r) => r.items);
    await writeJson('version.json', { v, told: false });
  } else if (!st.v) {
    // First version that tracks this: an existing user (already set up) gets told what's new once.
    const existing = !!getSettings().glassesModel;
    if (existing) freshUpdate = RELEASES[0].items;
    await writeJson('version.json', { v, told: !existing });
  }
  else if (!st.told) freshUpdate = RELEASES.find((r) => r.version === v)?.items ?? null;
}
const cmp = (a: string, b: string) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };

/** New since the last version the user had (until she has mentioned it once). */
export const pendingNews = () => freshUpdate;
export async function markNewsTold() { if (!freshUpdate) return; freshUpdate = null; await writeJson('version.json', { v: appVersion(), told: true }); }

export function whatsNewText(): string {
  const r = RELEASES.find((x) => x.version === appVersion()) ?? RELEASES[0];
  return `I'm version ${appVersion()}. New in this update: ${r.items.join('; ')}.`;
}

/** For Alice's own instructions: who she is right now. */
export function selfKnowledge(): string {
  const news = pendingNews();
  return [
    `You are Alice, version ${appVersion()}. Be self-aware: if asked what you can do, what changed, or how you work, answer from your tools and this list; call the capabilities or whats_new tools for details.`,
    news?.length ? `You were just updated. At the start of this conversation, briefly mention one or two of these new abilities in a sentence (only once), then help as usual: ${news.join('; ')}.` : '',
  ].filter(Boolean).join(' ');
}
