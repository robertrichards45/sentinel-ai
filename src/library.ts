/** Alice's Library: folders (Forms, Work, Home, Personal, Inbox, and any you create) in Files → On My iPhone →
 *  Alice → Alice Library. Files are filed automatically when saved, found by a loose description, opened full screen
 *  (Quick Look) and kept organized. Folders on the phone outside Alice can be imported or organized in place after
 *  you pick them (iOS only lets an app into folders you choose). */
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { readJson, writeJson } from './storage';
import { lastAttachment } from './attachments';
import { DEFAULT_FOLDERS, classify, search, docxText, pdfText, cleanFolder, type LibItem } from './libraryCore';
import { organizePlan } from './phoneControlCore';
import { formKind, pdfSlots, docxSlots } from './formFillCore';

const ROOT = () => new Directory(Paths.document, 'Alice Library');
const listeners = new Set<() => void>();
export const onLibrary = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const changed = () => listeners.forEach((l) => { try { l(); } catch {} });

function ensure() {
  const root = ROOT(); if (!root.exists) root.create({ intermediates: true });
  for (const f of DEFAULT_FOLDERS) { const d = new Directory(root, f); if (!d.exists) d.create(); }
  return root;
}
function dirFor(folder: string) {
  let d = ensure();
  for (const part of cleanFolder(folder || 'Inbox').split('/')) { d = new Directory(d, part); if (!d.exists) d.create(); }
  return d;
}

type TextCache = Record<string, { m: number; t: string }>;
let cache: TextCache | null = null;
async function textOf(f: File, m: number): Promise<string> {
  cache ??= await readJson<TextCache>('library-text.json', {});
  const hit = cache[f.uri]; if (hit && hit.m === m) return hit.t;
  let t = '';
  try { if (/\.(txt|md|csv)$/i.test(f.name)) t = (await f.text()).slice(0, 20000); else if (/\.docx$/i.test(f.name)) t = docxText(await f.bytes()); else if (/\.pdf$/i.test(f.name) && (f.size ?? 0) < 15 * 1024 * 1024) t = pdfText(await f.bytes()); } catch {}
  cache[f.uri] = { m, t }; return t;
}

/** Every file in the library with its folder path and (for text/Word documents) its words. */
export async function libraryItems(): Promise<LibItem[]> {
  const root = ensure(), out: LibItem[] = [];
  const walk = async (d: Directory, rel: string, depth: number) => {
    for (const e of d.list()) {
      if (e instanceof Directory) { if (depth < 4) await walk(e, rel ? rel + '/' + e.name : e.name, depth + 1); continue; }
      const info: any = (e as File).info?.() ?? {};
      const m = info.modificationTime ?? 0;
      out.push({ path: e.uri, name: e.name, folder: rel || 'Library', modified: m, size: info.size ?? 0, text: await textOf(e as File, m) });
    }
  };
  await walk(root, '', 0);
  if (cache) void writeJson('library-text.json', cache).catch(() => {});
  return out;
}
export function libraryFolders(): string[] {
  const root = ensure(), out: string[] = [];
  const walk = (d: Directory, rel: string, depth: number) => { for (const e of d.list()) if (e instanceof Directory) { const p = rel ? rel + '/' + e.name : e.name; out.push(p); if (depth < 3) walk(e, p, depth + 1); } };
  walk(root, '', 0);
  return out.sort((a, b) => (DEFAULT_FOLDERS.indexOf(a) + 1 || 99) - (DEFAULT_FOLDERS.indexOf(b) + 1 || 99) || a.localeCompare(b));
}

