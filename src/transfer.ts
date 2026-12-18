/**
 * "Move my data" between two copies of Alice (see transferCore.ts for the file format).
 * Save: every file in Alice's Documents folder goes into one .alicedata file, shared to Files or AirDrop.
 * Bring in: the picked file replaces this copy's data. What was here first is moved, never deleted, into
 * an "Alice pre-transfer backup …" folder, then Alice restarts so nothing old stays in memory.
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import * as Updates from 'expo-updates';
import * as Application from 'expo-application';
import {
  buildArchive, parseArchive, rewriteDocumentUris, shouldExport, describeSize, b64Bytes,
  PRE_TRANSFER_PREFIX, TRANSFER_EXTENSION, type TransferEntry,
} from './transferCore';

type Found = { path: string; file: File };

function walk(dir: Directory, prefix = ''): Found[] {
  const out: Found[] = [];
  for (const item of dir.list()) {
    const path = prefix + item.name;
    if (item instanceof Directory) {
      if (!prefix && item.name.startsWith(PRE_TRANSFER_PREFIX)) continue;
      out.push(...walk(item, path + '/'));
    } else if (shouldExport(path)) out.push({ path, file: item as File });
  }
  return out;
}

const stamp = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export type SaveResult = { files: number; bytes: number; shared: boolean };

export async function saveAliceData(): Promise<SaveResult> {
  const found = walk(Paths.document);
  const entries: TransferEntry[] = [];
  let bytes = 0;
  for (const f of found) {
    const b64 = await f.file.base64();
    bytes += b64Bytes(b64);
    entries.push({ path: f.path, b64 });
  }
  const text = buildArchive(entries, {
    createdAt: new Date(), version: Application.nativeApplicationVersion ?? null,
    build: Application.nativeBuildVersion ?? null, documentUri: Paths.document.uri,
  });
  const out = new File(Paths.cache, `Alice data ${stamp()}${TRANSFER_EXTENSION}`);
  out.create({ overwrite: true });
  await out.write(text);
  if (!(await Sharing.isAvailableAsync())) return { files: entries.length, bytes, shared: false };
  await Sharing.shareAsync(out.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Save your Alice data' });
  return { files: entries.length, bytes, shared: true };
}

export type PickResult = { uri: string; files: number; bytes: number; createdAt: string; fromVersion: string | null } | null;

/** Step 1 of bringing data in: pick and check the file. Nothing changes yet. */
export async function pickAliceData(): Promise<PickResult> {
  const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (picked.canceled || !picked.assets?.length) return null;
  const uri = picked.assets[0].uri;
  const archive = parseArchive(await new File(uri).text());
  if (!archive.files.length) throw new Error('This data file is empty. Save it again from the other copy of Alice.');
  const bytes = archive.files.reduce((n, f) => n + b64Bytes(f.b64), 0);
  return { uri, files: archive.files.length, bytes, createdAt: archive.createdAt, fromVersion: archive.app.version };
}

/** Step 2: replace this copy's data with the picked file, keep the old data aside, restart Alice. */
export async function bringInAliceData(uri: string): Promise<{ restarted: boolean; backupFolder: string }> {
  const archive = parseArchive(await new File(uri).text());
  const docs = Paths.document;

  const backupName = `${PRE_TRANSFER_PREFIX} ${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const backup = new Directory(docs, backupName);
  backup.create({ idempotent: true });
  for (const item of docs.list()) {
    if (item.name === backupName || item.name.startsWith(PRE_TRANSFER_PREFIX)) continue;
    await item.move(backup);
  }

  const here = docs.uri;
  for (const entry of archive.files) {
    const target = new File(docs, entry.path);
    target.create({ intermediates: true, overwrite: true });
    await target.write(entry.b64, { encoding: 'base64' });
    if (entry.path.toLowerCase().endsWith('.json') && archive.documentUri) {
      // Decode as UTF-8 natively, then point saved photo/document links at this copy's folder.
      const text = await target.text();
      const fixed = rewriteDocumentUris(text, archive.documentUri, here);
      if (fixed !== text) await target.write(fixed);
    }
  }

  if (Updates.isEnabled && !__DEV__) {
    await Updates.reloadAsync();
    return { restarted: true, backupFolder: backupName };
  }
  return { restarted: false, backupFolder: backupName };
}

export { describeSize };
