/** Settings Alice may change when you ask out loud (pure, unit-tested). Anything not listed here, such as server
 *  addresses, connected accounts, emergency contacts or confirmation rules, can only be changed by you on screen. */
import { responseLengths, responseStyles } from './responseStyleCore';

type Patch = Record<string, unknown>;
type Def = { about: string; read: (v: string) => { patch: Patch; said: string } | null };

const yes = /^(on|yes|true|enable|enabled|turn on|start|1)$/i, no = /^(off|no|false|disable|disabled|turn off|stop|0)$/i;
const flag = (key: string, label: string): Def => ({
  about: `${label}: on or off`,
  read: (v) => (yes.test(v) ? { patch: { [key]: true }, said: `${label} is on.` } : no.test(v) ? { patch: { [key]: false }, said: `${label} is off.` } : null),
});

export const VOICE_SETTINGS: Record<string, Def> = {
  clock: { about: 'clock: 24-hour (military) or 12-hour', read: (v) =>
    /24|military|twenty.?four/i.test(v) ? { patch: { clockFormat: '24' }, said: 'Switched to military time (24-hour clock).' }
    : /12|standard|am.?pm|regular|normal|twelve/i.test(v) ? { patch: { clockFormat: '12' }, said: 'Switched to the 12-hour clock.' } : null },
  answer_length: { about: `answer length: ${responseLengths.join(', ')}`, read: (v) => {
    const m = responseLengths.find((x) => x === v.toLowerCase()) ?? (/short|concise/i.test(v) ? 'brief' : /long|more detail/i.test(v) ? 'detailed' : /normal|default/i.test(v) ? 'auto' : undefined);
    return m ? { patch: { responseLength: m }, said: `Answers will be ${m === 'auto' ? 'whatever length fits' : m}.` } : null; } },
  personality: { about: `personality: ${responseStyles.join(', ')}`, read: (v) => {
    const m = responseStyles.find((x) => x === v.toLowerCase());
    return m ? { patch: { responseStyle: m }, said: `Personality set to ${m}.` } : null; } },
  speaking_speed: { about: 'speaking speed: slower, faster, normal, or a number 0.5–2', read: (v) => {
    const n = /slow/i.test(v) ? 0.85 : /fast|quick/i.test(v) ? 1.2 : /normal|default/i.test(v) ? 1 : Number(v);
    return Number.isFinite(n) && n >= 0.5 && n <= 2 ? { patch: { speechRate: Math.round(n * 100) / 100 }, said: `Speaking speed set to ${Math.round(n * 100) / 100}.` } : null; } },
  recap_hour: { about: 'evening recap hour: 0–23', read: (v) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 23 ? { patch: { recapHour: n, eveningRecap: true }, said: `Evening recap at ${n}:00.` } : null; } },
  briefing_time: { about: 'morning briefing time, e.g. 6:30 or 7', read: (v) => {
    const m = String(v).trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/);
    if (!m) return null;
    let h = Number(m[1]); const min = Number(m[2] ?? 0); const ap = m[3]?.[0];
    if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0;
    return h <= 23 && min <= 59 ? { patch: { briefingHour: h, briefingMinute: min, morningBriefing: true }, said: `Morning briefing at ${h}:${String(min).padStart(2, '0')}.` } : null; } },
  translate_to: { about: 'translation language, e.g. Spanish', read: (v) => /^[A-Za-zÀ-ÿ ()-]{2,30}$/.test(v.trim()) ? { patch: { translateTo: v.trim() }, said: `I'll translate into ${v.trim()}.` } : null },
  hey_alice: flag('heyAlice', '"Hey Alice"'),
  live_conversation: flag('liveConversation', 'Live conversation'),
  daily_heads_up: flag('dailyHeadsUp', 'Daily heads-up'),
  welcome_back: flag('catchUp', 'Welcome-back summary'),
  evening_recap: flag('eveningRecap', 'Evening recap'),
  morning_briefing: flag('morningBriefing', 'Morning briefing'),
  noise_filter: flag('noiseFilter', 'Background-noise filter'),
  hide_camera_preview: flag('cameraHidden', 'Hidden camera preview'),
  memory: flag('memoryEnabled', 'Personal memory'),
  privacy_mode: flag('privacyMode', 'Privacy mode'),
};
export const VOICE_SETTING_NAMES = Object.keys(VOICE_SETTINGS);

export function voiceSettingChange(setting: unknown, value: unknown): { patch: Patch; said: string } | { error: string } {
  const key = String(setting ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const def = VOICE_SETTINGS[key];
  if (!def) return { error: `I can't change "${String(setting).slice(0, 40)}" by voice. I can change: ${VOICE_SETTING_NAMES.join(', ')}.` };
  const r = def.read(String(value ?? '').trim().slice(0, 60));
  return r ?? { error: `That isn't a value for ${key.replace(/_/g, ' ')}. Options: ${def.about}.` };
}
