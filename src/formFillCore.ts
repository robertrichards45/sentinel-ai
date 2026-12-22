/** Fill real forms: fillable PDFs (AcroForm boxes) and Word documents (content controls, "Label: ____" lines, and
 *  empty table cells next to a label). Pure and unit-tested; the app layer (formFill.ts) asks the AI which value
 *  goes in which box and asks Robert for anything it doesn't know. Every value is checked against its box first,
 *  so a name never lands in a date box and a dropdown only gets one of its own options. */
import { PDFDocument, PDFTextField, PDFCheckBox, PDFDropdown, PDFRadioGroup, PDFOptionList, StandardFonts, rgb } from 'pdf-lib';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

export type SlotKind = 'text' | 'date' | 'checkbox' | 'choice' | 'signature';
export type Slot = { id: string; label: string; kind: SlotKind; options?: string[]; maxLength?: number; current?: string | boolean;
  /** Flat or scanned PDFs: where to write on the page (box is ymin, xmin, ymax, xmax on a 0–1000 grid, top-left origin). */
  spot?: { page: number; box: [number, number, number, number] } };
export type FormKind = 'pdf' | 'docx';
export type FillResult = { bytes: Uint8Array; applied: string[]; rejected: { id: string; reason: string }[] };

const DATE_RE = /\b(date|dob|birth|born|expir|issued|effective|start|end|day)\b/i;
const SIGN_RE = /\b(signature|sign here|signed)\b/i;
const NAME_RE = /\b(name|signature|printed)\b/i;
const tidy = (s: string) => s.replace(/[_\s]+$/g, '').replace(/^[\s:]+|[\s:]+$/g, '').replace(/\s+/g, ' ').trim();
const humanize = (s: string) => tidy(s.replace(/\[\d+\]/g, '').replace(/^.*\./, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '));
const kindFor = (label: string): SlotKind => (SIGN_RE.test(label) ? 'signature' : DATE_RE.test(label) && !NAME_RE.test(label) ? 'date' : 'text');

/** Checks one value against its box. Returns the value to write, or a reason it was refused. */
export function checkValue(slot: Slot, v: unknown): { ok: true; value: string | boolean } | { ok: false; reason: string } {
  if (slot.kind === 'checkbox') {
    if (typeof v === 'boolean') return { ok: true, value: v };
    if (typeof v === 'string' && /^(yes|true|x|checked|on)$/i.test(v.trim())) return { ok: true, value: true };
    if (typeof v === 'string' && /^(no|false|unchecked|off)$/i.test(v.trim())) return { ok: true, value: false };
    return { ok: false, reason: 'a checkbox needs yes or no' };
  }
  if (typeof v !== 'string' && typeof v !== 'number') return { ok: false, reason: 'no value' };
  const s = String(v).trim();
  if (!s) return { ok: false, reason: 'empty' };
  if (slot.kind === 'signature') return { ok: false, reason: 'signatures are left for you to sign' };
  if (slot.kind === 'choice') {
    const hit = slot.options?.find((o) => o.toLowerCase() === s.toLowerCase());
    return hit ? { ok: true, value: hit } : { ok: false, reason: `must be one of: ${(slot.options ?? []).join(', ')}` };
  }
  if (slot.kind === 'date') {
    if (!/\d/.test(s) || /^[a-z ,.'-]+$/i.test(s)) return { ok: false, reason: 'a date box needs a date' };
  } else if (NAME_RE.test(slot.label) && !/\b(date|birth)\b/i.test(slot.label) && /^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/.test(s)) {
    return { ok: false, reason: 'a name box got a date' };
  }
  if (slot.maxLength && s.length > slot.maxLength) return { ok: false, reason: `longer than the box allows (${slot.maxLength})` };
  return { ok: true, value: s };
}

// ---------- PDF ----------
export async function pdfSlots(bytes: Uint8Array): Promise<Slot[]> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const out: Slot[] = [];
  for (const f of doc.getForm().getFields()) {
    const id = f.getName(), label = humanize(id) || id;
    if (f instanceof PDFCheckBox) out.push({ id, label, kind: 'checkbox', current: f.isChecked() });
    else if (f instanceof PDFDropdown || f instanceof PDFOptionList) out.push({ id, label, kind: 'choice', options: f.getOptions(), current: f.getSelected()[0] });
    else if (f instanceof PDFRadioGroup) out.push({ id, label, kind: 'choice', options: f.getOptions(), current: f.getSelected() ?? undefined });
    else if (f instanceof PDFTextField) { const ml = f.getMaxLength(); out.push({ id, label, kind: kindFor(label), ...(ml ? { maxLength: ml } : {}), current: f.getText() ?? undefined }); }
  }
  return out;
}

export async function fillPdf(bytes: Uint8Array, slots: Slot[], values: Record<string, unknown>): Promise<FillResult> {
  if (slots.some((x) => x.spot)) return fillFlatPdf(bytes, slots, values);
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const form = doc.getForm(), applied: string[] = [], rejected: FillResult['rejected'] = [];
  for (const [id, v] of Object.entries(values)) {
    const slot = slots.find((s) => s.id === id);
    if (!slot) { rejected.push({ id, reason: 'no such box' }); continue; }
    const c = checkValue(slot, v);
    if (!c.ok) { rejected.push({ id, reason: c.reason }); continue; }
    const f = form.getField(id);
    if (f instanceof PDFCheckBox) (c.value ? f.check() : f.uncheck());
    else if (f instanceof PDFDropdown || f instanceof PDFOptionList) f.select(String(c.value));
    else if (f instanceof PDFRadioGroup) f.select(String(c.value));
    else if (f instanceof PDFTextField) f.setText(String(c.value));
    applied.push(id);
  }
  return { bytes: await doc.save(), applied, rejected };
}

// ---------- Word (.docx) ----------
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const textOf = (xml: string) => unesc([...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''));
const run = (v: string) => `<w:r><w:t xml:space="preserve">${esc(v)}</w:t></w:r>`;

type DocxLoc = { type: 'sdt'; index: number } | { type: 'blank'; index: number } | { type: 'cell'; row: number; cell: number } | { type: 'colon'; index: number };
type DocxSlot = Slot & { loc: DocxLoc };

function scanDocx(xml: string): DocxSlot[] {
  const slots: DocxSlot[] = [];
  // 1) Content controls (Word's "fill-in" boxes).
  let i = 0;
  for (const m of xml.matchAll(/<w:sdt>([\s\S]*?)<\/w:sdt>/g)) {
    const pr = /<w:sdtPr>([\s\S]*?)<\/w:sdtPr>/.exec(m[1])?.[1] ?? '';
    const name = /<w:alias w:val="([^"]*)"/.exec(pr)?.[1] || /<w:tag w:val="([^"]*)"/.exec(pr)?.[1] || '';
    const isBox = /<w:checkbox|<w14:checkbox/.test(pr), list = [...pr.matchAll(/<w:listItem[^>]*w:displayText="([^"]*)"/g)].map((x) => unesc(x[1]));
    if (name) slots.push({ id: 'sdt' + i, label: unesc(name), kind: isBox ? 'checkbox' : list.length ? 'choice' : kindFor(name), ...(list.length ? { options: list } : {}), loc: { type: 'sdt', index: i } });
    i++;
  }
  // 2) Underscore blanks: "Name: ________   Date: ______".
  let b = 0;
  for (const p of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    if (/<w:sdt>/.test(p[0])) continue;
    const t = textOf(p[0]);
    const re = /([A-Za-z][^_:]{0,60}?):?\s*_{3,}/g; let mm: RegExpExecArray | null;
    while ((mm = re.exec(t))) { const label = tidy(mm[1]); slots.push({ id: 'blank' + b, label, kind: kindFor(label), loc: { type: 'blank', index: b } }); b++; }
    if (!/_{3,}/.test(t)) b += 0;
  }
  // 3) Table cells: an empty cell right after a label cell.
  let r = 0;
  for (const row of xml.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)) {
    const cells = [...row[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((c) => c[0]);
    cells.forEach((c, k) => {
      if (k === 0 || textOf(c).trim()) return;
      const label = tidy(textOf(cells[k - 1]));
      if (label && label.length <= 80 && !/_{3,}/.test(label)) slots.push({ id: `cell${r}_${k}`, label, kind: kindFor(label), loc: { type: 'cell', row: r, cell: k } });
    });
    r++;
  }
  // 4) A paragraph that is only "Label:" with nothing after it (outside tables).
  let c = 0;
  const noTables = xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (m) => m.replace(/<w:p[ >]/g, '<w:pX '));
  for (const p of noTables.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const t = textOf(p[0]).trim();
    if (/^[A-Za-z][^:]{0,60}:$/.test(t)) { const label = tidy(t); slots.push({ id: 'colon' + c, label, kind: kindFor(label), loc: { type: 'colon', index: c } }); }
    if (/^[A-Za-z][^:]{0,60}:$/.test(t)) c++;
  }
  return slots;
}

function docxXml(bytes: Uint8Array) {
  const files = unzipSync(bytes);
  const main = files['word/document.xml'];
  if (!main) throw Error('This Word file has no document body.');
  return { files, xml: strFromU8(main) };
}
export function docxSlots(bytes: Uint8Array): Slot[] { return scanDocx(docxXml(bytes).xml).map(({ loc, ...s }) => s); }

export function fillDocx(bytes: Uint8Array, values: Record<string, unknown>): FillResult {
  const { files, xml: original } = docxXml(bytes);
  const slots = scanDocx(original);
  let xml = original;
  const applied: string[] = [], rejected: FillResult['rejected'] = [];
  const ok: Record<string, string | boolean> = {};
  for (const [id, v] of Object.entries(values)) {
    const slot = slots.find((s) => s.id === id);
    if (!slot) { rejected.push({ id, reason: 'no such box' }); continue; }
    const c = checkValue(slot, v);
    if (!c.ok) { rejected.push({ id, reason: c.reason }); continue; }
    ok[id] = c.value; applied.push(id);
  }
  const txt = (v: string | boolean) => (typeof v === 'boolean' ? (v ? '☒' : '☐') : v);
  // Content controls
  let si = 0;
  xml = xml.replace(/<w:sdt>([\s\S]*?)<\/w:sdt>/g, (all, inner) => {
    const id = 'sdt' + si++; if (!(id in ok)) return all;
    const val = txt(ok[id]);
    const body = inner.replace(/<w:showingPlcHdr\/>/g, '').replace(/(<w:sdtContent>)([\s\S]*?)(<\/w:sdtContent>)/, (_m: string, a: string, content: string, z: string) => {
      let first = true;
      const filled = content.replace(/(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g, (_x: string, o: string, _t: string, e: string) => { const r = first ? `<w:t xml:space="preserve">${esc(val)}${e}` : `${o}${e}`; first = false; return r; });
      return a + (first ? content.replace(/<\/w:p>/, run(val) + '</w:p>') : filled) + z;
    });
    return `<w:sdt>${body}</w:sdt>`;
  });
  // Underscore blanks (counted in document order across w:t runs)
  let bi = 0;
  xml = xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => {
    if (/<w:sdt>/.test(p)) return p;
    return p.replace(/(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g, (_m, o, t, e) => {
      const nt = t.replace(/_{3,}/g, (u: string) => { const id = 'blank' + bi++; return id in ok ? esc(String(txt(ok[id]))) : u; });
      return (nt !== t ? '<w:t xml:space="preserve">' : o) + nt + e;
    });
  });
  // Table cells
  let ri = 0;
  xml = xml.replace(/<w:tr[ >][\s\S]*?<\/w:tr>/g, (row) => {
    const r = ri++; let k = -1;
    return row.replace(/<w:tc>[\s\S]*?<\/w:tc>/g, (cell) => {
      k++; const id = `cell${r}_${k}`; if (!(id in ok)) return cell;
      const val = String(txt(ok[id]));
      if (/<w:p\/>/.test(cell)) return cell.replace(/<w:p\/>/, `<w:p>${run(val)}</w:p>`);
      return cell.replace(/<\/w:p>/, run(val) + '</w:p>');
    });
  });
  // "Label:" paragraphs (outside tables)
  let ci = 0;
  xml = xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>/g, (p) => {
    if (p.startsWith('<w:tbl>')) return p;
    if (!/^[A-Za-z][^:]{0,60}:$/.test(textOf(p).trim())) return p;
    const id = 'colon' + ci++; if (!(id in ok)) return p;
    return p.replace(/<\/w:p>$/, run(' ' + String(txt(ok[id]))) + '</w:p>');
  });
  files['word/document.xml'] = strToU8(xml);
  return { bytes: zipSync(files), applied, rejected };
}

/** Which form engine applies, from the file's first bytes. */
export function formKind(bytes: Uint8Array): FormKind | null {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return 'docx';
  return null;
}

/** Parse the AI's mapping: {"values": {boxId: value}, "questions": [{"id","ask"}]}. Unknown ids are dropped. */
export function parseMapping(raw: string, slots: Slot[]): { values: Record<string, unknown>; questions: { id: string; ask: string }[] } {
  const m = /\{[\s\S]*\}/.exec(raw);
  let j: any = {};
  try { j = m ? JSON.parse(m[0]) : {}; } catch { j = {}; }
  const ids = new Set(slots.map((s) => s.id));
  const values: Record<string, unknown> = {};
  if (j.values && typeof j.values === 'object') for (const [k, v] of Object.entries(j.values)) if (ids.has(k) && v !== null && v !== '') values[k] = v;
  const questions = Array.isArray(j.questions) ? j.questions.filter((q: any) => q && ids.has(q.id) && typeof q.ask === 'string').map((q: any) => ({ id: q.id, ask: q.ask.slice(0, 200) })) : [];
  return { values, questions };
}


// ---------- Flat and scanned PDFs: no form fields, so write the answers onto the page where the blanks are ----------
const clampN = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** The AI's list of blanks on a flat form → slots with page spots. Bad entries are dropped. */
export function parseFlatSpots(raw: string, pageCount: number): Slot[] {
  let j: any; try { j = JSON.parse(String(raw).trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return []; }
  const list = Array.isArray(j) ? j : Array.isArray(j?.fields) ? j.fields : [];
  const out: Slot[] = [];
  for (const f of list.slice(0, 120)) {
    const label = String(f?.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const page = Math.round(Number(f?.page));
    const b = Array.isArray(f?.box) ? f.box.map(Number) : [];
    if (!label || !(page >= 1 && page <= pageCount) || b.length !== 4 || b.some((n: number) => !Number.isFinite(n))) continue;
    const [y0, x0, y1, x1] = b.map((n: number) => clampN(n, 0, 1000));
    if (y1 - y0 < 4 || x1 - x0 < 4) continue;
    const kind: SlotKind = f?.kind === 'checkbox' ? 'checkbox' : SIGN_RE.test(label) || f?.kind === 'signature' ? 'signature' : f?.kind === 'date' || (DATE_RE.test(label) && !NAME_RE.test(label)) ? 'date' : 'text';
    out.push({ id: 'spot' + out.length, label, kind, spot: { page, box: [y0, x0, y1, x1] } });
  }
  return out;
}
/** Write values onto the page in Helvetica, sized to each blank; checkboxes get an X. Original pages are untouched otherwise. */
export async function fillFlatPdf(bytes: Uint8Array, slots: Slot[], values: Record<string, unknown>): Promise<FillResult> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const applied: string[] = [], rejected: FillResult['rejected'] = [];
  for (const [id, v] of Object.entries(values)) {
    const slot = slots.find((x) => x.id === id);
    if (!slot?.spot) { rejected.push({ id, reason: 'no such box' }); continue; }
    const c = checkValue(slot, v);
    if (!c.ok) { rejected.push({ id, reason: c.reason }); continue; }
    const page = doc.getPage(slot.spot.page - 1); const { width: W, height: H } = page.getSize();
    const [y0, x0, y1, x1] = slot.spot.box;
    const left = (x0 / 1000) * W, right = (x1 / 1000) * W, top = H - (y0 / 1000) * H, bottom = H - (y1 / 1000) * H;
    const bh = top - bottom, bw = right - left;
    if (slot.kind === 'checkbox') {
      if (c.value === true) { const size = clampN(Math.min(bh, bw) * 0.9, 6, 14); page.drawText('X', { x: left + (bw - font.widthOfTextAtSize('X', size)) / 2, y: bottom + (bh - size * 0.7) / 2, size, font, color: rgb(0, 0, 0) }); }
      applied.push(id); continue;
    }
    let text = String(c.value); let size = clampN(bh * 0.7, 7, 12);
    while (size > 6 && font.widthOfTextAtSize(text, size) > bw - 4) size -= 0.5;
    while (text.length > 1 && font.widthOfTextAtSize(text, size) > bw - 4) text = text.slice(0, -1);
    page.drawText(text, { x: left + 2, y: bottom + Math.max(1.5, (bh - size) / 2 + size * 0.15), size, font, color: rgb(0, 0, 0) });
    applied.push(id);
  }
  return { bytes: await doc.save(), applied, rejected };
}
