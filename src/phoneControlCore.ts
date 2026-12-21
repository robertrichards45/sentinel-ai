/** iPhone controls Apple allows apps to reach, and how (pure, unit-tested).
 *  Apps can't flip system settings directly; Apple's sanctioned route is Shortcuts. Alice sends one plain command
 *  to a single "Alice Phone" shortcut (docs/IPHONE_SHORTCUT.md) that performs it; file organizing she does herself
 *  in a folder you pick. Things iOS forbids for every app (uninstalling apps, reading other apps' data) are refused
 *  with the closest alternative. */

export const PHONE_SHORTCUT = 'Alice Phone';
export type PhoneCommand = { setting: string; value: string; text: string; label: string };

const ONOFF: Record<string, string> = { wifi: 'Wi-Fi', bluetooth: 'Bluetooth', low_power: 'Low Power Mode', airplane: 'Airplane Mode', cellular: 'Cellular Data', silent: 'Silent Mode', flashlight: 'Flashlight', night_shift: 'Night Shift', true_tone: 'True Tone', hotspot: 'Personal Hotspot', always_on: 'Always On Display', orientation_lock: 'Orientation Lock' };
const LEVEL: Record<string, string> = { brightness: 'Brightness', volume: 'Volume' };
const ALIASES: Record<string, string> = { 'dark mode': 'appearance', 'light mode': 'appearance', theme: 'appearance', mode: 'appearance', 'wi fi': 'wifi', 'low power mode': 'low_power', 'power saving': 'low_power', 'airplane mode': 'airplane', 'do not disturb': 'focus', dnd: 'focus', 'mobile data': 'cellular', 'cellular data': 'cellular', ringer: 'silent', 'silent mode': 'silent', torch: 'flashlight', 'night shift': 'night_shift', 'true tone': 'true_tone', 'personal hotspot': 'hotspot' };
export const FORBIDDEN: { re: RegExp; why: string }[] = [
  { re: /\b(uninstall|delete|remove)\b.*\bapps?\b/i, why: 'iOS doesn’t let any app uninstall other apps. Settings → General → iPhone Storage → Offload Unused Apps does it for you.' },
  { re: /\b(read|see|open)\b.*\b(texts?|imessages?|whatsapp|other apps?'? data)\b/i, why: 'iOS keeps every app’s data private, so I can’t read your messages or other apps’ data. I can draft and send texts through the Messages screen.' },
  { re: /\b(passcode|face id|screen time password)\b/i, why: 'iOS never lets apps change your passcode, Face ID or Screen Time.' },
];

/** Normalizes Alice's request into the one-line command the shortcut understands, e.g. "appearance dark". */
export function phoneCommand(settingRaw: string, valueRaw: string): PhoneCommand | { error: string } {
  const s0 = settingRaw.trim().toLowerCase().replace(/[-_]+/g, ' ');
  const setting = (ALIASES[s0] ?? s0).replace(/\s+/g, '_');
  const v = valueRaw.trim().toLowerCase();
  if (setting === 'appearance') {
    const value = /dark/.test(v + s0) ? 'dark' : /light/.test(v + s0) ? 'light' : /toggle|switch/.test(v) ? 'toggle' : '';
    return value ? { setting, value, text: `appearance ${value}`, label: value === 'toggle' ? 'Switch light/dark mode' : `${value[0].toUpperCase()}${value.slice(1)} mode` } : { error: 'Light or dark?' };
  }
  if (ONOFF[setting]) {
    const value = /^(on|enable|enabled|true|yes|start)$/.test(v) ? 'on' : /^(off|disable|disabled|false|no|stop)$/.test(v) ? 'off' : /toggle|switch/.test(v) ? 'toggle' : '';
    return value ? { setting, value, text: `${setting} ${value}`, label: `${ONOFF[setting]} ${value}` } : { error: `Turn ${ONOFF[setting]} on or off?` };
  }
  if (LEVEL[setting]) {
    const n = Math.round(Number(v.replace(/%$/, '')));
    const value = /max|full/.test(v) ? 100 : /min|lowest/.test(v) ? 0 : n;
    return Number.isFinite(value) && value >= 0 && value <= 100 ? { setting, value: String(value), text: `${setting} ${value}`, label: `${LEVEL[setting]} ${value}%` } : { error: `${LEVEL[setting]} from 0 to 100?` };
  }
  if (setting === 'focus') {
    const off = /^(off|end|stop|disable)/.test(v);
    const name = v.replace(/\b(on|off|turn|start|end|stop|focus)\b/g, '').trim() || 'do not disturb';
    return { setting, value: off ? 'off' : name, text: off ? 'focus off' : `focus ${name}`, label: off ? 'Focus off' : `Focus: ${name}` };
  }
  if (setting === 'wallpaper') return { setting, value: v || 'next', text: `wallpaper ${v || 'next'}`, label: 'Change wallpaper' };
  return { error: `I can’t change “${settingRaw}” on the iPhone. I can do appearance, Wi-Fi, Bluetooth, Low Power, Airplane Mode, cellular data, silent mode, flashlight, Night Shift, True Tone, hotspot, brightness, volume, Focus and wallpaper.` };
}

// ---------- organizing files in a folder Robert picks ----------
const KINDS: [string, RegExp][] = [
  ['Documents', /\.(docx?|pages|txt|rtf|odt|md)$/i], ['PDFs', /\.pdf$/i], ['Spreadsheets', /\.(xlsx?|csv|numbers|ods)$/i],
  ['Presentations', /\.(pptx?|key|odp)$/i], ['Photos', /\.(jpe?g|png|heic|heif|gif|webp|tiff?|bmp|raw|dng)$/i],
  ['Videos', /\.(mov|mp4|m4v|avi|mkv|webm)$/i], ['Audio', /\.(mp3|m4a|wav|aac|flac|aiff?|caf)$/i], ['Archives', /\.(zip|rar|7z|tar|gz)$/i],
];
export const kindOf = (name: string) => KINDS.find(([, re]) => re.test(name))?.[0] ?? 'Other';
/** Moves only (never deletes): each loose file goes into a subfolder for its type; by year too when asked. */
export function organizePlan(files: { name: string; modified?: number }[], opts: { byYear?: boolean } = {}) {
  return files.filter((f) => !f.name.startsWith('.')).map((f) => {
    const kind = kindOf(f.name), year = opts.byYear && f.modified ? String(new Date(f.modified).getFullYear()) : '';
    return { name: f.name, folder: year ? `${kind}/${year}` : kind };
  });
}