const b64ToBytes = (b64: string) => { const bin = globalThis.atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
async function hasFields(bytes: Uint8Array) { try { const k = formKind(bytes); return k === 'pdf' ? (await pdfSlots(bytes)).length > 0 : k === 'docx' ? docxSlots(bytes).length > 0 : false; } catch { return false; } }
function uniqueFile(dir: Directory, name: string) {
  let f = new File(dir, name); let n = 2;
  while (f.exists) { f = new File(dir, name.replace(/(\.[^.]+)?$/, (ext) => ` (${n})${ext}`)); n++; }
  return f;
}

/** Store bytes in the library; picks the folder automatically unless one is given. */
export async function storeInLibrary(name: string, bytes: Uint8Array, folder?: string): Promise<{ folder: string; file: File }> {
  const text = /\.docx$/i.test(name) ? docxText(bytes) : /\.pdf$/i.test(name) ? pdfText(bytes) : '';
  const dest = folder ? cleanFolder(folder) : classify(name, text, libraryFolders(), await hasFields(bytes));
  const f = uniqueFile(dirFor(dest), name.replace(/[\\/:*?"<>|]/g, '_'));
  f.create(); f.write(bytes); changed();
  return { folder: dest, file: f };
}

let lastMoves: { from: string; to: string }[] = [];

export async function library(a: { action: 'save' | 'find' | 'open' | 'list' | 'create_folder' | 'move' | 'rename' | 'organize' | 'import_folder' | 'organize_phone_folder' | 'undo'; source?: 'attachment' | 'pick' | 'pc'; query?: string; folder?: string; name?: string; byYear?: boolean }): Promise<string> {
  try {
    if (a.action === 'create_folder') {
      const f = cleanFolder(a.folder || a.name || ''); if (!f) return 'What should the folder be called?';
      dirFor(f); changed(); return `Made the ${f} folder in your Library.`;
    }
    if (a.action === 'save') {
      let name = '', bytes: Uint8Array | null = null;
      if (a.source === 'pick') {
        const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
        if (r.canceled || !r.assets?.length) return 'Nothing picked.';
        const done: string[] = [];
        for (const as of r.assets) { const s = await storeInLibrary(a.name && r.assets.length === 1 ? a.name : as.name, await new File(as.uri).bytes(), a.folder); done.push(`${as.name} → ${s.folder}`); }
        return `Saved to your Library: ${done.join('; ')}.`;
      }
      if (a.source === 'pc') {
        const { pcAsk } = await import('./pcFiles');
        const found = await pcAsk('search', { query: a.query || a.name || '' }, 20000);
        const f = (found.items || []).find((i: any) => !i.isDir); if (!f) return `I couldn't find that on your PC.`;
        const got = await pcAsk('download', { path: f.path }, 90000); name = got.name || f.name; bytes = b64ToBytes(got.base64);
      } else {
        const att = lastAttachment(); if (!att) return 'Give me the file first (Read a file on the Talk screen), pick one, or name one on your PC.';
        name = att.name; bytes = b64ToBytes(att.base64);
      }
      const s = await storeInLibrary(a.name || name, bytes!, a.folder);
      return `Saved ${s.file.name} in ${s.folder}.`;
    }
    if (a.action === 'list') {
      const items = await libraryItems(), folders = libraryFolders();
      if (!a.folder) return `Your Library: ${folders.filter((f) => !f.includes('/')).map((f) => `${f} (${items.filter((i) => i.folder === f || i.folder.startsWith(f + '/')).length})`).join(', ')}.`;
      const inFolder = search(items, '', a.folder);
      const { openLibrary } = await import('./screens/Library'); openLibrary({ folder: a.folder });
      return inFolder.length ? `${a.folder} has ${inFolder.length} file${inFolder.length > 1 ? 's' : ''}; it's on screen.` : `${a.folder} is empty.`;
    }
    if (a.action === 'find' || a.action === 'open') {
      const hits = search(await libraryItems(), a.query ?? '', a.folder);
      if (!hits.length) return `Nothing in your Library matches "${a.query}". Want me to look on your PC?`;
      if (a.action === 'open' || hits.length === 1) {
        const f = new File(hits[0].path);
        try { await f.preview(); } catch { const { openLibrary } = await import('./screens/Library'); openLibrary({ query: a.query, folder: a.folder }); }
        return `Opened ${hits[0].name} from ${hits[0].folder}.${hits.length > 1 ? ` (${hits.length - 1} other match${hits.length > 2 ? 'es' : ''} — say "show them" to see the list.)` : ''}`;
      }
      const { openLibrary } = await import('./screens/Library'); openLibrary({ query: a.query, folder: a.folder });
      return `${hits.length} matches; they're on screen: ${hits.slice(0, 4).map((h) => `${h.name} (${h.folder})`).join(', ')}.`;
    }
    if (a.action === 'move' || a.action === 'rename') {
      const hit = search(await libraryItems(), a.query ?? '')[0]; if (!hit) return `I couldn't find "${a.query}" in your Library.`;
      const f = new File(hit.path);
      if (a.action === 'rename') { const ext = hit.name.match(/\.[^.]+$/)?.[0] ?? ''; const nn = (a.name || '').replace(/[\\/:*?"<>|]/g, '_'); if (!nn) return 'What should it be called?'; f.rename(/\.[^.]+$/.test(nn) ? nn : nn + ext); changed(); return `Renamed ${hit.name} to ${f.name}.`; }
      const to = cleanFolder(a.folder || ''); if (!to) return 'Move it to which folder?';
      const dest = uniqueFile(dirFor(to), hit.name); await f.move(dest); lastMoves = [{ from: hit.path, to: dest.uri }]; changed();
      return `Moved ${hit.name} to ${to}.`;
    }
    if (a.action === 'organize') {
      const folders = libraryFolders(), items = (await libraryItems()).filter((i) => i.folder === (a.folder || 'Inbox'));
      lastMoves = []; const moved: string[] = [];
      for (const i of items) { const to = classify(i.name, i.text, folders); if (to === i.folder || to === 'Inbox') continue; const dest = uniqueFile(dirFor(to), i.name); await new File(i.path).move(dest); lastMoves.push({ from: i.path, to: dest.uri }); moved.push(`${i.name} → ${to}`); }
      changed();
      return moved.length ? `Filed ${moved.length}: ${moved.slice(0, 6).join('; ')}${moved.length > 6 ? '…' : ''}. Say "undo" to put them back.` : `Everything in ${a.folder || 'Inbox'} is already where it belongs (or I couldn't tell where it goes).`;
    }
    if (a.action === 'import_folder' || a.action === 'organize_phone_folder') {
      const picked = await Directory.pickDirectoryAsync().catch(() => null);
      if (!picked) return 'No folder picked.';
      const files = picked.list().filter((e): e is File => e instanceof File);
      if (a.action === 'import_folder') { const done: string[] = []; for (const f of files.slice(0, 200)) { const s = await storeInLibrary(f.name, await f.bytes(), a.folder); done.push(s.folder); } const counts = done.reduce<Record<string, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {}); return `Copied ${done.length} file${done.length === 1 ? '' : 's'} from ${picked.name} into your Library: ${Object.entries(counts).map(([k, v]) => `${v} to ${k}`).join(', ')}. The originals are untouched.`; }
      const plan = organizePlan(files.map((f) => ({ name: f.name, modified: (f as any).info?.().modificationTime })), { byYear: a.byYear });
      lastMoves = [];
      for (const p of plan) { let d = picked; for (const part of p.folder.split('/')) { d = new Directory(d, part); if (!d.exists) d.create(); } const src = files.find((f) => f.name === p.name)!; const dest = uniqueFile(d, p.name); const from = src.uri; await src.move(dest); lastMoves.push({ from, to: dest.uri }); }
      return `Organized ${plan.length} file${plan.length === 1 ? '' : 's'} in ${picked.name} into folders by type${a.byYear ? ' and year' : ''}. Nothing was deleted. Say "undo" to put them back.`;
    }
    if (a.action === 'undo') {
      if (!lastMoves.length) return 'Nothing to undo.';
      let n = 0; for (const m of [...lastMoves].reverse()) { try { await new File(m.to).move(new File(m.from)); n++; } catch {} }
      lastMoves = []; changed(); return `Put ${n} file${n === 1 ? '' : 's'} back where they were.`;
    }
    return 'I can save, find, open, list, move, rename or organize files, and make folders.';
  } catch (e: any) { return String(e?.message || e).slice(0, 300); }
}
