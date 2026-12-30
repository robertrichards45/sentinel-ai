import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { recoverStored, backupName, quarantineName, type StoredRead } from './storageCore';

/**
 * Local storage. Internal app state lives in a hidden `.alice-internal` subdirectory so
 * UIFileSharingEnabled only exposes intentional user exports (From PC/, Library/, Backups)
 * in the iOS Files app. Existing files in Paths.document are transparently migrated on first read.
 * Writes are atomic (write temp file -> move). Secrets live in the iOS Keychain with
 * AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY so locked-phone voice/glasses/sync keep working.
 */
function internalDir(): Directory {
  const dir = new Directory(Paths.document, '.alice-internal');
  try { if (!dir.exists) dir.create({ intermediates: true }); } catch {}
  return dir;
}

function internalFile(name: string): File {
  const target = new File(internalDir(), name);
  if (!target.exists) {
    try {
      const legacy = new File(Paths.document, name);
      if (legacy.exists) legacy.move(target);
    } catch {}
  }
  return target;
}

export async function readJson<T>(name: string, fallback: T): Promise<T> {
  try {
    const f = internalFile(name);
    if (!f.exists) return fallback;
    const saved = JSON.parse(await f.text());
    if (fallback && typeof fallback === 'object' && !Array.isArray(fallback) && saved && typeof saved === 'object' && !Array.isArray(saved)) return { ...fallback, ...saved } as T;
    return (Array.isArray(fallback) ? (Array.isArray(saved) ? saved : fallback) : saved ?? fallback) as T;
  } catch {
    return fallback;
  }
}

/** Corrupt local data must not masquerade as an empty collection before a write. */
export async function readJsonStrict<T>(name: string, fallback: T): Promise<T> {
  const f = internalFile(name);
  if (!f.exists) return fallback;
  return JSON.parse(await f.text()) as T;
}

export async function readJsonArray<T>(name: string): Promise<T[]> {
  try {
    const f = internalFile(name);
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
  const f = internalFile(name), b = internalFile(backupName(name));
  let primary: string | null = null, backup: string | null = null;
  try { if (f.exists) primary = await f.text(); } catch { primary = ''; }
  try { if (b.exists) backup = await b.text(); } catch { backup = null; }
  const read = recoverStored(primary, backup, fallback);
  const put = async (file: string, text: string) => {
    const dir = internalDir();
    const tmp = new File(dir, `${file}.${Date.now()}.tmp`);
    const dest = new File(dir, file);
    tmp.create({ overwrite: true });
    await tmp.write(text);
    if (dest.exists) dest.delete();
    tmp.move(dest);
  };
  try {
    if (read.quarantined && primary != null) await put(quarantineName(name), primary);
    if (read.source === 'primary' && primary != null && primary !== backup) await put(backupName(name), primary);
    if (read.source === 'backup' && backup != null) await put(name, backup);
  } catch { /* recovery copies are best effort; the read result still stands */ }
  return read;
}

/** Atomic JSON write (temp file -> move) so a crash or iOS jetsam mid-write never corrupts state. */
export async function writeJson(name: string, value: unknown) {
  const dir = internalDir();
  const payload = JSON.stringify(value);
  const tmp = new File(dir, `${name}.${Date.now()}-${Math.random().toString(36).slice(2, 6)}.tmp`);
  const dest = new File(dir, name);
  try {
    tmp.create({ overwrite: true });
    await tmp.write(payload);
    if (dest.exists) dest.delete();
    tmp.move(dest);
  } catch {
    try { if (tmp.exists) tmp.delete(); } catch {}
    if (!dest.exists) dest.create();
    await dest.write(payload);
  }
}

export function deleteFile(name: string) {
  for (const f of [new File(internalDir(), name), new File(Paths.document, name)]) {
    try { if (f.exists) f.delete(); } catch {}
  }
}

export const secret = {
  get: (k: string) => SecureStore.getItemAsync(k),
  set: (k: string, v: string) => SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }),
  del: (k: string) => SecureStore.deleteItemAsync(k),
};
