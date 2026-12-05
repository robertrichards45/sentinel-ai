// Turn copied/downloaded Railway logs into a short, deduplicated error report.
// Usage: railway logs ... --json > alice-logs.jsonl
//        npm run logs:triage -- alice-logs.jsonl
import { readFileSync } from 'node:fs';

const input = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : readFileSync(0, 'utf8');
const groups = new Map();

for (const raw of input.split(/\r?\n/).filter(Boolean)) {
  let line = raw;
  try { const outer = JSON.parse(raw); line = String(outer.message ?? outer.data ?? raw); } catch {}
  const match = line.match(/DIAG\s+(\S+)\s+(\{.*\})/);
  if (!match) continue;
  let event;
  try { event = JSON.parse(match[2]); } catch { continue; }
  if (!/(?:error|failed|deferred|paused)$/.test(String(event.k ?? ''))) continue;
  const detail = String(event.d?.msg ?? event.d?.reason ?? event.d?.error ?? '').replace(/\d{10,}/g, '<id>');
  const signature = `${event.k}: ${detail}`;
  const group = groups.get(signature) ?? { count: 0, installs: new Set(), latest: 0 };
  group.count++; group.installs.add(match[1]); group.latest = Math.max(group.latest, Number(event.t) || 0);
  groups.set(signature, group);
}

if (!groups.size) {
  console.log('No diagnostic errors found.');
  process.exit(0);
}

for (const [signature, group] of [...groups].sort((a, b) => b[1].count - a[1].count)) {
  console.log(`\n${group.count}x across ${group.installs.size} install(s) — ${signature}`);
  if (/560557684|audio-session-busy/.test(signature)) console.log('  iOS audio session conflict (!int): keep the session mixable and resume when foregrounded.');
  if (group.latest) console.log(`  latest: ${new Date(group.latest).toISOString()}`);
}
