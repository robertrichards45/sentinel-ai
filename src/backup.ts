/** Mobile runtime backup wrapper using expo-crypto (native iOS/Android SHA-256)
 *  and expo-secure-store (iOS Keychain / Android Keystore) for the HMAC key. */
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { createBackupBundle, verifyAndRestoreBackup, type BackupBundle, type Sha256Fn } from './backupCore';

const KEY_ID = 'alice.backup.hmac.v1';

const mobileSha256: Sha256Fn = async (data: Uint8Array) => {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const ab = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, copy.buffer);
  return new Uint8Array(ab);
};

async function getOrCreateBackupKey(): Promise<Uint8Array> {
  let hex = await SecureStore.getItemAsync(KEY_ID);
  if (!hex || !/^[0-9a-f]{64}$/i.test(hex)) {
    const bytes = Crypto.getRandomBytes(32);
    hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    await SecureStore.setItemAsync(KEY_ID, hex);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function exportMobileBackup(sections: BackupBundle['sections']): Promise<BackupBundle> {
  const hmacKey = await getOrCreateBackupKey();
  return createBackupBundle(sections, { hmacKey, sha256: mobileSha256 });
}

export async function restoreMobileBackup(bundle: unknown) {
  const hmacKey = await getOrCreateBackupKey();
  return verifyAndRestoreBackup(bundle, { hmacKey, sha256: mobileSha256 });
}

/** Integrity only (SHA-256), no signature: for a backup made on another phone. The caller must get the user's yes. */
export async function verifyOnly(bundle: unknown) {
  return verifyAndRestoreBackup(bundle, { sha256: mobileSha256 });
}
