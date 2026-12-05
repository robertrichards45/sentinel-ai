/**
 * "Find the receipt for the tires I bought last summer": searches the folders you approved in Settings >
 * Choose folders (read-only), by file name and by what's inside (PDF, Word, text; scans and photos are read
 * with on-device text recognition on iPhone). The index lives on the phone. Only the short result
 * (file name, where it is, the matching line) is given to the AI, never whole files or folders.
 *
 * iPhone: folders are kept as security-scoped bookmarks by the native module (modules/alice-native).
 * Android: folders are Storage Access Framework trees; Android keeps the permission across restarts.
 */
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import { Buffer } from 'buffer';
import { AliceNative } from '../modules/alice-native';
import { readJson, writeJson } from './storage';
import { note } from './diary';
import { Entry, Hit, READABLE, TEXT_EXT, docxText, xlsxText, pdfText, searchIndex, describeHit, difference } from './fileSearchCore';

export type Folder = { id: string; name: string; uri?: string; ok: boolean; error?: string };
type AndroidFolder = { id: string; name: string; uri: string };

const FOLDERS_KEY = 'files.folders.android';
const MAX_FILES = 4000, MAX_TEXT = 20000, MAX_BYTES = 30 * 1024 * 1024;
let index: Entry[] | null = null;
let indexedAt = 0;
let indexing: Promise<void> | null = null;
let problems: Record<string, string> = {}; // folderId -> why it couldn't be read
const listeners = new Set<() => void>();
export const onFilesChanged = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const changed = () => listeners.forEach((f) => { try { f(); } catch {} });

export const fileSearchSupported = () => (Platform.OS === 'ios' ? !!AliceNative?.pickFolder : Platform.OS === 'android');

// ---------- folders ----------
const nameFromUri = (uri: string) => decodeURIComponent(uri).split(/[/:]/).filter(Boolean).pop() ?? 'Folder';

export async function listFolders(): Promise<Folder[]> {
  if (Platform.OS === 'ios') return (AliceNative?.listFolders?.() ?? []).map((f) => ({ ...f }));
  const saved = await readJson<AndroidFolder[]>(FOLDERS_KEY, []);
  return saved.map((f) => {
    try { const d = new Directory(f.uri); return d.exists ? { ...f, ok: true } : { ...f, ok: false, error: 'Alice can no longer reach this folder (access was removed, or it was moved or deleted). Choose it again.' }; }
    catch { return { ...f, ok: false, error: 'Android refused access to this folder. Choose it again.' }; }
  });
}

export async function addFolder(): Promise<Folder | null> {
  if (Platform.OS === 'ios') {
    const r = await AliceNative?.pickFolder?.();
    if (!r) return null;
    note('files-folder-added', {});
    indexedAt = 0; changed(); refreshIndex('added');
    return { ...r, ok: true };
  }
  const d = await Directory.pickDirectoryAsync().catch(() => null);
  if (!d) return null;
  const f: AndroidFolder = { id: `a${Date.now().toString(36)}`, name: nameFromUri(d.uri), uri: d.uri };
  const saved = await readJson<AndroidFolder[]>(FOLDERS_KEY, []);
  await writeJson(FOLDERS_KEY, [...saved.filter((x) => x.uri !== f.uri), f]);
  note('files-folder-added', {});
  indexedAt = 0; changed(); refreshIndex('added');
  return { ...f, ok: true };
}

/** Stop using a folder: forget it and drop its files from the index. */
export async function removeFolder(id: string) {
  if (Platform.OS === 'ios') AliceNative?.removeFolder?.(id);
  else {
    const saved = await readJson<AndroidFolder[]>(FOLDERS_KEY, []);
    await writeJson(FOLDERS_KEY, saved.filter((x) => x.id !== id));
    // Android also lets the app give the permission back; expo-file-system doesn't expose it, so the
    // folder is simply no longer used. (The user can also revoke it in Android settings.)
  }
  const idx = await loadIndex();
  index = idx.filter((e) => e.folderId !== id);
  delete problems[id];
  await saveIndex();
  note('files-folder-removed', {});
  changed();
}

