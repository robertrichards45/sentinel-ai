/** "Fill this form out for me": Alice fills every box she can from what she knows, asks for the rest one or a few
 *  at a time, then shows the finished form in full so Robert can print it, send it or save it (phone or PC).
 *  Works on fillable PDFs and Word documents (formFillCore.ts). The form can be the file just given to Alice,
 *  one picked from Files, or one found on the PC by description. */
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import { respond } from './ai';
import { memory } from './memory';
import { lastAttachment } from './attachments';
import { pcAsk } from './pcFiles';
import { resolvePcFolder } from './pcFilesCore';
import { pdfSlots, fillPdf, docxSlots, fillDocx, formKind, parseMapping, parseFlatSpots, type Slot, type FormKind } from './formFillCore';

type Session = { name: string; kind: FormKind; original: Uint8Array; slots: Slot[]; values: Record<string, unknown>; questions: { id: string; ask: string }[]; skipped: Set<string>; fromPcPath?: string };
let session: Session | null = null;

const b64ToBytes = (b64: string) => { const bin = globalThis.atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const bytesToB64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return globalThis.btoa(s); };

const MAP = `You fill in a form for Robert. You get the form's boxes (id, label, kind, options) and what is known about him.
Reply with JSON only: {"values":{"<box id>":"<value>"},"questions":[{"id":"<box id>","ask":"<short question>"}]}
Rules: put a value in a box ONLY when its label clearly asks for exactly that information. Never put a name in a date
box, a date in a name box, or one person's details in another person's box. Dates in the style the label implies
(default MM/DD/YYYY). Checkboxes: true or false. Choice boxes: exactly one of the given options. Leave signature boxes
empty. If you are not sure, leave the box out of "values" and add a question. Ask only about boxes that matter (skip
office-use-only, "for official use", and boxes for other people unless the form is clearly about them). Never invent
facts.`;

const FLAT = `You read a printed, flat or scanned form (no fillable fields). List every blank a person writes in: lines, boxes, cells and checkboxes.
Reply with JSON only: {"fields":[{"label":"the printed label for that blank, e.g. Last name","page":1,"box":[ymin,xmin,ymax,xmax],"kind":"text|date|checkbox|signature"}]}
box is where the answer is WRITTEN (the blank line or box itself, not the label), on a 0-1000 grid of that page with the top-left corner at 0,0. Pages count from 1. Up to 120 fields, in reading order. No other text.`;
/** A form with no fillable fields: the AI reads the page and finds where each answer goes. */
async function flatSlots(name: string, bytes: Uint8Array): Promise<Slot[]> {
  if (bytes.length > 12 * 1024 * 1024) return [];
  const { PDFDocument } = await import('pdf-lib');
  const pages = (await PDFDocument.load(bytes, { ignoreEncryption: true })).getPageCount();
  if (pages > 10) return [];
  const r = await respond('general', FLAT, [], `Form: ${name} (${pages} page${pages > 1 ? 's' : ''}). List its blanks.`, undefined, { mime: 'application/pdf', base64: bytesToB64(bytes), name });
  return parseFlatSpots(r.text, pages);
}

async function loadSource(source: string, query?: string): Promise<{ name: string; bytes: Uint8Array; pcPath?: string } | string> {
  if (source === 'library') {
    const { libraryItems } = await import('./library'); const { search } = await import('./libraryCore');
    const all = (await libraryItems()).filter((i) => /\.(pdf|docx)$/i.test(i.name));
    const hit = search(all, query ?? '', 'Forms')[0] ?? search(all, query ?? '')[0];
    if (!hit) return `I couldn't find a form like "${query}" in your Library. Save it there once and I'll find it next time.`;
    return { name: hit.name, bytes: await new File(hit.path).bytes() };
  }
  if (source === 'pc') {
    if (!query?.trim()) return 'Which form on your PC? Describe it.';
    const found = await pcAsk('search', { query }, 20000);
    const files = (found.items || []).filter((i: any) => !i.isDir && /\.(pdf|docx)$/i.test(i.name));
    if (!files.length) return `I couldn't find a PDF or Word form on your PC matching "${query}".`;
    const got = await pcAsk('download', { path: files[0].path }, 90000);
    return { name: got.name || files[0].name, bytes: b64ToBytes(got.base64), pcPath: files[0].path };
  }
  if (source === 'pick') {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.[0]) return 'Nothing picked.';
    return { name: r.assets[0].name, bytes: await new File(r.assets[0].uri).bytes() };
  }
  const a = lastAttachment();
  if (!a) return 'Give me the form first: tap Read a file on the Talk screen, or say "fill out the form on my PC called …".';
  return { name: a.name, bytes: b64ToBytes(a.base64) };
}

const pending = (s: Session) => s.questions.filter((q) => !(q.id in s.values) && !s.skipped.has(q.id));
function askNext(s: Session, lead: string) {
  const qs = pending(s).slice(0, 3);
  if (!qs.length) return `${lead} Every box I can fill is done. Say "show me the form" to see it, or tell me anything to change.`;
  return `${lead} I still need: ${qs.map((q, i) => `${i + 1}) ${q.ask}`).join(' ')}${pending(s).length > 3 ? ` (and ${pending(s).length - 3} more after that)` : ''}`;
}

async function mapValues(s: Session, known: string, onlyIds?: string[]) {
  const slots = (onlyIds ? s.slots.filter((x) => onlyIds.includes(x.id)) : s.slots).map(({ id, label, kind, options }) => ({ id, label, kind, ...(options ? { options } : {}) }));
  const r = await respond('general', MAP, [], `Form: ${s.name}\nBoxes: ${JSON.stringify(slots)}\nKnown about Robert and this request:\n${known}`);
  return parseMapping(r.text, s.slots);
}

