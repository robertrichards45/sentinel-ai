import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'scan-'));
const scan = file => spawnSync(process.execPath, ['scripts/secret-scan.mjs', file], { encoding: 'utf8' });
const fake = (name, body) => { const f = join(dir, name); writeFileSync(f, body); return f; };

test('flags private keys and live API keys', () => {
  const pem = '-----BEGIN ' + 'PRIVATE KEY-----\nabc\n';
  assert.equal(scan(fake('a.pem', pem)).status, 1);
  assert.equal(scan(fake('b.ts', 'const k = "' + 'sk-' + 'a'.repeat(40) + '";')).status, 1);
  assert.equal(scan(fake('g.ts', 'key = "AIza' + 'A'.repeat(34) + '-"')).status, 1);
  assert.equal(scan(fake('c.ts', 'token: "ghp_' + 'B'.repeat(36) + '"')).status, 1);
});

test('passes ordinary code and allowed fixtures', () => {
  assert.equal(scan(fake('d.ts', 'const skip = "sk-short"; // not a key')).status, 0);
  assert.equal(scan(fake('e.ts', 'const k = "' + 'sk-' + 'a'.repeat(40) + '"; // secret-scan: allow')).status, 0);
});
