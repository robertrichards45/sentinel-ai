/** Alice's Library (pure, unit-tested): folders like Forms, Work, Home; files are filed automatically, found by a
 *  loose description ("the leave form", "my insurance card from last year") using names, folders and the text
 *  inside documents. */
import { unzipSync, strFromU8 } from 'fflate';

export const DEFAULT_FOLDERS = ['Forms', 'Work', 'Home', 'Personal', 'Inbox'];
export type LibItem = { path: string; name: string; folder: string; modified: number; size: number; text?: string };

const STOP = new Set('a an the my me i that this those file files document doc one wrote made from for of on in at to about with and or some it its find get grab show pull up open bring need want please can you could last recent copy version'.split(' '));
const SYN: Record<string, string[]> = { form: ['application', 'request', 'worksheet'], report: ['paper', 'essay'], paper: ['essay', 'report'], resume: ['cv'], photo: ['picture', 'image', 'img'], picture: ['photo', 'image', 'img'], receipt: ['invoice'], bill: ['invoice', 'statement'], schedule: ['roster'], roster: ['schedule'], insurance: ['policy'], taxes: ['tax', 'w2', '1040'] };
const stem = (w: string) => (w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
export function keywords(q: string) {
  const words = [...new Set(q.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).map(stem))];
  return words.map((w) => [w, ...(SYN[w] ?? [])]);
}
/** 0..~3: name hits count most, then folder, then words inside the document. */
export function score(item: LibItem, groups: string[][]) {
  if (!groups.length) return 0;
  const name = item.name.toLowerCase().replace(/[_\-.]+/g, ' '), folder = item.folder.toLowerCase(), text = (item.text ?? '').toLowerCase();
  let s = 0;
  for (const g of groups) s += g.some((w) => name.includes(w)) ? 1 : g.some((w) => folder.includes(w)) ? 0.6 : g.some((w) => text.includes(w)) ? 0.5 : 0;
  return s / groups.length + (name.includes(groups.map((g) => g[0]).join(' ')) ? 0.5 : 0);
}
export function search(items: LibItem[], query: string, folder?: string) {
  const groups = keywords(query);
  const pool = folder ? items.filter((i) => i.folder.toLowerCase().startsWith(folder.toLowerCase())) : items;
  if (!groups.length) return [...pool].sort((a, b) => b.modified - a.modified);
  return pool.map((i) => ({ i, s: score(i, groups) })).filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s || b.i.modified - a.i.modified).map((x) => x.i);
}

const FORM_RE = /\b(form|application|request|worksheet|questionnaire|intake|enrollment|registration|waiver|consent|affidavit|claim)\b/i;
const WORK_RE = /\b(shift|roster|watch|patrol|overtime|memo|training|incident|report|evaluation|counseling|policy|sop|briefing|duty|unit|command|precinct|department|leave request|timesheet)\b/i;
const HOME_RE = /\b(bill|mortgage|lease|rent|insurance|receipt|tax|taxes|w2|1040|recipe|warranty|manual|utility|bank|statement|medical|school|kids?|car|vehicle|registration)\b/i;
/** Which folder a new file belongs in. Existing custom folders win when their name appears in the file's name or text. */
export function classify(name: string, text = '', folders: string[] = DEFAULT_FOLDERS, hasFormFields = false): string {
  const hay = (name + ' ' + text.slice(0, 4000)).toLowerCase().replace(/[_\-.]+/g, ' ');
  const custom = folders.filter((f) => !DEFAULT_FOLDERS.includes(f) && f.length > 2).find((f) => hay.includes(f.toLowerCase()));
  if (custom) return custom;
  if (hasFormFields || FORM_RE.test(name.replace(/[_\-.]+/g, ' '))) return 'Forms';
  if (WORK_RE.test(hay)) return 'Work';
  if (HOME_RE.test(hay)) return 'Home';
  return 'Inbox';
}
/** Plain text of a Word document (for searching inside it). */
export function docxText(bytes: Uint8Array) {
  try { const xml = strFromU8(unzipSync(bytes)['word/document.xml']); return xml.replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').slice(0, 20000); } catch { return ''; }
}
export const cleanFolder = (s: string) => s.replace(/[\\:*?"<>|]/g, '').split('/').map((p) => p.trim()).filter((p) => p && p !== '.' && p !== '..').join('/').slice(0, 80);
