import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { pdfSlots, fillPdf, docxSlots, fillDocx, checkValue, formKind, parseMapping } from '../src/formFillCore';

async function samplePdf() {
  const doc = await PDFDocument.create(); const page = doc.addPage([600, 400]); const form = doc.getForm();
  form.createTextField('applicant.fullName').addToPage(page, { x: 50, y: 300, width: 200, height: 20 });
  form.createTextField('DateOfBirth').addToPage(page, { x: 50, y: 260, width: 120, height: 20 });
  const cb = form.createCheckBox('US_Citizen'); cb.addToPage(page, { x: 50, y: 220, width: 15, height: 15 });
  const dd = form.createDropdown('State'); dd.addOptions(['FL', 'GA', 'NC']); dd.addToPage(page, { x: 50, y: 180, width: 80, height: 20 });
  form.createTextField('Signature').addToPage(page, { x: 50, y: 140, width: 200, height: 20 });
  return doc.save();
}
function sampleDocx() {
  const body = `<w:document xmlns:w="x"><w:body>
<w:p><w:r><w:t>Name: ________   Date of Birth: ________</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Unit</w:t></w:r></w:p></w:tc><w:tc><w:p/></w:tc></w:tr></w:tbl>
<w:p><w:r><w:t>Phone:</w:t></w:r></w:p>
<w:sdt><w:sdtPr><w:alias w:val="Supervisor"/><w:showingPlcHdr/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>Click here</w:t></w:r></w:p></w:sdtContent></w:sdt>
</w:body></w:document>`;
  return zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'word/document.xml': strToU8(body) });
}

test('PDF: boxes are read with sensible kinds and filled only with values that fit', async () => {
  const bytes = await samplePdf();
  assert.equal(formKind(bytes), 'pdf');
  const slots = await pdfSlots(bytes);
  const kinds = Object.fromEntries(slots.map((s) => [s.id, s.kind]));
  assert.deepEqual(kinds, { 'applicant.fullName': 'text', DateOfBirth: 'date', US_Citizen: 'checkbox', State: 'choice', Signature: 'signature' });
  const r = await fillPdf(bytes, slots, { 'applicant.fullName': 'Robert Richards', DateOfBirth: 'Robert', US_Citizen: 'yes', State: 'fl', Signature: 'Robert', Nope: 'x' });
  assert.deepEqual(r.applied.sort(), ['State', 'US_Citizen', 'applicant.fullName']);
  assert.deepEqual(r.rejected.map((x) => x.id).sort(), ['DateOfBirth', 'Nope', 'Signature']);
  const back = await pdfSlots(r.bytes);
  assert.equal(back.find((s) => s.id === 'applicant.fullName')!.current, 'Robert Richards');
  assert.equal(back.find((s) => s.id === 'State')!.current, 'FL');
  assert.equal(back.find((s) => s.id === 'US_Citizen')!.current, true);
});

test('Word: blanks, table cells, "Label:" lines and content controls are found and filled in place', () => {
  const bytes = sampleDocx();
  assert.equal(formKind(bytes), 'docx');
  const slots = docxSlots(bytes);
  assert.deepEqual(slots.map((s) => [s.id, s.label, s.kind]), [['sdt0', 'Supervisor', 'text'], ['blank0', 'Name', 'text'], ['blank1', 'Date of Birth', 'date'], ['cell0_1', 'Unit', 'text'], ['colon0', 'Phone', 'text']]);
  const r = fillDocx(bytes, { blank0: 'Robert Richards', blank1: '03/14/1985', cell0_1: 'B Watch', colon0: '555-0100', sdt0: 'Lt. Gomez' });
  assert.equal(r.rejected.length, 0);
  const xml = strFromU8(unzipSync(r.bytes)['word/document.xml']);
  assert.match(xml, /Name: Robert Richards   Date of Birth: 03\/14\/1985/);
  assert.match(xml, /<w:p><w:r><w:t xml:space="preserve">B Watch<\/w:t><\/w:r><\/w:p>/);
  assert.match(xml, /Phone:<\/w:t><\/w:r><w:r><w:t xml:space="preserve"> 555-0100/);
  assert.match(xml, /Lt\. Gomez/); assert.doesNotMatch(xml, /Click here|showingPlcHdr/);
});

test('values are checked against their box; AI mapping drops unknown boxes', () => {
  assert.equal(checkValue({ id: 'n', label: 'Full Name', kind: 'text' }, '01/02/1990').ok, false);
  assert.equal(checkValue({ id: 'd', label: 'Date', kind: 'date' }, 'January 2, 1990').ok, true);
  assert.equal(checkValue({ id: 'd', label: 'Date', kind: 'date' }, 'tomorrow').ok, false);
  assert.equal(checkValue({ id: 'z', label: 'Zip', kind: 'text', maxLength: 5 }, '123456').ok, false);
  const m = parseMapping('ok {"values":{"a":"x","ghost":"y","b":""},"questions":[{"id":"b","ask":"What is your unit?"},{"id":"ghost","ask":"?"}]}', [{ id: 'a', label: 'A', kind: 'text' }, { id: 'b', label: 'B', kind: 'text' }]);
  assert.deepEqual(m, { values: { a: 'x' }, questions: [{ id: 'b', ask: 'What is your unit?' }] });
});

import { wordsForPages } from '../src/makeFileCore';
test('page targets: school papers are double-spaced, other documents single-spaced', () => {
  assert.equal(wordsForPages(3, 'write me a three-page paper on peacocks'), 825);
  assert.equal(wordsForPages(2, 'a two page memo about overtime'), 1000);
});

test('flat or scanned PDFs: blanks found by the AI are filled by writing on the page', async () => {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const { parseFlatSpots, fillPdf } = await import('../src/formFillCore');
  const { pdfText } = await import('../src/libraryCore');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText('Name: ____________   Date: ________   Signature: ________', { x: 40, y: 700, size: 11, font });
  const flat = await doc.save();
  const raw = JSON.stringify({ fields: [
    { label: 'Name', page: 1, box: [100, 130, 125, 330], kind: 'text' },
    { label: 'Date', page: 1, box: [100, 400, 125, 520], kind: 'date' },
    { label: 'Signature', page: 1, box: [100, 600, 125, 760] },
    { label: 'US citizen', page: 1, box: [150, 60, 165, 80], kind: 'checkbox' },
    { label: 'Bad page', page: 3, box: [1, 1, 50, 50] },
    { label: '', page: 1, box: [1, 1, 50, 50] },
  ] });
  const slots = parseFlatSpots(raw, 1);
  assert.deepEqual(slots.map((x) => [x.label, x.kind]), [['Name', 'text'], ['Date', 'date'], ['Signature', 'signature'], ['US citizen', 'checkbox']]);
  const res = await fillPdf(flat, slots, { spot0: 'Robert Richards', spot1: '2026-12-21', spot2: 'R. Richards', spot3: true });
  assert.deepEqual(res.applied.sort(), ['spot0', 'spot1', 'spot3']);
  assert.equal(res.rejected[0].id, 'spot2'); // signatures stay for Robert
  const text = pdfText(res.bytes);
  assert.match(text, /Robert Richards/);
  assert.match(text, /X/);
  assert.deepEqual(parseFlatSpots('not json', 1), []);
});
