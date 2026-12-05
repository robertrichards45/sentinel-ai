/**
 * What Alice is actually using to hear, speak and see, described from verified runtime state (pure, tested).
 * Choosing a glasses model in Settings, or the glasses' data link being connected, proves nothing about
 * where audio goes: only the phone's current audio route does.
 */

export type Port = { id?: string; name: string; category: string };
export type Kind = 'phone' | 'glasses' | 'bluetooth' | 'wired' | 'car' | 'unknown';
export type Endpoint = { kind: Kind; label: string; verified: boolean };
export type CameraSource = 'phone' | 'glasses' | 'shared' | 'none';
export type DeviceState = { mic: Endpoint; output: Endpoint; camera: CameraSource; at: number };

const GLASSES_NAME = /glass|g2\b|wheat|frames?\b|ray-?ban|meta\b|oakley|even ?g|solos|anzu|xreal|rokid|vuzix|brilliant|halliday|inmo/i;

/** One audio port (iOS port type / Android device category) in plain words. */
export function classify(p: Port | undefined, side: 'in' | 'out'): Endpoint {
  if (!p) return { kind: 'unknown', label: side === 'in' ? 'a microphone I can’t identify' : 'an audio output I can’t identify', verified: false };
  const c = p.category.toLowerCase(), n = (p.name || '').trim();
  if (/builtinmic|built_in_mic|builtin_mic/.test(c) || (side === 'in' && /builtin|built-in/.test(c))) return { kind: 'phone', label: 'your phone’s microphone', verified: true };
  if (/builtinspeaker|speaker/.test(c) && !/bluetooth/.test(c)) return { kind: 'phone', label: 'your phone’s speaker', verified: true };
  if (/builtinreceiver|receiver|earpiece/.test(c)) return { kind: 'phone', label: 'your phone’s earpiece', verified: true };
  if (/carplay|car/.test(c)) return { kind: 'car', label: `your car (${n || 'CarPlay'})`, verified: true };
  if (/headphones|headset|wired|usb|lineout/.test(c) && !/bluetooth/.test(c)) return { kind: 'wired', label: `wired ${side === 'in' ? 'headset mic' : 'headphones'}${n ? ` (${n})` : ''}`, verified: true };
  if (/bluetooth|hfp|a2dp|ble|le_audio|sco/.test(c)) {
    if (GLASSES_NAME.test(n)) return { kind: 'glasses', label: `your glasses (${n})`, verified: true };
    return { kind: 'bluetooth', label: `a Bluetooth ${side === 'in' ? 'microphone' : 'device'} named “${n || 'unknown'}”`, verified: true };
  }
  return { kind: 'unknown', label: n ? `“${n}”` : side === 'in' ? 'a microphone I can’t identify' : 'an audio output I can’t identify', verified: !!n };
}

/**
 * The route right now. iPhone reports both sides. Android reports neither unless the app chose a device,
 * so there it's "not verified" rather than a guess. `glassesStreamAt`: the glasses' own mic sending audio
 * over their data link (G2) counts only while packets are actually arriving.
 */
export function routeState(info: { currentInputs?: Port[]; currentOutputs?: Port[] } | null, opts: { android?: boolean; glassesStreamAt?: number; camera?: CameraSource; now?: number } = {}): DeviceState {
  const now = opts.now ?? Date.now();
  let mic = classify(info?.currentInputs?.[0], 'in');
  let output = classify(info?.currentOutputs?.[0], 'out');
  if (opts.android && !info?.currentInputs?.length) mic = { kind: 'unknown', label: 'the microphone Android chose (it doesn’t tell apps which one)', verified: false };
  if (opts.android && !info?.currentOutputs?.length) output = { kind: 'unknown', label: 'the speaker or headset Android chose (it doesn’t tell apps which one)', verified: false };
  if (opts.glassesStreamAt && now - opts.glassesStreamAt < 3000) mic = { kind: 'glasses', label: 'your glasses’ own microphone (over their data link)', verified: true };
  return { mic, output, camera: opts.camera ?? 'none', at: now };
}

const CAM: Record<CameraSource, string> = { phone: 'your phone’s camera', glasses: 'your glasses’ camera', shared: 'a picture you shared with me', none: '' };

/** "I’m listening through your phone’s microphone and playing audio through your glasses (G2)." */
export function describeDevices(d: DeviceState): string {
  const parts = [`I’m listening through ${d.mic.label}${d.mic.verified ? '' : ' (I can’t confirm which one)'}`,
    `playing audio through ${d.output.label}${d.output.verified ? '' : ' (I can’t confirm which one)'}`];
  let s = parts.join(' and ') + '.';
  if (d.camera === 'shared') s += ` I’m looking at ${CAM.shared}, not a live camera.`;
  else if (d.camera !== 'none') s += ` I’m seeing through ${CAM[d.camera]}.`;
  return s;
}

/** What changed, for telling Alice (and you) mid-conversation. null = nothing that matters. */
export function routeChange(prev: DeviceState | null, next: DeviceState): string | null {
  if (!prev) return null;
  const m = prev.mic.label !== next.mic.label, o = prev.output.label !== next.output.label;
  if (!m && !o) return null;
  const bits: string[] = [];
  if (m) bits.push(`microphone changed from ${prev.mic.label} to ${next.mic.label}`);
  if (o) bits.push(`audio output changed from ${prev.output.label} to ${next.output.label}`);
  return `Audio route update: ${bits.join('; ')}.`;
}
