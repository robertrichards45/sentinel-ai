#!/usr/bin/env node
// Wiring guard: "done" means the app can actually reach the code.
//
// 1. Every module in src/ (phone app) and server/src/ (server) must be reachable from the app's entry point by
//    following imports (static, dynamic `import()` and `require`). A module that only its own test imports is
//    built but not connected, and fails here.
// 2. Every test/*.test.ts must be run by the CI test job in .github/workflows/ios-build.yml, so a passing build
//    includes the new feature's tests.
//
// Modules that were already unconnected when this guard was added are listed in KNOWN_UNWIRED. Connect one (or
// delete it) and remove it from the list; never add new entries to make a build pass.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative, basename } from 'node:path';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');

export const KNOWN_UNWIRED = new Set([
  // Present on 2026-12-22, from the Master Batch 8-25 work; each needs wiring into a screen/voice tool or removal.
  'src/caldavCore.ts',
  'src/calendarDefaultsCore.ts',
  'src/devCoordCore.ts',
  'src/deviceRouteCore.ts',
  'src/governanceCore.ts',
  'src/proactiveCore.ts',
  'src/projectsCore.ts',
  'src/pronunciationCore.ts',
  'src/rosterIdentityCore.ts',
  'src/workspaceCore.ts',
]);

const SOURCE = /\.(ts|tsx|mjs|js)$/;
const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm;

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (SOURCE.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

function resolveSpec(from, spec) {
  const base = resolve(dirname(from), spec);
  const tries = [base, ...['.ts', '.tsx', '.mjs', '.js'].map((e) => base + e),
    ...['index.ts', 'index.tsx', 'index.mjs', 'index.js'].map((i) => join(base, i))];
  // TypeScript lets './x.js' name './x.ts'.
  if (/\.js$/.test(base)) tries.push(base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'));
  return tries.find((t) => existsSync(t) && statSync(t).isFile());
}

export function reachable(entries) {
  const seen = new Set();
  const stack = entries.map((e) => resolve(ROOT, e)).filter((e) => existsSync(e));
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(SPEC)) {
      const hit = resolveSpec(file, m[1]);
      if (hit && !seen.has(hit)) stack.push(hit);
    }
  }
  return seen;
}

export function unwired() {
  const areas = [
    { dir: 'src', entries: ['index.ts', 'App.tsx'] },
    { dir: 'server/src', entries: ['server/src/main.mjs', 'server/src/index.mjs'] },
  ];
  const missing = [];
  for (const { dir, entries } of areas) {
    const live = reachable(entries);
    for (const f of walk(join(ROOT, dir))) {
      const rel = relative(ROOT, f);
      if (rel.startsWith('server/src/desktop/')) continue; // the desktop web page's files, served by URL, not imported
      if (!live.has(f)) missing.push(rel);
    }
  }
  return missing.sort();
}

export function testsNotInCi() {
  const ci = readFileSync(join(ROOT, '.github/workflows/ios-build.yml'), 'utf8');
  const job = ci.slice(ci.indexOf('\n  test:'), ci.indexOf('\n  live:'));
  const allTests = readdirSync(join(ROOT, 'test')).filter((n) => n.endsWith('.test.ts') || n.endsWith('.test.mjs'));
  // When CI invokes the unified dynamic runner (`npm run ci:verify`), every test/*.test.ts and test/*.test.mjs is covered.
  if (/\bnpm run ci:verify\b|\bnode scripts\/ci-verify\.mjs\b/.test(job) && existsSync(join(ROOT, 'scripts/ci-verify.mjs'))) {
    const runner = readFileSync(join(ROOT, 'scripts/ci-verify.mjs'), 'utf8');
    if (runner.includes(".endsWith('.test.ts')") && runner.includes(".endsWith('.test.mjs')")) return [];
  }
  return allTests.filter((n) => !job.includes(`test/${n}`)).map((n) => `test/${n}`);
}

if (process.argv[1] && basename(process.argv[1]) === 'wiring-guard.mjs') {
  const problems = [];
  const missing = unwired();
  for (const f of missing.filter((f) => !KNOWN_UNWIRED.has(f))) {
    problems.push(`${f} is not used by the app (nothing reachable from the entry point imports it). Connect it to a screen, voice tool or server route, or remove it.`);
  }
  for (const f of [...KNOWN_UNWIRED].filter((f) => !missing.includes(f))) {
    problems.push(`${f} is connected now (or gone): remove it from KNOWN_UNWIRED in scripts/wiring-guard.mjs.`);
  }
  for (const t of testsNotInCi()) problems.push(`${t} is not run by CI: add it to the test job in .github/workflows/ios-build.yml.`);
  if (problems.length) {
    console.error('Wiring guard failed:\n- ' + problems.join('\n- '));
    process.exit(1);
  }
  console.log(`Wiring guard: every app/server module is reachable (${KNOWN_UNWIRED.size} known exceptions) and every test file runs in CI.`);
}
