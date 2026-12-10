import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { config } from './config.mjs';

// Install tokens: "<installId>.<hmac>". No database needed; the server secret makes them unforgeable.
const sign = (id) => createHmac('sha256', config.secret).update('alice-install:' + id).digest('base64url');

export function issueToken(installId) {
  const id = /^[A-Za-z0-9_-]{8,64}$/.test(installId ?? '') ? installId : randomUUID().replace(/-/g, '');
  return { installId: id, token: `${id}.${sign(id)}` };
}

export function verifyToken(header) {
  if (!config.secret || typeof header !== 'string' || header.length > 256) return null;
  const t = header.replace(/^Bearer\s+/i, '');
  const dot = t.lastIndexOf('.');
  if (dot < 8) return null;
  const id = t.slice(0, dot), macText = t.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(macText)) return null;
  const mac = Buffer.from(macText);
  const want = Buffer.from(sign(id));
  return mac.length === want.length && timingSafeEqual(mac, want) ? id : null;
}

// In-memory daily counters (reset at UTC midnight and on redeploy). Good enough to cap spend;
// swap for Redis/Postgres before large-scale launch.
let day = '';
const counts = new Map();
const today = () => new Date().toISOString().slice(0, 10);
function roll() { const d = today(); if (d !== day) { day = d; counts.clear(); } }

export function take(bucket, limit) {
  if (!Number.isSafeInteger(limit) || limit < 1) return false;
  roll();
  const n = (counts.get(bucket) ?? 0) + 1;
  if (n > limit) return false;
  counts.set(bucket, n);
  return true;
}
export function usageSnapshot() { roll(); return { day, global: counts.get('global') ?? 0, installs: [...counts.keys()].filter((k) => k.startsWith('i:')).length }; }

/** Successful answer estimates only. Counters are per install and per UTC day in this server process.
 * They are neither billing records nor a durable spend cap. Direct live sessions bypass metering here. */
export function recordAnswerUsage(installId,tier,estimate){
  roll();
  const inc=(key,n=1)=>{const k='usage:'+installId+':'+key;counts.set(k,(counts.get(k)??0)+n);};
  inc('answers');inc(tier==='research'?'research':'fast');
  if(typeof estimate==='number'&&Number.isFinite(estimate)&&estimate>=0){inc('estimated');inc('microUsd',Math.round(estimate*1e6));}else inc('unknown');
}
export function installUsage(installId){
  roll();const val=k=>counts.get('usage:'+installId+':'+k)??0;
  return {day,scope:'this-install-this-process',aiRequests:counts.get('i:'+installId)??0,aiLimit:config.limits.perInstallPerDay,voiceRequests:counts.get('s:'+installId)??0,voiceLimit:config.limits.speechPerInstallPerDay,liveTokens:counts.get('l:'+installId)??0,liveLimit:config.live.perInstallPerDay,pageReads:counts.get('r:'+installId)??0,answers:val('answers'),fastAnswers:val('fast'),researchAnswers:val('research'),estimatedAnswers:val('estimated'),unknownAnswers:val('unknown'),estimatedResponseUsd:val('microUsd')/1e6};
}
