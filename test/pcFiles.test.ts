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

import { resolvePcFolder } from '../src/pcFilesCore';
test('pc_send resolves Desktop by default, root names, subfolders and full paths', () => {
  const roots = [{ name: 'Desktop', path: 'C:\\Users\\r\\Desktop' }, { name: 'OneDrive Desktop', path: 'C:\\Users\\r\\OneDrive\\Desktop' }, { name: 'Documents', path: 'C:\\Users\\r\\Documents' }, { name: 'D: drive', path: 'D:\\' }];
  assert.equal(resolvePcFolder(roots), 'C:\\Users\\r\\Desktop');
  assert.equal(resolvePcFolder(roots, 'my documents'), 'C:\\Users\\r\\Documents');
  assert.equal(resolvePcFolder(roots, 'Documents/Range'), 'C:\\Users\\r\\Documents\\Range');
  assert.equal(resolvePcFolder(roots, 'E:\\Backups\\'), 'E:\\Backups');
  assert.equal(resolvePcFolder(roots, 'Nowhere'), null);
});
