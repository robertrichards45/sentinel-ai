const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveInsideRoots, listDirectory, safeWriteTransfer, fileHashSha256 } = require('../src/files');

test('files module enforces root boundaries, conflict policies, backups, and SHA-256 integrity', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-files-'));
  const docs = path.join(tmp, 'Documents');
  const outside = path.join(tmp, 'SecretOutside');
  fs.mkdirSync(docs, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(docs, 'report.docx'), Buffer.from('v1'));
  fs.writeFileSync(path.join(outside, 'secret.txt'), Buffer.from('nope'));

  const roots = [{ name: 'Documents', path: docs }];
  assert.throws(() => resolveInsideRoots(path.join(outside, 'secret.txt'), roots));

  const listing = listDirectory(docs, roots);
  assert.equal(listing.items.length, 1);
  assert.equal(listing.items[0].name, 'report.docx');

  // Default policy refuses silent overwrite
  const dest = path.join(docs, 'report.docx');
  const c1 = safeWriteTransfer(dest, Buffer.from('v2'), roots, 'ask');
  assert.equal(c1.ok, false);
  assert.equal(c1.conflict, true);

  // keep_both creates report (1).docx
  const c2 = safeWriteTransfer(dest, Buffer.from('v2'), roots, 'keep_both');
  assert.equal(c2.ok, true);
  assert.ok(c2.path.endsWith('report (1).docx'));
  assert.equal(fileHashSha256(c2.path, roots), c2.sha256);

  // replace creates backup first
  const c3 = safeWriteTransfer(dest, Buffer.from('v3'), roots, 'replace');
  assert.equal(c3.ok, true);
  assert.ok(c3.backupPath && fs.existsSync(c3.backupPath));
  assert.equal(fs.readFileSync(dest, 'utf8'), 'v3');

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('searchFiles finds a file by words in its name anywhere under the roots, newest first', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { searchFiles } = require('../src/files');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-search-'));
  fs.mkdirSync(path.join(dir, 'a', 'b', 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'a', 'b', 'Rifle Range Roster.xlsx'), 'x');
  fs.writeFileSync(path.join(dir, 'a', 'b', 'node_modules', 'rifle range.js'), 'x');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  const r = searchFiles('rifle range', [{ name: 'T', path: dir }]);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].name, 'Rifle Range Roster.xlsx');
  assert.throws(() => searchFiles('', [{ name: 'T', path: dir }]));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('search by description: filler dropped, plurals folded, synonyms count, partial names match', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { searchSmart, keywords } = require('../src/files');
  assert.deepEqual(keywords('that book report I wrote on turtles').words, ['book', 'report', 'turtle']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-smart-'));
  fs.mkdirSync(path.join(dir, 'school'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'school', 'Turtle book paper final.docx'), 'x');
  fs.writeFileSync(path.join(dir, 'school', 'turtles.jpg'), 'x');
  fs.writeFileSync(path.join(dir, 'grocery list.txt'), 'x');
  const r = await searchSmart('that book report I wrote on turtles', [{ name: 'T', path: dir }]);
  assert.equal(r.items[0].name, 'Turtle book paper final.docx', 'paper counts as report; turtles = turtle');
  assert.ok(!r.items.some((i) => i.name === 'grocery list.txt'));
  await assert.rejects(searchSmart('the one I made', [{ name: 'T', path: dir }]));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('overwrite keeps one file updated in place and creates the folder', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { safeWriteTransfer } = require('../src/files');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-ow-')), roots = [{ name: 'T', path: dir }];
  const dest = path.join(dir, 'Alice Backups', 'Alice backup.json');
  safeWriteTransfer(dest, Buffer.from('one'), roots, 'overwrite');
  safeWriteTransfer(dest, Buffer.from('two'), roots, 'overwrite');
  assert.equal(fs.readFileSync(dest, 'utf8'), 'two');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'Alice Backups')), ['Alice backup.json']);
  fs.rmSync(dir, { recursive: true, force: true });
});
