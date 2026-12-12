import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { recoverStored, backupName, quarantineName, type StoredRead } from './storageCore';

/**
 * Local storage. JSON files live in the app's private Documents folder, which
 * iOS encrypts with Data Protection while the phone is locked. Secrets (API key)
 * go to the iOS Keychain via SecureStore and are never written to files or logs.
 */
export async function readJson<T>(name: string, fallback: T): Promise<T> {
  try {
    const f = new File(Paths.document, name);
    if (!f.exists) return fallback;
    const saved = JSON.parse(await f.text());
    // Objects: merge over the defaults (new settings get their default). Lists and plain values: as saved.
    if (fallback && typeof fallback === 'object' && !Array.isArray(fallback) && saved && typeof saved === 'object' && !Array.isArray(saved)) return { ...fallback, ...saved } as T;
    return (Array.isArray(fallback) ? (Array.isArray(saved) ? saved : fallback) : saved ?? fallback) as T;
  } catch {
    return fallback;
  }
}

/** Corrupt local data must not masquerade as an empty collection before a write. */
export async function readJsonStrict<T>(name: string, fallback:T):Promise<T> {
  const f=new File(Paths.document,name);if(!f.exists)return fallback;return JSON.parse(await f.text()) as T;
}

export async function readJsonArray<T>(name: string): Promise<T[]> {
  try {
    const f = new File(Paths.document, name);
    return f.exists ? (JSON.parse(await f.text()) as T[]) : [];
  } catch {
    return [];
  }
}

/**
 * Read an object file that must survive corruption. A clean read refreshes the last-good copy.
 * An unreadable file is copied aside (never deleted) and the last-good copy is restored.
 */
export async function readJsonRecovering<T extends object>(name: string, fallback: T): Promise<StoredRead<T>> {
  const f = new File(Paths.document, name), b = new File(Paths.document, backupName(name));
  let primary: string | null = null, backup: string | null = null;
  try { if (f.exists) primary = await f.text(); } catch { primary = ''; }
  try { if (b.exists) backup = await b.text(); } catch { backup = null; }
  const read = recoverStored(primary, backup, fallback);
  const put = async (file: string, text: string) => { const x = new File(Paths.document, file); if (!x.exists) x.create(); await x.write(text); };
  try {
    if (read.quarantined && primary != null) await put(quarantineName(name), primary);
    if (read.source === 'primary' && primary != null && primary !== backup) await put(backupName(name), primary);
    if (read.source === 'backup' && backup != null) await put(name, backup);
  } catch { /* recovery copies are best effort; the read result still stands */ }
  return read;
}

export async function writeJson(name: string, value: unknown) {
  const f = new File(Paths.document, name);
  if (!f.exists) f.create();
  await f.write(JSON.stringify(value));
}

export function deleteFile(name: string) {
  const f = new File(Paths.document, name);
  if (f.exists) f.delete();
}

export const secret = {
  get: (k: string) => SecureStore.getItemAsync(k),
  set: (k: string, v: string) => SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
  del: (k: string) => SecureStore.deleteItemAsync(k),
};
