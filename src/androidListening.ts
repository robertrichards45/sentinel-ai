/**
 * Android: "Hey Alice" (and a conversation or note) may only use the microphone in the background while a
 * microphone foreground service is running, and Android only lets it START while Alice is on screen. So it
 * starts whenever Alice is visible with Hey Alice on, shows a "Alice is listening" notification, and stops
 * when you turn Hey Alice off or say "Stop listening" (which releases the microphone).
 */
import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { AliceNative } from '../modules/alice-native';
import { getSettings, onSettings } from './settings';
import { isDeepAsleep, whenSleeping, whenWoken } from './quiet';
import { note } from './diary';

let asked = false;
const wanted = () => !!getSettings().heyAlice && !isDeepAsleep();

async function sync(why: string) {
  if (Platform.OS !== 'android' || !AliceNative?.startListeningService) return;
  if (!wanted()) { if (AliceNative.listeningServiceState?.().running) { AliceNative.stopListeningService?.(); note('android-listen-off', { why }); } return; }
  if (AppState.currentState !== 'active') return; // Android refuses to start it from the background
  if (!asked && Platform.Version >= 33) { asked = true; try { await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as any); } catch {} }
  if (AliceNative.listeningServiceState?.().running) return;
  const ok = AliceNative.startListeningService('Listening for "Hey Alice". Say "Stop listening" to turn the microphone off.');
  note('android-listen-on', { ok, why, error: ok ? undefined : AliceNative.listeningServiceState?.().error });
}

export function startAndroidListening() {
  if (Platform.OS !== 'android') return;
  sync('start');
  AppState.addEventListener('change', (s) => { if (s === 'active') sync('foreground'); });
  onSettings(() => sync('settings'));
  whenSleeping(() => sync('stop-listening'));
  whenWoken(() => sync('woken'));
}