// ---------- index ----------
const indexFile = () => new File(Paths.document, 'alice-file-index.json');
async function loadIndex(): Promise<Entry[]> {
  if (index) return index;
  try { const f = indexFile(); index = f.exists ? JSON.parse(await f.text()) : []; } catch { index = []; }
  return index!;
}
async function saveIndex() {
  try { const f = indexFile(); if (!f.exists) f.create(); f.write(JSON.stringify(index ?? [])); } catch (e: any) { note('files-index-save-failed', { msg: String(e?.message ?? e).slice(0, 80) }); }
}

type Listed = { rel: string; uri: string; size: number; mtime: number };
function walkAndroid(root: Directory, prefix = '', out: Listed[] = [], depth = 0): Listed[] {
  if (depth > 8 || out.length >= MAX_FILES) return out;
  for (const item of root.list()) {
    if (out.length >= MAX_FILES) break;
    const name = nameFromUri(item.uri);
    if (name.startsWith('.')) continue;
    if (item instanceof Directory) walkAndroid(item, `${prefix}${name}/`, out, depth + 1);
    else { const f = item as File; out.push({ rel: prefix + name, uri: f.uri, size: f.size ?? 0, mtime: f.modificationTime ?? 0 }); }
  }
  return out;
}

async function readText(folder: Folder, l: Listed): Promise<{ text: string; method: string; error?: string }> {
  if (!READABLE.test(l.rel)) return { text: '', method: 'name-only' };
  if (l.size > MAX_BYTES) return { text: '', method: 'too-big', error: 'too large to read' };
  if (Platform.OS === 'ios') {
    const r = await AliceNative!.extractText!(folder.id, l.rel, MAX_TEXT, true);
    if (!r.ok) return { text: '', method: r.method, error: r.error };
    if (r.method === 'xlsx-base64') { try { return { text: xlsxText(new Uint8Array(Buffer.from(r.text, 'base64')), MAX_TEXT), method: 'xlsx' }; } catch { return { text: '', method: 'xlsx', error: "couldn't read this spreadsheet" }; } }
    if (r.method === 'docx-base64') { try { return { text: docxText(new Uint8Array(Buffer.from(r.text, 'base64'))).slice(0, MAX_TEXT), method: 'docx' }; } catch { return { text: '', method: 'docx', error: "couldn't read this Word document" }; } }
    return { text: r.text, method: r.method };
  }
  const f = new File(l.uri);
  if (TEXT_EXT.test(l.rel)) return { text: (await f.text()).slice(0, MAX_TEXT), method: 'text' };
  if (/\.xlsx$/i.test(l.rel)) return { text: xlsxText(await f.bytes(), MAX_TEXT), method: 'xlsx' };
  if (/\.docx$/i.test(l.rel)) return { text: docxText(await f.bytes()).slice(0, MAX_TEXT), method: 'docx' };
  if (/\.pdf$/i.test(l.rel)) { const t = pdfText(await f.bytes(), MAX_TEXT); return { text: t, method: t ? 'pdf-text' : 'pdf-no-text' }; }
  return { text: '', method: 'image-no-ocr' }; // Android: no on-device text recognition in this build
}

/** Bring the index up to date (only new or changed files are read). Safe to call often. */
export function refreshIndex(why = 'search'): Promise<void> {
  if (indexing) return indexing;
  indexing = (async () => {
    const t0 = Date.now();
    const old = await loadIndex();
    const byKey = new Map(old.map((e) => [`${e.folderId}|${e.rel}`, e]));
    const next: Entry[] = []; problems = {};
    let read = 0, failed = 0;
    for (const folder of await listFolders()) {
      if (!folder.ok) { problems[folder.id] = `${folder.name}: ${folder.error ?? 'not reachable'}`; continue; }
      let files: Listed[] = [];
      try {
        if (Platform.OS === 'ios') {
          const w = await AliceNative!.walkFolder!(folder.id, MAX_FILES);
          if (!w.ok) { problems[folder.id] = `${folder.name}: ${w.error ?? 'not reachable'}`; continue; }
          files = w.files;
        } else files = walkAndroid(new Directory(folder.uri!));
      } catch (e: any) { problems[folder.id] = `${folder.name}: Alice couldn't open this folder (${String(e?.message ?? e).slice(0, 60)}).`; continue; }
      for (const l of files) {
        const prev = byKey.get(`${folder.id}|${l.rel}`);
        if (prev && prev.mtime === l.mtime && prev.size === l.size && !prev.error) { next.push({ ...prev, folderName: folder.name, uri: l.uri }); continue; }
        let r: { text: string; method: string; error?: string };
        try { r = await readText(folder, l); read++; } catch (e: any) { r = { text: '', method: 'error', error: String(e?.message ?? e).slice(0, 80) }; failed++; }
        if (r.error) failed++;
        next.push({ folderId: folder.id, folderName: folder.name, rel: l.rel, uri: l.uri, size: l.size, mtime: l.mtime, text: r.text, method: r.method, error: r.error });
      }
    }
    index = next; indexedAt = Date.now();
    await saveIndex();
    note('files-indexed', { why, files: next.length, read, failed, folders: Object.keys(problems).length ? 'some-unreachable' : 'ok', ms: Date.now() - t0 });
    changed();
  })().finally(() => { indexing = null; });
  return indexing;
}

