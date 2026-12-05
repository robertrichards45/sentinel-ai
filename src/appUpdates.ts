/**
 * Over-the-air updates: Alice checks her server when she opens and when you come back to her (at most every
 * 30 minutes), downloads a new version in the background, and switches to it the next time she starts, or
 * right away if you tap "Restart to update". Only updates signed with Robert's key are accepted (checked by
 * expo-updates against certs/certificate.pem). Native changes still need a reinstall.
 */
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';
import { note } from './diary';

export type UpdateState = { status: 'off' | 'idle' | 'checking' | 'downloading' | 'ready' | 'current' | 'error'; detail?: string; at?: number };
let state: UpdateState = { status: Updates.isEnabled ? 'idle' : 'off' };
const listeners = new Set<() => void>();
const set = (s: UpdateState) => { state = s; listeners.forEach((f) => { try { f(); } catch {} }); };
export const updateState = () => state;
export const onUpdateState = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const runningUpdate = () => ({ id: Updates.updateId, embedded: Updates.isEmbeddedLaunch, runtime: Updates.runtimeVersion, created: Updates.createdAt?.toISOString() });

let last = 0;
export async function checkForUpdate(why = 'auto'): Promise<UpdateState> {
  if (!Updates.isEnabled) return state;
  if (state.status === 'checking' || state.status === 'downloading' || state.status === 'ready') return state;
  last = Date.now();
  set({ status: 'checking' });
  try {
    const r = await Updates.checkForUpdateAsync();
    if (!r.isAvailable) { set({ status: 'current', at: Date.now() }); return state; }
    set({ status: 'downloading' });
    const f = await Updates.fetchUpdateAsync();
    if (f.isNew) { note('update-downloaded', { why }); set({ status: 'ready', at: Date.now() }); }
    else set({ status: 'current', at: Date.now() });
  } catch (e: any) {
    note('update-error', { msg: String(e?.message ?? e).slice(0, 160) });
    set({ status: 'error', detail: String(e?.message ?? e).slice(0, 160), at: Date.now() });
  }
  return state;
}
export async function restartToUpdate() { note('update-apply', {}); await Updates.reloadAsync(); }

export function startUpdateChecks() {
  if (!Updates.isEnabled) return;
  note('update-running', { embedded: Updates.isEmbeddedLaunch, id: String(Updates.updateId ?? '').slice(0, 8) });
  setTimeout(() => checkForUpdate('start'), 8000);
  AppState.addEventListener('change', (s) => { if (s === 'active' && Date.now() - last > 30 * 60000) checkForUpdate('foreground'); });
}
