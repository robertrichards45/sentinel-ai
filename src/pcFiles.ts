/** Phone Alice fetches a file from the paired PC by voice: search the whole PC by name, then send it to the phone.
 *  Works from anywhere (through Alice's server) whenever the PC is on and the desktop app is running. */
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import { desktopFilesRequest, desktopFilesResult } from './ai';

import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Query, AssetField, MediaType, requestPermissionsAsync } from 'expo-media-library';
import { pickFile, resolvePcFolder, type Item } from './pcFilesCore';
const OFFLINE = "I can't reach your PC right now. It's probably off, asleep, or the Alice desktop app isn't running.";

export async function pcAsk(op: 'search' | 'download' | 'roots' | 'upload' | 'task', payload: Record<string, unknown>, timeoutMs: number): Promise<any> {
  const r = await desktopFilesRequest(op, payload);
  if (!r.online) throw Error(OFFLINE);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await desktopFilesResult(r.reqId);
    if (res.ready) { if (!res.result?.ok) throw Error(res.result?.error || 'Your PC could not do that.'); return res.result; }
    await new Promise((ok) => setTimeout(ok, 500));
  }
  throw Error("Your PC didn't answer in time. It may be busy or just went to sleep.");
}

const size = (b?: number) => (b ? (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB') : '');
const when = (t?: number) => (t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

export async function fetchFromPc(query?: string, path?: string, choice?: number): Promise<string> {
  try {
    let target: Item | null = null;
    if (path) target = { name: path.split(/[\\/]/).pop() || 'file', path };
    else {
      if (!query?.trim()) return 'Which file do you need from your PC?';
      const found = await pcAsk('search', { query: query.trim() }, 20000);
      const files: Item[] = (found.items || []).filter((i: Item) => !i.isDir);
      if (!files.length) return `I couldn't find anything on your PC matching "${query}". Try a word that's in the file or its name.${found.partial ? ' The search ran out of time; try more exact words.' : ''}`;
      target = choice && files[choice - 1] ? files[choice - 1] : pickFile(files, query);
      if (!target) return `I found ${files.length} matches on your PC. Which one?\n` + files.slice(0, 6).map((f, i) => `${i + 1}. ${f.name} (${[size(f.size), when(f.modifiedAt), (f as any).match === 'contents' ? 'matched inside the file' : ''].filter(Boolean).join(', ')}) — ${f.path}`).join('\n') + '\nSay the number or the name, and I\'ll send it.';
    }
    const got = await pcAsk('download', { path: target.path }, 90000);
    const dir = new Directory(Paths.document, 'From PC');
    if (!dir.exists) dir.create({ intermediates: true });
    const local = new File(dir, String(got.name || target.name).replace(/[\\/:*?"<>|]/g, '_'));
    local.create({ overwrite: true });
    const bin = globalThis.atob(got.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    local.write(bytes);
    Sharing.shareAsync(local.uri, { dialogTitle: local.name }).catch(() => {});
    return `Got ${local.name} (${size(got.bytes)}) from your PC. It's saved in Files, On My iPhone, Alice, From PC, and the share sheet is open so you can send or save it.`;
  } catch (e: any) {
    return String(e?.message || e).slice(0, 300);
  }
}

/** Phone → PC: send a photo or file from this phone into a folder on the PC (Desktop by default). */
export async function sendToPc(source: 'latest_photo' | 'photo' | 'file' = 'latest_photo', folder?: string): Promise<string> {
  try {
    let uri: string | null = null, name = '';
    if (source === 'latest_photo') {
      const perm = await requestPermissionsAsync();
      if (!perm.granted) return 'I need Photos access to send your latest photo.';
      const [a] = await new Query().eq(AssetField.MEDIA_TYPE, MediaType.IMAGE).orderBy({ key: AssetField.CREATION_TIME, ascending: false }).limit(1).exe();
      if (!a) return 'There are no photos on this phone.';
      uri = await a.getUri(); name = (await a.getFilename()) || 'photo.jpg';
    } else if (source === 'photo') {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 1 });
      if (r.canceled || !r.assets?.[0]) return 'Nothing picked, so nothing was sent.';
      uri = r.assets[0].uri; name = r.assets[0].fileName || uri.split('/').pop() || 'photo.jpg';
    } else {
      const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (r.canceled || !r.assets?.[0]) return 'Nothing picked, so nothing was sent.';
      uri = r.assets[0].uri; name = r.assets[0].name;
    }
    const f = new File(uri);
    if ((f.size ?? 0) > 50 * 1048576) return `That file is ${Math.round((f.size ?? 0) / 1048576)} MB; the limit to the PC is 50 MB.`;
    const roots = (await pcAsk('roots', {}, 15000)).roots || [];
    const dir = resolvePcFolder(roots, folder);
    if (!dir) return `I couldn't find a folder called "${folder}" on your PC. Try Desktop, Documents or Downloads.`;
    const dest = dir + '\\' + name.replace(/[\\/:*?"<>|]/g, '_');
    const res = await pcAsk('upload', { path: dest, base64: await f.base64(), conflictPolicy: 'keep_both' }, 90000);
    return `Sent ${name} to your PC: ${res.path || dest}.`;
  } catch (e: any) {
    return String(e?.message || e).slice(0, 300);
  }
}


/** "Do this on my computer": Alice on the PC does the job with her own tools and answers back here. */
export async function doOnPc(goal: string): Promise<string> {
  try {
    const r = await pcAsk('task', { goal }, 100000);
    return 'Your PC: ' + String(r.text || 'Done.');
  } catch (e: any) {
    const m = String(e?.message || e);
    if (/in time/.test(m)) return "Your PC is still working on it. I'll put its answer in your notes when it's done.";
    return m;
  }
}
