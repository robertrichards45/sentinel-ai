/**
 * File search, pure part (unit-tested): reading Word/PDF text, understanding "the receipt for the tires I
 * bought last summer", scoring files by name + contents + dates, and describing results. Everything here
 * runs on the phone; only the short result description goes to the AI.
 */
import { unzipSync, inflateSync, unzlibSync, strFromU8 } from 'fflate';

export type Entry = {
  folderId: string; folderName: string; rel: string; uri: string; size: number; mtime: number;
  text: string; method: string; error?: string;
};
export type Hit = { e: Entry; score: number; matched: string[]; snippet: string; dateHit?: string; why: string[] };
export type Range = { from: number; to: number; label: string };

// ---------- text from file formats ----------
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeEntities = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);|&#(\d+);|&#x([0-9a-f]+);/gi, (_, n, d, h) => n ? ENT[n.toLowerCase()] : String.fromCharCode(d ? +d : parseInt(h, 16)));

/** Word (.docx): the text of word/document.xml, one line per paragraph. */
export function docxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' });
  const xml = files['word/document.xml'];
  if (!xml) throw new Error('Not a Word document');
  const s = strFromU8(xml);
  return decodeEntities(s.replace(/<w:tab\/>/g, ' ').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

/** Excel (.xlsx): every sheet as tab-separated rows ("Sheet: name" headers), shared and inline strings. */
export function xlsxText(bytes: Uint8Array, maxChars = 20000): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'xl/sharedStrings.xml' || f.name === 'xl/workbook.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name) });
  const shared: string[] = [];
  const ss = files['xl/sharedStrings.xml'] ? strFromU8(files['xl/sharedStrings.xml']) : '';
  for (const si of ss.match(/<si>[\s\S]*?<\/si>/g) ?? []) shared.push(decodeEntities((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
  const names = files['xl/workbook.xml'] ? [...strFromU8(files['xl/workbook.xml']).matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => decodeEntities(m[1])) : [];
  const sheets = Object.keys(files).filter((n) => n.startsWith('xl/worksheets/')).sort((a, b) => +a.replace(/\D/g, '') - +b.replace(/\D/g, ''));
  let out = '';
  for (const [i, n] of sheets.entries()) {
    const xml = strFromU8(files[n]);
    out += `Sheet: ${names[i] ?? i + 1}\n`;
    for (const row of xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) ?? []) {
      const cells: string[] = [];
      for (const c of row.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []) {
        const type = (c.match(/ t="([^"]+)"/) ?? [])[1];
        const v = (c.match(/<v>([\s\S]*?)<\/v>/) ?? [])[1];
        const inline = (c.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/) ?? [])[1];
        cells.push(type === 's' && v != null ? shared[+v] ?? '' : inline != null ? decodeEntities(inline) : v != null ? decodeEntities(v) : '');
      }
      if (cells.some(Boolean)) out += cells.join('\t') + '\n';
      if (out.length > maxChars) return out.slice(0, maxChars);
    }
  }
  return out.trim();
}

/** Literal strings in a PDF content stream: (text) Tj, [(te) -20 (xt)] TJ. */
function pdfStrings(content: string): string {
  const out: string[] = [];
  const re = /\[((?:\\.|[^\]])*)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|")|(T\*|Td|TD|ET)/g;
  let m: RegExpExecArray | null;
  const unesc = (s: string) => s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, c) => /^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ({ n: '\n', r: '', t: ' ', b: '', f: '' } as any)[c] ?? c);
  while ((m = re.exec(content))) {
    if (m[1] !== undefined) {
      let line = '';
      const parts = /\(((?:\\.|[^\\)])*)\)|(-?\d+\.?\d*)/g; let p: RegExpExecArray | null;
      while ((p = parts.exec(m[1]))) { if (p[1] !== undefined) line += unesc(p[1]); else if (+p[2] < -200) line += ' '; }
      out.push(line + ' ');
    } else if (m[2] !== undefined) out.push(unesc(m[2]) + ' ');
    else out.push('\n');
  }
  return out.join('').replace(/[ \t]+/g, ' ');
}

/**
 * PDF text layer without a native library (Android; iPhone uses PDFKit). Handles the common case of text
 * stored as plain strings in compressed streams. Scans (pictures of pages) have no text: returns ''.
 */
