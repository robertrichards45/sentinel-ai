const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { searchFilesDetailed, resolveInsideRoots } = require('../src/files');

test('searchFiles finds synthetic Fultz files recursively by name and content (case-insensitive)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-fultz-'));
  try {
    const docs = path.join(tmp, 'Documents');
    const sub = path.join(docs, 'Roster', '2026');
    fs.mkdirSync(sub, { recursive: true });
    const byContent = path.join(sub, 'watch-notes.txt');
    const byName = path.join(docs, 'Fultz_Schedule.md');
    const unrelated = path.join(docs, 'other.txt');
    fs.writeFileSync(byContent, 'Night shift briefing for Officer fultz on post 2.');
    fs.writeFileSync(byName, '# Shift schedule');
    fs.writeFileSync(unrelated, 'Nothing relevant here.');

    const roots = [{ name: 'Documents', path: docs }];
    const res = searchFilesDetailed('Fultz', roots, { includeContents: true });
    assert.equal(res.ok, true);
    assert.equal(res.items.length, 2);
    const names = res.items.map((x) => x.name).sort();
    assert.deepEqual(names, ['Fultz_Schedule.md', 'watch-notes.txt']);
    const contentItem = res.items.find((x) => x.name === 'watch-notes.txt');
    assert.equal(contentItem.matchType, 'content');
    assert.match(contentItem.snippet, /fultz/i);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('searchFiles distinguishes zero matches from permission/root denial', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-empty-'));
  try {
    const docs = path.join(tmp, 'Documents');
    const outside = path.join(tmp, 'Private');
    fs.mkdirSync(docs, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(docs, 'sample.txt'), 'hello world');
    const roots = [{ name: 'Documents', path: docs }];

    const empty = searchFilesDetailed('Fultz', roots);
    assert.equal(empty.ok, true);
    assert.equal(empty.items.length, 0);
    assert.equal(empty.scannedCount, 1);

    assert.throws(() => searchFilesDetailed('Fultz', roots, { path: outside }), /Access denied/);
    assert.throws(() => resolveInsideRoots(outside, roots), /Access denied/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
