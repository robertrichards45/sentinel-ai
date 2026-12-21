import test from 'node:test';
import assert from 'node:assert/strict';
import { pickFile } from '../src/pcFilesCore';

test('pc_file sends a single or exact match and asks when several match', () => {
  const a = { name: 'Rifle Range Roster.xlsx', path: 'C:/a' }, b = { name: 'Rifle Range Roster old.xlsx', path: 'C:/b' };
  assert.equal(pickFile([a], 'rifle'), a);
  assert.equal(pickFile([a, b], 'rifle range roster'), a);
  assert.equal(pickFile([a, b], 'rifle'), null);
  assert.equal(pickFile([{ name: 'Folder', path: 'C:/f', isDir: true }, a], 'x'), a);
});