export function pdfText(bytes: Uint8Array, maxChars = 20000): string {
  const bin = latin1(bytes);
  let out = '';
  const re = /stream\r?\n/g; let m: RegExpExecArray | null;
  while ((m = re.exec(bin)) && out.length < maxChars) {
    const start = m.index + m[0].length;
    const end = bin.indexOf('endstream', start);
    if (end < 0) break;
    const dict = bin.slice(Math.max(0, m.index - 300), m.index);
    if (/\/Subtype\s*\/Image|\/Type\s*\/XObject|\/FontFile|\/Length1/.test(dict.slice(dict.lastIndexOf('<<')))) { re.lastIndex = end; continue; }
    let data = bytes.subarray(start, end);
    let text = '';
    try {
      if (/FlateDecode/.test(dict.slice(dict.lastIndexOf('<<')))) { try { data = unzlibSync(data); } catch { data = inflateSync(data.subarray(2)); } }
      text = latin1(data);
    } catch { re.lastIndex = end; continue; }
    if (/\bBT\b/.test(text)) out += pdfStrings(text) + '\n';
    re.lastIndex = end;
  }
  return out.replace(/\n{3,}/g, '\n\n').trim().slice(0, maxChars);
}
function latin1(b: Uint8Array): string { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 8192))); return s; }

export const TEXT_EXT = /\.(txt|md|csv|json|log|html?|xml|tsv|rtf)$/i;
export const READABLE = /\.(txt|md|csv|json|log|html?|xml|tsv|rtf|pdf|docx|xlsx|jpe?g|png|heic|heif|tiff?)$/i;

