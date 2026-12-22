/** Weekly backup to the PC: one integrity-checked file (memory, meetings, settings, hours, activity, Library index)
 *  kept up to date in place at Documents\Alice Backups\Alice backup.json, plus a mirror of the Library's files.
 *  Runs when Alice opens and a week has passed, or on request ("back yourself up"). Never deletes anything. */
import { AppState } from 'react-native';
import { File } from 'expo-file-system';
import { readJson, writeJson } from './storage';
import { getSettings, updateSettings } from './settings';
import { memory } from './memory';
import { listMeetings } from './meetingNotes';
import { hoursEntries } from './hours';
import { activityList } from './activity';
import { libraryItems, storeInLibrary } from './library';
import { exportMobileBackup } from './backup';
import { pcAsk } from './pcFiles';
import { resolvePcFolder } from './pcFilesCore';
import { note } from './diary';

const WEEK = 7 * 86400000;
const toB64 = (s: string) => { const u = new TextEncoder().encode(s); let b = ''; for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode(...u.subarray(i, i + 0x8000)); return globalThis.btoa(b); };
async function upload(path: string, base64: string) {
  try { return await pcAsk('upload', { path, base64, conflictPolicy: 'overwrite' }, 120000); }
  catch (e: any) { if (/conflict policy/i.test(String(e?.message))) return pcAsk('upload', { path, base64, conflictPolicy: 'replace' }, 120000); throw e; }
}

export async function backupNow(): Promise<string> {
  if (getSettings().privacyMode) return 'Backups are paused in privacy mode.';
  const roots = (await pcAsk('roots', {}, 15000)).roots || [];
  const base = resolvePcFolder(roots, 'Documents') ?? resolvePcFolder(roots, 'Desktop');
  if (!base) return "I couldn't find your Documents folder on the PC.";
  const lib = await libraryItems();
  const bundle = await exportMobileBackup({
    memory: [memory.get()], meetings: await listMeetings(), hours: await hoursEntries(), activity: (await activityList()).slice(0, 200),
    preferences: { ...getSettings(), serverUrl: undefined, homeAssistantUrl: undefined, webhooks: undefined, companionPortals: undefined }, library: lib.map(({ text, ...i }) => i),
  });
  await upload(`${base}\\Alice Backups\\Alice backup.json`, toB64(JSON.stringify(bundle)));
  // Library mirror: only files that changed since the last backup, each kept in place.
  const sent = await readJson<Record<string, number>>('backup-library.json', {});
  let n = 0;
  for (const i of lib) {
    if (sent[i.path] === i.modified || i.size > 45 * 1048576) continue;
    try { await upload(`${base}\\Alice Backups\\Library\\${i.folder.replace(/\//g, '\\')}\\${i.name}`, await new File(i.path).base64()); sent[i.path] = i.modified; n++; } catch {}
  }
  await writeJson('backup-library.json', sent);
  await writeJson('backup-state.json', { at: Date.now() });
  note('backup-done', { n });
  return `Backed up to your PC: Documents\\Alice Backups (memory, meetings, settings, hours, activity${n ? ` and ${n} Library file${n > 1 ? 's' : ''}` : ''}).`;
}
/** Once a week, quietly, when Alice is open and the PC is reachable. */
export function startWeeklyBackup() {
  const check = async () => {
    try { const st = await readJson<{ at: number }>('backup-state.json', { at: 0 }); if (Date.now() - st.at >= WEEK) await backupNow(); } catch { /* PC off: try next time */ }
  };
  setTimeout(() => void check(), 20000);
  AppState.addEventListener('change', (s) => { if (s === 'active') void check(); });
}


const b64ToBytes = (b: string) => { const bin = globalThis.atob(b); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
/** Restore from Documents\\Alice Backups on the PC. A backup made on another phone (after a lost or replaced iPhone)
 *  can't be signature-checked here, so it is only restored after the user's own yes; damaged backups are never restored.
 *  The phone's current data is saved first (backup-before-restore.json), then Alice reloads with the restored data. */
export async function restoreFromPc(confirm: (msg: string) => Promise<boolean>): Promise<string> {
  const roots = (await pcAsk('roots', {}, 15000)).roots || [];
  const base = resolvePcFolder(roots, 'Documents') ?? resolvePcFolder(roots, 'Desktop');
  if (!base) return "I couldn't find your Documents folder on the PC.";
  let bundle: unknown;
  try { const got = await pcAsk('download', { path: `${base}\\Alice Backups\\Alice backup.json` }, 120000); bundle = JSON.parse(new TextDecoder().decode(b64ToBytes(got.base64))); }
  catch (e: any) { return /not found|no such|ENOENT/i.test(String(e?.message)) ? 'There is no Alice backup on your PC yet. Say "back up now" first.' : `I couldn't read the backup: ${String(e?.message ?? e).slice(0, 160)}`; }
  const { restoreMobileBackup, verifyOnly } = await import('./backup');
  let res = await restoreMobileBackup(bundle);
  if (!res.ok && /HMAC|signature/i.test(res.error ?? '')) {
    const plain = await verifyOnly(bundle); // contents intact, but signed by a different phone
    if (!plain.ok) return `I didn't restore it: ${plain.error}`;
    if (!(await confirm('This backup was made on a different phone (or before this one was reset). It is intact, but I can\'t confirm it came from you. Restore it?'))) return 'Okay, nothing was restored.';
    res = plain;
  } else if (!res.ok) return `I didn't restore it: ${res.error}`;
  else if (!(await confirm(`Restore the backup from ${new Date((bundle as any).createdAt).toLocaleString()}? Your current memory, meetings, hours and settings are saved first.`))) return 'Okay, nothing was restored.';
  const sec = res.sections ?? {};
  // Keep what's here now, in case the restore is not what the user wanted.
  await writeJson('backup-before-restore.json', await exportMobileBackup({ memory: [memory.get()], meetings: await listMeetings(), hours: await hoursEntries(), activity: (await activityList()).slice(0, 200), preferences: { ...getSettings() } }));
  if (Array.isArray(sec.memory) && sec.memory[0]) await writeJson('memory.json', sec.memory[0]);
  if (Array.isArray(sec.meetings)) await writeJson('meetings.json', sec.meetings);
  if (Array.isArray(sec.hours)) await writeJson('hours.json', sec.hours);
  if (Array.isArray(sec.activity)) await writeJson('activity.json', sec.activity);
  if (sec.preferences && typeof sec.preferences === 'object') { const { serverUrl, homeAssistantUrl, webhooks, companionPortals, ...prefs } = sec.preferences as any; await updateSettings(prefs); }
  let files = 0;
  for (const i of (Array.isArray(sec.library) ? sec.library : []) as { folder?: string; name?: string; size?: number }[]) {
    if (!i?.name || (i.size ?? 0) > 45 * 1048576) continue;
    try { const got = await pcAsk('download', { path: `${base}\\Alice Backups\\Library\\${String(i.folder || 'Library').replace(/\//g, '\\')}\\${i.name}` }, 90000); await storeInLibrary(i.name, b64ToBytes(got.base64), i.folder); files++; } catch { /* that file wasn't mirrored */ }
  }
  note('backup-restored', { n: files });
  setTimeout(() => { void import('expo-updates').then((U) => U.reloadAsync()).catch(() => {}); }, 2500);
  return `Restored from your PC: memory, meetings, hours, activity and settings${files ? ` plus ${files} Library file${files > 1 ? 's' : ''}` : ''}. Alice restarts in a moment to load it. Your previous data is saved on this phone if you need it back.`;
}
