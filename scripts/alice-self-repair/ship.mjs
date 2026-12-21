// After the agent's change passed verification: record it in the ledger, push to main, mark reports, start builds.
// On failure (VERIFIED=false): push a branch, open a pull request and mark the reports as needing Robert.
import { readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { server } from './oidc.mjs';

const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const items = JSON.parse(readFileSync('.alice/work.json', 'utf8'));
const summary = (() => { try { return readFileSync('.alice/summary.md', 'utf8').trim().slice(0, 1500); } catch { return ''; } })();
const verified = process.env.VERIFIED === 'true';
const run = process.env.GITHUB_RUN_ID || 'local';
sh('git', ['config', 'user.name', 'Alice self-repair']);
sh('git', ['config', 'user.email', 'alice-self-repair@users.noreply.github.com']);
const changed = sh('git', ['status', '--porcelain']).length > 0;
if (!changed) {
  for (const r of items) if (!r.id.startsWith('MANUAL')) await server('/v1/owner/reports/mark', { method: 'POST', body: JSON.stringify({ id: r.id, status: 'needs_robert', by: 'alice-self-repair', note: 'The repair agent made no change; it may need more detail or a device test.' }) }).catch(() => {});
  console.log('No change produced.'); process.exit(0);
}
const today = new Date().toISOString().slice(0, 10);
const rows = items.map((r) => `| ${r.id} | ${today} | ${r.text.replace(/\|/g, '/').slice(0, 80)} | ${verified ? 'Fixed by Alice self-repair' : 'Needs Robert (checks failed)'} | run ${run} |`).join('\n');
const ledger = readFileSync('docs/ALICE_REPORTS.md', 'utf8').replace(/(\| --- \| --- \| --- \| --- \| --- \|\n)/, `$1${rows}\n`);
writeFileSync('docs/ALICE_REPORTS.md', ledger);
const msg = `Alice self-repair: ${items.map((r) => r.id).join(', ')}\n\n${summary || items.map((r) => '- ' + r.text.slice(0, 200)).join('\n')}\n\nMade by Alice's repair workflow (run ${run}); Claude is the default fixer.`;
sh('git', ['add', '-A']);
sh('git', ['commit', '-q', '-m', msg]);
if (verified) {
  sh('git', ['push', 'origin', 'HEAD:main']);
  const files = sh('git', ['show', '--name-only', '--pretty=format:', 'HEAD']);
  sh('gh', ['workflow', 'run', 'ios-build.yml', '--ref', 'main']); // pushes made with the workflow token don't start other workflows
  if (/^desktop-app\//m.test(files)) sh('gh', ['workflow', 'run', 'desktop-build.yml', '--ref', 'main']);
  for (const r of items) if (!r.id.startsWith('MANUAL')) await server('/v1/owner/reports/mark', { method: 'POST', body: JSON.stringify({ id: r.id, status: 'fixed', by: 'Alice self-repair', note: summary.slice(0, 400) }) }).catch(() => {});
  appendFileSync(process.env.GITHUB_STEP_SUMMARY || '/dev/null', `Shipped to main.\n\n${summary}\n`);
} else {
  const branch = `alice/self-repair-${run}`;
  sh('git', ['push', 'origin', `HEAD:refs/heads/${branch}`]);
  sh('gh', ['api', `repos/${process.env.GITHUB_REPOSITORY}/pulls`, '-f', `title=Alice self-repair (checks failed): ${items.map((r) => r.id).join(', ')}`, '-f', `head=${branch}`, '-f', 'base=main', '-f', `body=${msg}\n\nThe automatic checks failed, so this was not shipped. Claude or Robert should review.`]);
  for (const r of items) if (!r.id.startsWith('MANUAL')) await server('/v1/owner/reports/mark', { method: 'POST', body: JSON.stringify({ id: r.id, status: 'needs_robert', by: 'alice-self-repair', note: `Checks failed; pull request on branch ${branch}.` }) }).catch(() => {});
  appendFileSync(process.env.GITHUB_STEP_SUMMARY || '/dev/null', `Checks failed; opened a pull request from ${branch}.\n`);
}
