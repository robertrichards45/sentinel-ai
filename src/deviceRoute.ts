/**
 * Live device state: microphone, audio output and camera, read from the phone (not assumed from Settings).
 * Refreshed when iOS/Android reports a route change (glasses connect, disconnect, switch), when the app comes
 * back to the screen, and every few seconds during a conversation.
 */
import { AppState, Platform } from 'react-native';
import { AudioManager } from 'react-native-audio-api';
import { DeviceState, CameraSource, routeState, routeChange, describeDevices } from './deviceRouteCore';
import { note } from './diary';

let state: DeviceState = routeState(null, { android: Platform.OS === 'android' });
let camera: CameraSource = 'none';
let glassesStreamAt = 0;
const listeners = new Set<(s: DeviceState, change: string | null) => void>();

export const deviceState = () => state;
export const describeNow = () => describeDevices(state);
export const onDevices = (fn: (s: DeviceState, change: string | null) => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Called by live.ts whenever audio from the glasses' own mic arrives. */
export const glassesAudioArrived = () => { const was = Date.now() - glassesStreamAt < 3000; glassesStreamAt = Date.now(); if (!was) refresh('glasses-mic'); };
/** Show Alice / glasses photo / shared picture: what she's seeing through right now. */
export const setCamera = (c: CameraSource) => { if (camera !== c) { camera = c; refresh('camera'); } };

export async function refresh(why = 'check'): Promise<DeviceState> {
  let info: any = null;
  try { info = await AudioManager.getDevicesInfo(); } catch {}
  const next = routeState(info, { android: Platform.OS === 'android', glassesStreamAt, camera });
  const change = routeChange(state, next);
  const camChanged = state.camera !== next.camera;
  state = next;
  if (change) note('audio-route', { why, mic: next.mic.label, out: next.output.label });
  if (change || camChanged) listeners.forEach((f) => f(state, change));
  return state;
}

let started = false;
export function startDeviceWatch() {
  if (started) return; started = true;
  try { AudioManager.addSystemEventListener('routeChange' as any, (e: any) => { refresh(`route:${e?.reason ?? ''}`); }); } catch {}
  AppState.addEventListener('change', (s) => { if (s === 'active') refresh('foreground'); });
  setInterval(() => refresh('poll'), 5000); // catches Android changes that send no event
  refresh('start');
}
