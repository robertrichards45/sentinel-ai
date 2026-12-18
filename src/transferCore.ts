/**
 * "Move my data": one file that carries everything Alice keeps in her Documents folder
 * (memories, people, lists, notes, settings, the roster database, saved photos and documents)
 * from one copy of Alice to another, for example from a Sideloadly install to the TestFlight app.
 * Keychain secrets (Gmail, Home Assistant, IFTTT) are never included; they are reconnected by hand.
 */
export const TRANSFER_FORMAT = 'alice-transfer';
export const TRANSFER_VERSION = 1;
export const TRANSFER_EXTENSION = '.alicedata';
export const PRE_TRANSFER_PREFIX = 'Alice pre-transfer backup';

export type TransferEntry = { path: string; b64: string };
export type TransferArchive = {
  format: typeof TRANSFER_FORMAT; version: number; createdAt: string;
  app: { version: string | null; build: string | null };
  documentUri: string; files: TransferEntry[];
};

/** Relative path inside Documents, '/'-separated, no empty, '.' or '..' segments. */
export function safeRelativePath(path: unknown): path is string {
  if (typeof path !== 'string' || !path || path.length > 1024 || path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  return path.split('/').every(seg => seg !== '' && seg !== '.' && seg !== '..');
}

/** Files that never travel: earlier pre-transfer backups and transfer files themselves. */
export function shouldExport(path: string): boolean {
  const top = path.split('/')[0];
  if (top.startsWith(PRE_TRANSFER_PREFIX)) return false;
  if (path.toLowerCase().endsWith(TRANSFER_EXTENSION)) return false;
  // SQLite's shared-memory index is rebuilt on open; a stale copy can confuse it. The -wal file does travel.
  if (path.endsWith('-shm')) return false;
  return true;
}

export function buildArchive(files: TransferEntry[], meta: { createdAt: Date; version: string | null; build: string | null; documentUri: string }): string {
  const archive: TransferArchive = {
    format: TRANSFER_FORMAT, version: TRANSFER_VERSION, createdAt: meta.createdAt.toISOString(),
    app: { version: meta.version, build: meta.build }, documentUri: meta.documentUri,
    files: files.filter(f => shouldExport(f.path)),
  };
  return JSON.stringify(archive);
}

const B64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Throws an Error with a message fit to show the user. */
export function parseArchive(text: string): TransferArchive {
  let raw: any;
  try { raw = JSON.parse(text); } catch { throw new Error('That file isn’t an Alice data file. Pick the .alicedata file you saved from the other copy of Alice.'); }
  if (!raw || typeof raw !== 'object' || raw.format !== TRANSFER_FORMAT) throw new Error('That file isn’t an Alice data file. Pick the .alicedata file you saved from the other copy of Alice.');
  if (typeof raw.version !== 'number' || raw.version > TRANSFER_VERSION) throw new Error('This data file was made by a newer Alice. Update this copy of Alice first, then try again.');
  if (!Array.isArray(raw.files)) throw new Error('This data file is damaged (no file list). Save it again from the other copy of Alice.');
  const seen = new Set<string>();
  for (const f of raw.files) {
    if (!f || !safeRelativePath(f.path) || typeof f.b64 !== 'string' || f.b64.length % 4 !== 0 || !B64.test(f.b64)) throw new Error('This data file is damaged. Save it again from the other copy of Alice.');
    if (seen.has(f.path)) throw new Error('This data file is damaged (a file appears twice). Save it again from the other copy of Alice.');
    seen.add(f.path);
  }
  return {
    format: TRANSFER_FORMAT, version: raw.version, createdAt: String(raw.createdAt ?? ''),
    app: { version: raw.app?.version ?? null, build: raw.app?.build ?? null },
    documentUri: typeof raw.documentUri === 'string' ? raw.documentUri : '',
    files: raw.files.filter((f: TransferEntry) => shouldExport(f.path)),
  };
}

/**
 * Saved photo and document links contain the old app's private folder address, which differs between
 * copies of Alice. Rewrite them to this copy's folder in JSON text (plain and percent-encoded forms).
 */
export function rewriteDocumentUris(text: string, fromUri: string, toUri: string): string {
  const norm = (u: string) => u.endsWith('/') ? u : u + '/';
  if (!fromUri || !toUri) return text;
  const from = norm(fromUri), to = norm(toUri);
  if (from === to) return text;
  const variants = new Map<string, string>([[from, to]]);
  const bare = (u: string) => u.replace(/^file:\/\//, '');
  variants.set(bare(from), bare(to));
  try { variants.set(decodeURI(from), decodeURI(to)); variants.set(decodeURI(bare(from)), decodeURI(bare(to))); } catch { /* not encoded */ }
  let out = text;
  for (const [a, b] of [...variants].sort((x, y) => y[0].length - x[0].length)) if (a) out = out.split(a).join(b);
  return out;
}

export function describeSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Decoded size of a base64 string. */
export const b64Bytes = (b64: string) => Math.floor(b64.length * 3 / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
