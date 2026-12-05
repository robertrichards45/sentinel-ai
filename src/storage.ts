import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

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

export async function readJsonArray<T>(name: string): Promise<T[]> {
  try {
    const f = new File(Paths.document, name);
    return f.exists ? (JSON.parse(await f.text()) as T[]) : [];
  } catch {
    return [];
  }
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

/**
 * Keychain secrets (Alice's server token etc.). Saved "after first unlock" so Alice can still reach her
 * server while the phone is locked: the old "when unlocked" setting made every read fail in the background
 * with "User interaction is not allowed" (diary 2026-12-05). Older items are re-saved the next time they
 * are read while unlocked, and values are kept in memory so a locked read still works this session.
 */
const KC = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const cache = new Map<string, string | null>();
const migrated = new Set<string>();
export const secret = {
  get: async (k: string): Promise<string | null> => {
    try {
      const v = await SecureStore.getItemAsync(k, KC);
      cache.set(k, v);
      if (v != null && !migrated.has(k)) { migrated.add(k); SecureStore.setItemAsync(k, v, KC).catch(() => migrated.delete(k)); }
      return v;
    } catch (e) {
      if (cache.has(k)) return cache.get(k) ?? null;
      throw e;
    }
  },
  set: async (k: string, v: string) => { cache.set(k, v); migrated.add(k); await SecureStore.setItemAsync(k, v, KC); },
  del: async (k: string) => { cache.delete(k); await SecureStore.deleteItemAsync(k, KC); },
};
