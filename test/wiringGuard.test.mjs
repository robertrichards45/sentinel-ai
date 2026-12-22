import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { reachable, unwired, testsNotInCi, KNOWN_UNWIRED } from '../scripts/wiring-guard.mjs';

test('follows static, dynamic and require imports, and ignores modules only a test uses', () => {
  const d = mkdtempSync(join(tmpdir(), 'wiring-'));
  mkdirSync(join(d, 'test'));
  writeFileSync(join(d, 'entry.ts'), "import { a } from './a';\nconst b = () => import('./b');\n");
  writeFileSync(join(d, 'a.ts'), "const c = require('./c.js');\nexport const a = 1;\n");
  writeFileSync(join(d, 'b.tsx'), 'export default 1;\n');
  writeFileSync(join(d, 'c.ts'), 'export const c = 1;\n');
  writeFileSync(join(d, 'orphan.ts'), 'export const o = 1;\n');
  writeFileSync(join(d, 'test', 'orphan.test.ts'), "import { o } from '../orphan';\n");
  const live = [...reachable([join(d, 'entry.ts')])].map((f) => f.slice(d.length + 1)).sort();
  assert.deepEqual(live, ['a.ts', 'b.tsx', 'c.ts', 'entry.ts']);
});

test('the repository passes: only the known exceptions are unconnected, and every test file runs in CI', () => {
  assert.deepEqual(unwired().filter((f) => !KNOWN_UNWIRED.has(f)), []);
  assert.deepEqual([...KNOWN_UNWIRED].filter((f) => !unwired().includes(f)), []);
  assert.deepEqual(testsNotInCi(), []);
});
