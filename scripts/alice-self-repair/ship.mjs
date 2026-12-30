// Opens a reviewable Pull Request with the allowlisted patch (NEVER pushes directly to main or dispatches releases).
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
  for (const r of items) if (!r.id.startsWith('MANUAL')) await server('/v1/owner/reports/mark', { method: 'POST', body: JSON.stringify({ id: r.id, status: 'needs_robert', by: 'alice-self-repair', note: 'The repair agent made no allowlisted change; it may need more detail or a device test.' }) }).catch(() => {});
  console.log('No change produced.'); process.exit(0);
}

const today = new Date().toISOString().slice(0, 10);
const currentLedger = readFileSync('docs/ALICE_REPORTS.md', 'utf8');
const newRows = items
  .filter((r) => !currentLedger.includes(`| ${r.id} |`))
  .map((r) => `| ${r.id} | ${today} | ${String(r.text || '').replace(/[\r\n|]+/g, ' ').slice(0, 80)} | ${verified ? 'PR opened (CI passed — awaiting merge)' : 'PR opened (checks failed — needs review)'} | run ${run} |`)
  .join('\n');
if (newRows) {
  const ledger = currentLedger.replace(/(\| --- \| --- \| --- \| --- \| --- \|\n)/, `$1${newRows}\n`);
  writeFileSync('docs/ALICE_REPORTS.md', ledger);
}

const ids = items.map((r) => r.id).join(', ');
const branch = `alice/self-repair-${run}`;
const statusTag = verified ? 'checks passed' : 'checks failed';
const msg = `Alice self-repair (${statusTag}): ${ids}\n\n${summary || items.map((r) => '- ' + String(r.text || '').slice(0, 200)).join('\n')}\n\nOpened by Alice self-repair workflow (run ${run}). Review and merge to ship.`;
sh('git', ['add', '-A']);
sh('git', ['commit', '-q', '-m', msg]);
sh('git', ['push', 'origin', `HEAD:refs/heads/${branch}`]);
const prBody = [
  msg,
  '',
  verified
    ? 'All unified CI verification checks passed in the isolated `verify` job. Review diff and merge when ready.'
    : 'Automatic verification failed in the isolated `verify` job. Do not merge until fixed.',
].join('\n');
sh('gh', [
  'api',
  `repos/${process.env.GITHUB_REPOSITORY}/pulls`,
  '-f', `title=Alice self-repair (${statusTag}): ${ids}`,
  '-f', `head=${branch}`,
  '-f', 'base=main',
  '-f', `body=${prBody}`,
]);
for (const r of items) {
  if (!r.id.startsWith('MANUAL')) {
    await server('/v1/owner/reports/mark', {
      method: 'POST',
      body: JSON.stringify({
        id: r.id,
        status: verified ? 'pr_opened' : 'needs_robert',
        by: 'Alice self-repair',
        note: `Pull request opened on branch ${branch} (${statusTag}).`,
      }),
    }).catch(() => {});
  }
}
appendFileSync(process.env.GITHUB_STEP_SUMMARY || '/dev/null', `Opened PR from \`${branch}\` (${statusTag}).\n\n${summary}\n`);
