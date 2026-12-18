import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildArchive, parseArchive, rewriteDocumentUris, safeRelativePath, shouldExport, b64Bytes, PRE_TRANSFER_PREFIX } from '../src/transferCore';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const meta = { createdAt: new Date('2026-12-18T12:00:00Z'), version: '0.25.7', build: '56', documentUri: 'file:///var/mobile/Containers/Data/Application/OLD-UUID/Documents/' };

test('round trip keeps every file byte for byte, including binary and nested paths', () => {
  const bin = Buffer.from([0, 255, 1, 254, 10, 13]).toString('base64');
  const files = [{ path: 'settings.json', b64: b64('{"a":1}') }, { path: 'SQLite/alice-roster.db', b64: bin }, { path: 'Alice Photos/1.jpg', b64: bin }];
  const back = parseArchive(buildArchive(files, meta));
  assert.deepEqual(back.files, files);
  assert.equal(back.app.version, '0.25.7');
  assert.equal(back.documentUri, meta.documentUri);
});

test('earlier pre-transfer backups, transfer files and SQLite shared memory are left out', () => {
  assert.equal(shouldExport(`${PRE_TRANSFER_PREFIX} 2026-12-18/settings.json`), false);
  assert.equal(shouldExport('Alice data 2026-12-18.alicedata'), false);
  assert.equal(shouldExport('SQLite/alice-roster.db-shm'), false);
  assert.equal(shouldExport('SQLite/alice-roster.db-wal'), true);
  assert.equal(shouldExport('memory.json'), true);
  const back = parseArchive(buildArchive([{ path: 'SQLite/x.db-shm', b64: '' }, { path: 'a.json', b64: b64('{}') }], meta));
  assert.deepEqual(back.files.map(f => f.path), ['a.json']);
});

test('paths that could escape the Documents folder are refused', () => {
  for (const bad of ['../x', '/etc/passwd', 'a/../../b', 'a//b', '.', 'a\\b', '', 'a/./b']) assert.equal(safeRelativePath(bad), false, bad);
  assert.equal(safeRelativePath('Alice Documents/Scan 1.pdf'), true);
  const evil = JSON.stringify({ format: 'alice-transfer', version: 1, files: [{ path: '../evil', b64: '' }] });
  assert.throws(() => parseArchive(evil), /damaged/);
});

test('wrong, newer or damaged files get a plain-English error', () => {
  assert.throws(() => parseArchive('not json'), /isn’t an Alice data file/);
  assert.throws(() => parseArchive('{"format":"other"}'), /isn’t an Alice data file/);
  assert.throws(() => parseArchive('{"format":"alice-transfer","version":99,"files":[]}'), /newer Alice/);
  assert.throws(() => parseArchive('{"format":"alice-transfer","version":1,"files":[{"path":"a","b64":"@@@@"}]}'), /damaged/);
  assert.throws(() => parseArchive('{"format":"alice-transfer","version":1,"files":[{"path":"a","b64":""},{"path":"a","b64":""}]}'), /appears twice/);
});

test('saved photo links move to the new copy of Alice', () => {
  const to = 'file:///var/mobile/Containers/Data/Application/NEW-UUID/Documents/';
  const text = JSON.stringify({ thumb: meta.documentUri + 'Alice%20Photos/1.jpg', raw: '/var/mobile/Containers/Data/Application/OLD-UUID/Documents/Alice Documents/a.pdf', other: 'file:///elsewhere/x' });
  const out = JSON.parse(rewriteDocumentUris(text, meta.documentUri, to));
  assert.equal(out.thumb, to + 'Alice%20Photos/1.jpg');
  assert.equal(out.raw, '/var/mobile/Containers/Data/Application/NEW-UUID/Documents/Alice Documents/a.pdf');
  assert.equal(out.other, 'file:///elsewhere/x');
  assert.equal(rewriteDocumentUris(text, '', to), text);
});

test('decoded size of base64', () => {
  assert.equal(b64Bytes(b64('abc')), 3);
  assert.equal(b64Bytes(b64('ab')), 2);
  assert.equal(b64Bytes(b64('a')), 1);
});
