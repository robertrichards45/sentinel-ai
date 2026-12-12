#!/usr/bin/env node
// Fails when a tracked file looks like it holds a private key or a live API key (AL-35-03, AL-35-09).
// Runs on every pull request. Patterns are deliberately narrow so ordinary code doesn't trip them.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PATTERNS = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/],
  ['OpenAI key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/],
  ['Anthropic key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ['Slack token', /\bxox[abpors]-[A-Za-z0-9-]{20,}/],
  ['AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['Stripe secret key', /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/],
];
const SKIP = /(^|\/)(node_modules|ios|android|dist|build)\/|\.(png|jpe?g|gif|webp|ico|ttf|otf|woff2?|mp3|wav|m4a|zip|ipa|apk|pdf|lock)$|package-lock\.json$/;

const files = (process.argv.length > 2 ? process.argv.slice(2)
  : execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0')).filter(f => f && !SKIP.test(f));
const hits = [];
for (const file of files) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { continue; }
  if (text.includes('\0')) continue;
  text.split('\n').forEach((line, i) => {
    if (/secret-scan:\s*allow/.test(line)) return;
    for (const [name, re] of PATTERNS) if (re.test(line)) hits.push(`${file}:${i + 1}: looks like a ${name}`);
  });
}
if (hits.length) {
  console.error('Possible secrets found. Remove them, rotate the key, and keep secrets in GitHub or Railway settings:\n' + hits.join('\n'));
  console.error('If a line is a deliberate test fixture, add the comment "secret-scan: allow" on that line.');
  process.exit(1);
}
console.log(`Secret scan passed (${files.length} files).`);
