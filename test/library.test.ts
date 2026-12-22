import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { search, classify, docxText, cleanFolder, type LibItem } from '../src/libraryCore';

const it = (name: string, folder: string, text = '', modified = 1): LibItem => ({ path: folder + '/' + name, name, folder, modified, size: 1, text });
test('library search finds files by loose description, names first, then folder, then contents', () => {
  const items = [it('LR-2027.pdf', 'Forms', '', 2), it('essay3.docx', 'Personal', 'Turtles are reptiles... my book report', 3), it('grocery.txt', 'Home'), it('Leave Request.pdf', 'Forms', '', 1)];
  assert.equal(search(items, 'the leave request form')[0].name, 'Leave Request.pdf');
  assert.equal(search(items, 'that book report I wrote on turtles')[0].name, 'essay3.docx');
  assert.deepEqual(search(items, '', 'forms').map((x) => x.name), ['LR-2027.pdf', 'Leave Request.pdf']);
});
test('new files are filed automatically; custom folders win when named', () => {
  assert.equal(classify('Leave_Request_Form.pdf'), 'Forms');
  assert.equal(classify('B Watch roster Jan.xlsx'), 'Work');
  assert.equal(classify('State Farm insurance card.pdf'), 'Home');
  assert.equal(classify('random.jpg'), 'Inbox');
  assert.equal(classify('Range qualification scores.xlsx', '', ['Forms', 'Work', 'Home', 'Personal', 'Inbox', 'Range']), 'Range');
  assert.equal(classify('scan.pdf', '', undefined, true), 'Forms');
});
test('Word text is extracted for search; folder names are sanitized', () => {
  const bytes = zipSync({ 'word/document.xml': strToU8('<w:document><w:p><w:r><w:t>Hello &amp; turtles</w:t></w:r></w:p></w:document>') });
  assert.match(docxText(bytes), /Hello & turtles/);
  assert.equal(cleanFolder('../Work/<Range>/ '), 'Work/Range');
});

test('library reads the text inside PDFs so they can be found by what they say', async () => {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const { pdfText } = await import('../src/libraryCore');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage();
  page.drawText('Leave Request Form', { x: 50, y: 700, size: 18, font });
  page.drawText('Sea turtles migrate thousands of miles.', { x: 50, y: 660, size: 12, font });
  const bytes = await doc.save(); // compressed content streams, like most real PDFs
  const text = pdfText(bytes);
  assert.match(text, /Leave Request Form/);
  assert.match(text, /Sea turtles migrate thousands of miles\./);
  assert.equal(pdfText(new Uint8Array([1, 2, 3])), '');
});