export const indexStatus = () => ({ files: index?.length ?? 0, indexedAt, busy: !!indexing, problems: Object.values(problems) });

// ---------- search ----------
export type FileResult = { hits: Hit[]; said: string };
let lastHits: Hit[] = [];
export const lastFileHits = () => lastHits;

export async function findFiles(query: string): Promise<FileResult> {
  if (!fileSearchSupported()) return { hits: [], said: "File search isn't available in this build." };
  const folders = await listFolders();
  if (!folders.length) return { hits: [], said: 'You haven\'t given me any folders yet. Go to Settings > Choose folders and pick the folders I may search (read-only).' };
  if (Date.now() - indexedAt > 10 * 60000 || !index) await refreshIndex('search');
  const { hits, close, range } = searchIndex(index ?? [], query);
  lastHits = hits; changed();
  const unreadable = Object.values(problems);
  const reach = unreadable.length ? ` I couldn't search ${unreadable.length === 1 ? 'one folder' : `${unreadable.length} folders`}: ${unreadable.join(' ')}` : '';
  note('files-search', { hits: hits.length, close, range: !!range, unreachable: unreadable.length });
  if (!hits.length) {
    const failed = (index ?? []).filter((e) => e.error).length;
    const skipped = failed ? ` (${failed} file${failed === 1 ? '' : 's'} couldn't be read${Platform.OS === 'android' ? ', and pictures or scans can\'t be read on Android yet' : ''})` : '';
    return { hits, said: `I searched ${(index ?? []).length} files in ${folders.filter((f) => f.ok).map((f) => f.name).join(', ') || 'your folders'}${skipped} and found nothing matching.${reach}` };
  }
  if (close) return { hits, said: `${describeHit(hits[0], 1)}\n${describeHit(hits[1], 2)}\n${difference(hits[0], hits[1])} Say "open the first one" or "open the second one".${reach}` };
  return { hits, said: `${describeHit(hits[0])}${hits.length > 1 ? ` (${hits.length - 1} weaker match${hits.length > 2 ? 'es' : ''} too.)` : ''} Say "open it" or tap Open.${reach}` };
}

const MIME: Record<string, string> = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', txt: 'text/plain', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', csv: 'text/csv' };
export async function openFile(h: Hit): Promise<string> {
  const name = h.e.rel.split('/').pop();
  try {
    if (Platform.OS === 'ios') { const ok = await AliceNative?.openFile?.(h.e.folderId, h.e.rel); return ok ? `Opening ${name}.` : `I couldn't open ${name}: the folder isn't reachable any more.`; }
    const ext = (h.e.rel.split('.').pop() ?? '').toLowerCase();
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: h.e.uri, type: MIME[ext] ?? '*/*', flags: 1 /* FLAG_GRANT_READ_URI_PERMISSION */ });
    return `Opening ${name}.`;
  } catch (e: any) { return `I couldn't open ${name}: ${String(e?.message ?? e).slice(0, 80)}`; }
}
export async function openNth(n: number): Promise<string> {
  const h = lastHits[n - 1];
  return h ? openFile(h) : 'Search for a file first, then I can open it.';
}