// ---------- understanding the request ----------
const STOP = new Set('a an the and or of for to in on at my me i we our you your it its this that these those with from by about find look search show get open where is are was were did do does have has had file files document documents doc docs folder folders please can could would some any one which what when ive i\'ve bought buy purchased got paid last this next ago'.split(' '));
const SYN: Record<string, string[]> = {
  receipt: ['receipt', 'invoice', 'order', 'purchase', 'total', 'paid', 'subtotal', 'bill'],
  invoice: ['invoice', 'receipt', 'bill', 'total', 'amount due'],
  tire: ['tire', 'tires', 'tyre', 'tyres', 'wheel'],
  car: ['car', 'vehicle', 'auto', 'truck'],
  insurance: ['insurance', 'policy', 'premium', 'coverage'],
  lease: ['lease', 'rental', 'rent', 'tenant', 'landlord'],
  tax: ['tax', 'irs', 'w-2', 'w2', '1099', '1040', 'return'],
  resume: ['resume', 'résumé', 'cv', 'curriculum vitae'],
  warranty: ['warranty', 'guarantee'],
  medical: ['medical', 'doctor', 'clinic', 'hospital', 'patient'],
  bank: ['bank', 'statement', 'account'],
};
export function stem(w: string): string {
  w = w.toLowerCase().replace(/[’']s$/, '');
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 3 && w.endsWith('es') && /(ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}
/** Concepts to look for: each is a set of words, any of which counts. */
export function concepts(query: string): string[][] {
  const words = query.toLowerCase().replace(/[^a-z0-9à-ÿ\-\s]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w) && !/^(19|20)\d\d$/.test(w));
  const seasons = /^(summer|winter|spring|fall|autumn|january|february|march|april|may|june|july|august|september|october|november|december|year|month|week|yesterday|today)$/;
  return words.filter((w) => !seasons.test(w)).map((w) => { const s = stem(w); return SYN[s] ?? (s === w ? [w] : [w, s]); });
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** "last summer", "this spring", "in March", "last year", "2025", "last month" → a date range (local time). */
export function timeHint(query: string, now = new Date()): Range | null {
  const q = query.toLowerCase(); const y = now.getFullYear(), mo = now.getMonth();
  const R = (a: Date, b: Date, label: string): Range => ({ from: a.getTime(), to: b.getTime(), label });
  const season = q.match(/\b(last|this|past)?\s*(summer|winter|spring|fall|autumn)\b/);
  if (season) {
    const s = season[2] === 'autumn' ? 'fall' : season[2];
    const span: Record<string, [number, number]> = { spring: [2, 4], summer: [5, 7], fall: [8, 10], winter: [11, 13] };
    const [a, b] = span[s];
    // Most recent one that has finished ("last summer" in December = this year's; in July = last year's).
    // "this summer" = this year's; otherwise the most recent one that has ended ("last summer" in December
    // is this year's, in July it's last year's). Winter runs Dec–Feb and is named by its December.
    let yr = y;
    if (season[1] === 'this') { if (s === 'winter' && mo <= 1) yr = y - 1; }
    else if (new Date(yr, b + 1, 1).getTime() > now.getTime()) yr = y - 1;
    return R(new Date(yr, a, 1), new Date(yr, b + 1, 1), `${s} ${s === 'winter' ? `${yr}–${String(yr + 1).slice(2)}` : yr}`);
  }
  if (/\blast year\b/.test(q)) return R(new Date(y - 1, 0, 1), new Date(y, 0, 1), String(y - 1));
  if (/\bthis year\b/.test(q)) return R(new Date(y, 0, 1), new Date(y + 1, 0, 1), String(y));
  if (/\blast month\b/.test(q)) return R(new Date(y, mo - 1, 1), new Date(y, mo, 1), MONTHS[(mo + 11) % 12]);
  const mn = q.match(new RegExp(`\\b(?:in|from|during|last)?\\s*(${MONTHS.join('|')})(?:\\s+(\\d{4}))?\\b`));
  if (mn) { const m = MONTHS.indexOf(mn[1]); const yr = mn[2] ? +mn[2] : (m > mo ? y - 1 : y); return R(new Date(yr, m, 1), new Date(yr, m + 1, 1), `${mn[1]} ${yr}`); }
  const yy = q.match(/\b(19|20)\d\d\b/);
  if (yy) { const yr = +yy[0]; return R(new Date(yr, 0, 1), new Date(yr + 1, 0, 1), String(yr)); }
  return null;
}

/** Dates written in a document (6/14/2026, 2026-06-14, June 14, 2026, 14 Jun 2026). */
export function datesIn(text: string): { at: number; raw: string }[] {
  const out: { at: number; raw: string }[] = [];
  const t = text.slice(0, 20000);
  for (const m of t.matchAll(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.]((?:19|20)?\d{2})\b/g)) { let yr = +m[3]; if (yr < 100) yr += 2000; const d = new Date(yr, +m[1] - 1, +m[2]); if (d.getMonth() === +m[1] - 1) out.push({ at: d.getTime(), raw: m[0] }); }
  for (const m of t.matchAll(/\b((?:19|20)\d{2})-(\d{2})-(\d{2})\b/g)) out.push({ at: new Date(+m[1], +m[2] - 1, +m[3]).getTime(), raw: m[0] });
  const mon = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
  for (const m of t.matchAll(new RegExp(`\\b${mon}\\s+(\\d{1,2}),?\\s+((?:19|20)\\d{2})\\b`, 'gi'))) out.push({ at: new Date(+m[3], MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3))), +m[2]).getTime(), raw: m[0] });
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})\\s+${mon}\\s+((?:19|20)\\d{2})\\b`, 'gi'))) out.push({ at: new Date(+m[3], MONTHS.findIndex((x) => x.startsWith(m[2].toLowerCase().slice(0, 3))), +m[1]).getTime(), raw: m[0] });
  return out;
}

// ---------- scoring ----------
const norm = (s: string) => s.toLowerCase().replace(/[_\-.]+/g, ' ');
function findWord(hay: string, w: string): number {
  const re = new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
  const m = re.exec(hay); return m ? m.index + m[1].length : -1;
}
function snippetAt(text: string, i: number): string {
  const a = Math.max(0, i - 50), b = Math.min(text.length, i + 90);
  return (a > 0 ? '…' : '') + text.slice(a, b).replace(/\s+/g, ' ').trim() + (b < text.length ? '…' : '');
}

export function scoreEntry(e: Entry, cs: string[][], range: Range | null): Hit | null {
  const name = norm(e.rel.split('/').pop() ?? e.rel), path = norm(e.rel), text = e.text ?? '';
  let score = 0, firstAt = -1; const matched: string[] = [], why: string[] = [];
  let conceptsHit = 0;
  for (const c of cs) {
    let best = 0, word = '';
    for (const w of c) {
      if (findWord(name, w) >= 0) { if (best < 3) { best = 3; word = w; } }
      else if (findWord(path, w) >= 0) { if (best < 2) { best = 2; word = w; } }
      else { const i = findWord(text, w); if (i >= 0) { if (best < 1.5) { best = 1.5; word = w; } if (firstAt < 0) firstAt = i; } }
    }
    if (best) { score += best; conceptsHit++; matched.push(word); }
  }
  if (cs.length && conceptsHit === 0) return null;
  if (cs.length > 1 && conceptsHit === cs.length) { score += 2; }
  let dateHit: string | undefined;
  if (range) {
    const d = datesIn(text).find((x) => x.at >= range.from && x.at < range.to);
    if (d) { score += 3; dateHit = d.raw; why.push(`dated ${d.raw}`); }
    else if (e.mtime >= range.from && e.mtime < range.to) { score += 1.5; why.push(`saved in ${range.label}`); }
    else if (!cs.length) return null;
    else { score -= 2; why.push(`not from ${range.label}`); }
  }
  if (matched.length) why.unshift(`matched “${matched.join('”, “')}”${firstAt >= 0 ? ' inside the file' : ' in the name'}`);
  const snippet = firstAt >= 0 ? snippetAt(text, firstAt) : '';
  return { e, score, matched, snippet, dateHit, why };
}

export function searchIndex(index: Entry[], query: string, now = new Date()): { hits: Hit[]; range: Range | null; concepts: string[][]; close: boolean } {
  const cs = concepts(query), range = timeHint(query, now);
  const hits = index.map((e) => scoreEntry(e, cs, range)).filter(Boolean) as Hit[];
  hits.sort((a, b) => b.score - a.score || b.e.mtime - a.e.mtime);
  const close = hits.length > 1 && hits[1].score >= hits[0].score * 0.8;
  return { hits: hits.slice(0, 8), range, concepts: cs, close };
}

const fmtDate = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const where = (e: Entry) => { const parts = e.rel.split('/'); parts.pop(); return parts.length ? `${e.folderName}/${parts.join('/')}` : e.folderName; };
const how = (m: string) => m === 'pdf-ocr' || m === 'ocr' ? ' (text read from the scan)' : '';

export function describeHit(h: Hit, n?: number): string {
  const name = h.e.rel.split('/').pop();
  return `${n ? `${n}. ` : ''}${name}, in ${where(h.e)} (saved ${fmtDate(h.e.mtime)}). ${h.why.join('; ')}${how(h.e.method)}.${h.snippet ? ` It says: “${h.snippet}”` : ''}`;
}

/** How two likely files differ, so the user can pick. */
export function difference(a: Hit, b: Hit): string {
  const bits: string[] = [];
  if (where(a.e) !== where(b.e)) bits.push(`the first is in ${where(a.e)}, the second in ${where(b.e)}`);
  if (a.dateHit && b.dateHit && a.dateHit !== b.dateHit) bits.push(`the first is dated ${a.dateHit}, the second ${b.dateHit}`);
  else if (Math.abs(a.e.mtime - b.e.mtime) > 86400000) bits.push(`the first was saved ${fmtDate(a.e.mtime)}, the second ${fmtDate(b.e.mtime)}`);
  const ua = a.matched.filter((w) => !b.matched.includes(w)), ub = b.matched.filter((w) => !a.matched.includes(w));
  if (ua.length) bits.push(`only the first mentions “${ua.join('”, “')}”`);
  if (ub.length) bits.push(`only the second mentions “${ub.join('”, “')}”`);
  const ta = (a.e.text.match(/\$\s?\d[\d,]*\.\d{2}/g) ?? []).pop(), tb = (b.e.text.match(/\$\s?\d[\d,]*\.\d{2}/g) ?? []).pop();
  if (ta && tb && ta !== tb) bits.push(`amounts ${ta} vs ${tb}`);
  if (!bits.length) bits.push(a.e.size !== b.e.size ? `they are different sizes (${Math.round(a.e.size / 1024)} KB vs ${Math.round(b.e.size / 1024)} KB)` : 'they look almost the same; they may be copies');
  return `Two files could be right: ${bits.join('; ')}.`;
}
