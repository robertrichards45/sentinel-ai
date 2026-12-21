/** Weekly backup to the PC: one integrity-checked file (memory, meetings, settings, hours, activity, Library index)
 *  kept up to date in place at Documents\Alice Backups\Alice backup.json, plus a mirror of the Library's files.
 *  Runs when Alice opens and a week has passed, or on request ("back yourself up"). Never deletes anything. */
import { AppState } from 'react-native';
import { File } from 'expo-file-system';
import { readJson, writeJson } from './storage';
import { getSettings } from './settings';
import { memory } from './memory';
import { listMeetings } from './meetingNotes';
import { hoursEntries } from './hours';
import { activityList } from './activity';
import { libraryItems } from './library';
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
