import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { config } from './config.mjs';
import {dailyStore} from './usageStore.mjs';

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

const store=dailyStore(config.usageFile);
export function take(bucket,limit){return takeTogether([[bucket,limit]]);}
export function takeTogether(buckets){
 if(buckets.some(([key,limit])=>typeof key!=='string'||key.length>256||!Number.isSafeInteger(limit)||limit<1))return false;
 return store.update(counts=>{for(const [key,limit] of buckets){const n=(counts.get(key)??0)+1;if(n>limit)return false;counts.set(key,n);}return true;});
}
export function usageSnapshot(){const {day,counts}=store.snapshot();return {day,global:counts.get('global')??0,installs:[...counts.keys()].filter(k=>k.startsWith('i:')).length};}
export function recordAnswerUsage(installId,tier,estimate){
 store.update(counts=>{
 const inc=(key,n=1)=>{const k='usage:'+installId+':'+key;counts.set(k,(counts.get(k)??0)+n);};
 inc('answers');inc(tier==='research'?'research':'fast');
 if(typeof estimate==='number'&&Number.isFinite(estimate)&&estimate>=0&&Number.isSafeInteger(Math.round(estimate*1e6))){inc('estimated');inc('microUsd',Math.round(estimate*1e6));}else inc('unknown');
 return true;});
}
export function installUsage(installId){
 const {day,counts}=store.snapshot();const val=k=>counts.get('usage:'+installId+':'+k)??0;
 return {day,scope:store.durable?'this-install-durable-single-server':'this-install-this-process',aiRequests:counts.get('i:'+installId)??0,aiLimit:config.limits.perInstallPerDay,voiceRequests:counts.get('s:'+installId)??0,voiceLimit:config.limits.speechPerInstallPerDay,liveTokens:counts.get('l:'+installId)??0,liveLimit:config.live.perInstallPerDay,pageReads:counts.get('r:'+installId)??0,answers:val('answers'),fastAnswers:val('fast'),researchAnswers:val('research'),estimatedAnswers:val('estimated'),unknownAnswers:val('unknown'),estimatedResponseUsd:val('microUsd')/1e6};
}
