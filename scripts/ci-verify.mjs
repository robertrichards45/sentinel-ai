#!/usr/bin/env node
// Unified CI verification runner — single source of truth for local, PR, main, and self-repair verification.
// Discovers every test/*.test.ts and test/*.test.mjs dynamically so no test file can ever be silently dropped.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');

function run(label, cmd, args, extraEnv = {}) {
  console.log(`\n=== ${label} ===`);
  execFileSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// Standalone script-style TS tests (use process.exit / custom harness rather than node:test runner)
const STANDALONE_TS = new Set([
  'protocol.test.ts',
  'wiring.test.ts',
  'wakeWordCore.test.ts',
  'stress.test.ts',
  'core.test.ts',
]);

const allTs = readdirSync(resolve(ROOT, 'test')).filter((f) => f.endsWith('.test.ts')).sort();
const nodeTestTs = allTs.filter((f) => !STANDALONE_TS.has(f)).map((f) => `test/${f}`);
const allMjs = readdirSync(resolve(ROOT, 'test')).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `test/${f}`);

run('TypeScript check', NPX, ['tsc', '--noEmit']);
run('Secret scan', process.execPath, ['scripts/secret-scan.mjs']);
run('Wiring guard', process.execPath, ['scripts/wiring-guard.mjs']);
run('OTA native guard', process.execPath, ['scripts/ota-native-guard.mjs']);
run('Manual TestFlight policy self-test', 'python3', ['scripts/manual-testflight.py', '--self-test']);
run('Android build retry script test', 'bash', ['test/android-build-retry.sh']);
run('Native release publish script test', 'bash', ['test/native-release-publish.sh']);
run('Protocol decoder test', NPX, ['tsx', 'test/protocol.test.ts'], { G2_FIXTURES: 'test/fixtures' });
run('Wiring integrity test', NPX, ['tsx', 'test/wiring.test.ts']);
run('Wake-word core test', NPX, ['tsx', 'test/wakeWordCore.test.ts']);
run(`Mobile unit tests (${nodeTestTs.length} files)`, NPX, ['tsx', '--test', ...nodeTestTs]);
run(`Root MJS tests (${allMjs.length} files)`, process.execPath, ['--test', ...allMjs]);
run('Stress test', NPX, ['tsx', 'test/stress.test.ts']);
run('Core suite (America/New_York)', NPX, ['tsx', 'test/core.test.ts'], { G2_FIXTURES: 'test/fixtures', TZ: 'America/New_York' });
run('Core suite (UTC)', NPX, ['tsx', 'test/core.test.ts'], { G2_FIXTURES: 'test/fixtures', TZ: 'UTC' });
run('Server test suite', NPM, ['test', '--prefix', 'server']);
run('Desktop companion test suite', NPM, ['test', '--prefix', 'desktop-app']);

console.log('\nALL CI VERIFICATION GATES PASSED.');