/** Apply values with the same checks the final file uses; refused ones become questions. */
async function apply(s: Session, values: Record<string, unknown>) {
  const res = s.kind === 'pdf' ? await fillPdf(s.original, s.slots, values) : fillDocx(s.original, values);
  for (const id of res.applied) s.values[id] = values[id];
  for (const r of res.rejected) { const slot = s.slots.find((x) => x.id === r.id); if (slot && slot.kind !== 'signature' && !s.questions.some((q) => q.id === r.id)) s.questions.push({ id: r.id, ask: `${slot.label}? (${r.reason})` }); }
  return res;
}

export async function fillForm(a: { action: 'start' | 'answer' | 'skip' | 'review' | 'finish'; source?: 'attachment' | 'pick' | 'pc' | 'library'; query?: string; text?: string; saveTo?: 'phone' | 'pc'; folder?: string }): Promise<string> {
  try {
    if (a.action === 'start') {
      const src = await loadSource(a.source ?? 'attachment', a.query);
      if (typeof src === 'string') return src;
      const kind = formKind(src.bytes);
      if (!kind) return `${src.name} isn't a PDF or Word file, so I can't fill it in place.`;
      let slots = kind === 'pdf' ? await pdfSlots(src.bytes) : docxSlots(src.bytes);
      let flat = false;
      if (!slots.length && kind === 'pdf') { slots = await flatSlots(src.name, src.bytes).catch(() => []); flat = slots.length > 0; }
      if (!slots.length) return kind === 'pdf' ? `${src.name} has no fillable boxes and I couldn't find its blanks (it may be a photo that's too blurry, or longer than 10 pages). I can make a fillable Word copy of it with make_file, then fill that.` : `I couldn't find any blanks to fill in ${src.name}.`;
      session = { name: src.name, kind, original: src.bytes, slots, values: {}, questions: [], skipped: new Set(), fromPcPath: src.pcPath };
      const m = await mapValues(session, memory.prompt(session.name) + (a.text ? '\nRobert said: ' + a.text : ''));
      session.questions = m.questions;
      const res = await apply(session, m.values);
      for (const sl of slots) if (sl.kind !== 'signature' && !(sl.id in session.values) && !session.questions.some((q) => q.id === sl.id)) session.questions.push({ id: sl.id, ask: `${sl.label}?` });
      return askNext(session, `${session.name}: ${slots.length} boxes${flat ? ' (a flat form: I found the blanks myself and will write on the page, so check the preview lines up)' : ''}. I filled ${res.applied.length} from what I know.`);
    }
    const s = session;
    if (!s) return 'There is no form in progress. Say "fill out this form" with the form attached, or name one on your PC.';
    if (a.action === 'answer') {
      if (!a.text?.trim()) return askNext(s, 'Go ahead.');
      const ids = pending(s).map((q) => q.id);
      const m = await mapValues(s, `Robert's answer to the open questions (${pending(s).map((q) => q.ask).join(' | ')}): ${a.text}`, ids.length ? ids : undefined);
      const res = await apply(s, m.values);
      return askNext(s, res.applied.length ? `Got it, filled ${res.applied.length}.` : "I couldn't match that to a box.");
    }
    if (a.action === 'skip') { const q = pending(s)[0]; if (q) s.skipped.add(q.id); return askNext(s, 'Skipped.'); }
    if (a.action === 'review') {
      const lines = s.slots.filter((x) => x.id in s.values).map((x) => `${x.label}: ${s.values[x.id] === true ? 'checked' : s.values[x.id] === false ? 'unchecked' : s.values[x.id]}`);
      return `${s.name} so far:\n${lines.join('\n') || '(nothing yet)'}${pending(s).length ? `\nStill open: ${pending(s).map((q) => q.ask).join('; ')}` : ''}`;
    }
    // finish: build the file, save it, show it in full (print / send / save from the share sheet)
    const res = s.kind === 'pdf' ? await fillPdf(s.original, s.slots, s.values) : fillDocx(s.original, s.values);
    const outName = s.name.replace(/(\.[a-z]+)$/i, ' (filled)$1');
    const { storeInLibrary } = await import('./library');
    const f = (await storeInLibrary(outName, res.bytes, 'Forms/Completed')).file;
    let pcNote = '';
    if (a.saveTo === 'pc' || (s.fromPcPath && a.saveTo !== 'phone')) {
      const roots = (await pcAsk('roots', {}, 15000)).roots || [];
      const folder = a.folder ? resolvePcFolder(roots, a.folder) : s.fromPcPath ? s.fromPcPath.replace(/[\\/][^\\/]+$/, '') : resolvePcFolder(roots, 'Desktop');
      if (folder) { const up = await pcAsk('upload', { path: folder + '\\' + outName, base64: bytesToB64(res.bytes), conflictPolicy: 'keep_both' }, 90000); pcNote = ` Also saved on your PC: ${up.path || folder}.`; }
    }
    Sharing.shareAsync(f.uri, { dialogTitle: outName }).catch(() => {});
    const open = pending(s).length, signs = s.slots.filter((x) => x.kind === 'signature').length;
    session = null;
    return `Done: ${outName}. It's open in full so you can check it, print it or send it, and saved in your Library under Forms, Completed.${pcNote}${open ? ` ${open} box${open > 1 ? 'es are' : ' is'} still blank.` : ''}${signs ? ' Signature boxes are left for you to sign.' : ''}`;
  } catch (e: any) { return String(e?.message || e).slice(0, 300); }
}
