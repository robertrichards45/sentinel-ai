import {isolated} from './contextScopeCore';
import { vocabHint } from './vocab';
import { checkNet,setHealthUrl } from './netState';
import { note, setDiarySender } from './diary';
import { File } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import { secret } from './storage';
import { getSettings,onSettings,contextRevision } from './settings';
import {parseInstallUsage} from './usageCore';
import { coalesceHistory } from './reliabilityCore';
import {DEFAULT_SERVER,serverOrigin,credentialRecord,SingleFlight,safeLiveEndpoints} from './serverScopeCore';
export {DEFAULT_SERVER} from './serverScopeCore';

/**
 * Alice talks to AI through Alice's own server (server/ in this repo, hosted on Railway).
 * The server holds the Gemini/OpenAI keys; the phone only holds a per-install token
 * in the iOS Keychain. All traffic is HTTPS.
 */
const INSTALL = 'alice_install_id'; // legacy default-server installation identity only

export class AIError extends Error { constructor(message:string,public readonly status?:number){super(message);this.name='AIError';} }
export const isProviderUnavailable=(e:unknown):boolean=>e instanceof AIError&&[402,429,503].includes(e.status??0);
export type Source = { title: string; url: string };
export type AIAnswer = { heard?: string; text: string; provider: string; model: string; ms: number; sources: Source[]; costUsd: number | null };

const server=()=>serverOrigin(getSettings().serverUrl);
export const healthUrl=()=>{const base=server();return base?base+'/health':'';};
const activeRequests=new Set<AbortController>();
let revision=0,lastOrigin=server(),lastPrivate=getSettings().privacyMode,lastScope=contextRevision();
export const connectionRevision=()=>revision;
onSettings(s=>{
 const origin=server();
 if(origin!==lastOrigin||s.privacyMode!==lastPrivate||lastScope!==contextRevision()){revision++;activeRequests.forEach(c=>c.abort());lastOrigin=origin;lastPrivate=s.privacyMode;lastScope=contextRevision();setHealthUrl(healthUrl());}
});
function assertOnline(rev:number,origin:string){
 if(getSettings().privacyMode||rev!==revision||server()!==origin)throw new AIError('Privacy or server settings changed. The pending request was cancelled; previously submitted data cannot be recalled.');
}
const registrations=new SingleFlight<string>();
async function credential(origin:string,rev:number,rejected?:string):Promise<string>{
 assertOnline(rev,origin);
 const key='alice_gateway_'+await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,origin);
 assertOnline(rev,origin);
 return registrations.run(key+':'+rev,async()=>{
  assertOnline(rev,origin);
  let record=credentialRecord(await secret.get(key),origin);
  assertOnline(rev,origin);
  if(record?.token&&record.token!==rejected)return record.token;
  if(!record){
   const legacy=origin===DEFAULT_SERVER?await secret.get(INSTALL):null;
   assertOnline(rev,origin);
   const id=legacy&&/^[A-Za-z0-9_-]{8,64}$/.test(legacy)?legacy:Crypto.randomUUID().replace(/-/g,'');
   record={origin,id};await secret.set(key,JSON.stringify(record));
  }
  assertOnline(rev,origin);
  const ctl=new AbortController();activeRequests.add(ctl);const timer=setTimeout(()=>ctl.abort(),15000);
  try{
   const bodyPayload = record.token ? { installId: record.id } : {};
   const headers: Record<string, string> = { 'Content-Type': 'application/json' };
   if (record.token) headers.Authorization = 'Bearer ' + record.token;
   const r=await fetch(origin+'/v1/register',{method:'POST',signal:ctl.signal,redirect:'error',headers,body:JSON.stringify(bodyPayload)});
   const j=await r.json().catch(()=>({}));assertOnline(rev,origin);
   const valid=credentialRecord({origin,id:j.installId,token:j.token},origin);
   if(!r.ok||!valid?.token)throw new AIError('Alice could not register this installation with the configured server.');
   await secret.set(key,JSON.stringify(valid));assertOnline(rev,origin);return valid.token;
  }finally{clearTimeout(timer);activeRequests.delete(ctl);}
 });
}
async function call(path:string,body:unknown,timeoutMs=60000,method:'POST'|'GET'='POST'):Promise<any>{
 if(getSettings().privacyMode)throw new AIError('Privacy mode is on. AI network requests are disabled.');
 if(isolated(getSettings())&&path!=='/v1/usage'&&!(path==='/v1/respond'&&(body as {mode?:string})?.mode==='isolated'))throw new AIError('Personal assistant network operations are paused during isolated conversation.');
 const origin=server();if(!origin)throw new AIError('Configure a valid HTTPS server origin in Settings.');
 const rev=revision,t0=Date.now();
 let rejected:string|undefined;
 const idempotencyKey = path === '/v1/respond' ? Crypto.randomUUID() : undefined;
 try{
  for(let attempt=0;attempt<2;attempt++){
   const token=await credential(origin,rev,rejected);assertOnline(rev,origin);
   const ctl=new AbortController();activeRequests.add(ctl);const timer=setTimeout(()=>ctl.abort(),timeoutMs);
   try{
    const r=await fetch(origin+path,{method,signal:ctl.signal,redirect:'error',headers:{...(method==='POST'?{'Content-Type':'application/json'}:{}),...(idempotencyKey?{'Idempotency-Key':idempotencyKey}:{}),Authorization:'Bearer '+token},...(method==='POST'?{body:JSON.stringify(body)}:{})});
    const j=await r.json().catch(()=>({}));assertOnline(rev,origin);
    if(r.status===401&&attempt===0){rejected=token;continue;}
    if(!r.ok)throw new AIError(typeof j.error==='string'?j.error.slice(0,300):'Alice server request failed ('+r.status+').',r.status);
    return j;
   }finally{clearTimeout(timer);activeRequests.delete(ctl);}
  }
  throw new AIError('Installation authentication failed.');
 }catch(e:any){
  assertOnline(rev,origin);
  if(path!=='/v1/diag')note('ai-error',{path,ms:Date.now()-t0,status:e instanceof AIError?e.status:undefined});
  if(!(e instanceof AIError))void checkNet();
  if(e?.name==='AbortError')throw new AIError('Alice took too long to answer. Check the result before trying again.');
  if(e instanceof AIError)throw e;
  throw new AIError("Couldn't reach Alice's server. Check your internet connection.");
 }
}

setDiarySender(async (events) => { await call('/v1/diag', { events }, 20000); });

/** A recording as an attachment for respond() (one round trip). */
export async function audioOf(fileUri: string): Promise<{ mime: string; base64: string }> {
  return { mime: /\.wav$/i.test(fileUri) ? 'audio/wav' : 'audio/m4a', base64: await new File(fileUri).base64() };
}

/** Speech-to-text for audio already in memory (e.g. the glasses' microphone as Ogg Opus). */
/** Businesses / places matching a name near a point, nearest first. */
export async function placesNear(q: string, lat?: number, lon?: number): Promise<{ name: string; address: string; lat: number; lon: number }[]> {
  const j = await call('/v1/places', { q, lat, lon }, 20000);
  return Array.isArray(j.places) ? j.places : [];
}

/** Readable text of a public web page, fetched by Alice's server. */
export async function readUrl(url: string): Promise<{ title: string; text: string; sourceUrl?:string }> {
  return call('/v1/read', { url }, 25000);
}

export async function transcribeAudio(audio: { mime: string; base64: string }): Promise<string> {
  const j = await call('/v1/transcribe', { audioBase64: audio.base64, mime: audio.mime, hint: vocabHint(150) }, 45000);
  return String(j.text ?? '').trim();
}

/** Speech-to-text for a recorded file (m4a or wav). */
export async function transcribe(fileUri: string): Promise<string> {
  const scope=contextRevision();const audioBase64 = await new File(fileUri).base64();
  if(scope!==contextRevision())throw new AIError('Conversation context changed. Recording was not submitted.');
  const mime = /\.wav$/i.test(fileUri) ? 'audio/wav' : 'audio/m4a';
  const j = await call('/v1/transcribe', { audioBase64, mime, hint: vocabHint(150) }, 45000);
  return String(j.text ?? '').trim();
}

export type ChatMsg = { role: 'user' | 'assistant'; text: string };

export type Attachment = { mime: string; base64: string; name: string };

export async function respond(mode: string, system: string, history: ChatMsg[], text: string, imageBase64?: string, file?: Attachment, audio?: { mime: string; base64: string }): Promise<AIAnswer> {
  const compactHistory = coalesceHistory(history, 24, 3000) as ChatMsg[];
  const j = await call('/v1/respond', { mode, system, history: compactHistory, text, imageBase64, file, audio, provider: getSettings().providerOverride || undefined }, file ? 120000 : 60000);
  return { heard: typeof j.heard === 'string' ? j.heard : undefined, text: String(j.text ?? ''), provider: j.provider ?? '?', model: j.model ?? '?', ms: j.ms ?? 0, sources: Array.isArray(j.sources) ? j.sources : [], costUsd: j.costUsd ?? null };
}

export async function reviewPhotos(system: string, text: string, photos: string[]): Promise<string> {
  const response = await call('/v1/respond', { mode: 'photo_review', system, text, photos }, 90000);
  if (response.photosReviewed !== photos.length) throw new AIError('This Alice server does not yet support photo review.');
  return String(response.text ?? '');
}

export async function fetchInstallUsage(){return parseInstallUsage(await call('/v1/usage',{},10000));}
export type IntegrationService = {id:string;provider:string|null;method:string;status:string;note:string};
export type IntegrationSnapshot = {services:IntegrationService[];providers:{name:string;configured:boolean;status:string;consecutiveFailures:number;lastFailureAt:string|null;lastSuccessAt:string|null;lastCategory:string|null;cooldownUntil:string|null}[];selectedProvider:string|null;activeProvider:string;failoverHistory:{at:string;from:string;to:string;category:string;operation:string}[]};
export async function fetchIntegrations():Promise<IntegrationSnapshot>{return await call('/v1/integrations',undefined,15000,'GET');}
export async function selectIntegration(provider:string):Promise<{ok:boolean;selectedProvider:string|null}>{return await call('/v1/integrations/select',{provider},15000);}
export type RepairIntegration = {id:string;provider:'codex'|'claude';connection:string;authentication:string;permissions:string[];available:boolean;lastSuccessfulCommunication:string|null;note:string};
export type RepairIntegrationSnapshot = {selectedProvider:'auto'|'codex'|'claude';connections:RepairIntegration[];fallback:string[];at:string};
export async function fetchRepairIntegration():Promise<RepairIntegrationSnapshot>{return await call('/v1/repair/integration',undefined,15000,'GET');}
export async function repairIntegrationAction(action:'select'|'connect'|'disconnect'|'reconnect'|'test',provider:'auto'|'codex'|'claude'):Promise<any>{return await call('/v1/repair/integration',{action,provider},15000);}
/** Desktop Alice (server/src/desktop.mjs): pair a computer, throw the conversation to it, see if it's open. */
export async function desktopClaim(code:string):Promise<void>{await call('/v1/desktop/claim',{code},15000);}
/** Hand a job to Alice on the paired computer (background only). Optionally target a specific PC deviceId. */
export async function desktopTask(goal:string,targetDeviceId?:string):Promise<{delivered:boolean;online:boolean}>{const j:any=await call('/v1/desktop/task',{goal,...(targetDeviceId?{targetDeviceId}:{})},10000);return {delivered:!!j.delivered,online:!!j.online};}
/** What the paired computer is working on (summaries only). */
export async function desktopTaskList():Promise<{tasks:{id:number;goal:string;status:string;summary:string;kind:string;ended:number|null;fromPhone:boolean}[];at:number|null}>{const j:any=await call('/v1/desktop/tasks',{},10000);return {tasks:Array.isArray(j.tasks)?j.tasks:[],at:typeof j.at==='number'?j.at:null};}
/** Share a short summary with the paired computer (kept in server memory only). */
export async function desktopContext(text:string):Promise<void>{await call('/v1/desktop/context',{text},8000);}
/** One-time link (1 hour) that installs Alice on a computer and pairs her with this phone automatically. */
export async function desktopSetupLink():Promise<string>{const r:any=await call('/v1/desktop/setup',{},15000);const base=server();if(!base||typeof r?.path!=='string')throw Error('Could not make a setup link.');return base+r.path;}
export async function desktopThrow(payload:{system:string;history:ChatMsg[];voice:string;mode:string;targetDeviceId?:string}):Promise<{delivered:boolean;online:boolean}>{const j=await call('/v1/desktop/throw',payload,15000);return {delivered:!!j.delivered,online:!!j.online};}
export async function desktopInbox(after:number|null):Promise<{events:{id:number;kind:string;history:ChatMsg[]}[];cursor:number}>{const j=await call('/v1/desktop/inbox',{after},10000);return {events:Array.isArray(j.events)?j.events:[],cursor:Number(j.cursor)||0};}
export async function desktopWhere(timeoutMs=1500):Promise<'phone'|'desktop'>{const j=await call('/v1/desktop/status',{},timeoutMs);return j.active==='desktop'?'desktop':'phone';}
export async function desktopClaimPhone():Promise<void>{await call('/v1/desktop/active',{device:'phone'},8000);}
export async function desktopOnline():Promise<boolean>{const j=await call('/v1/desktop/status',{},10000);return !!j.online;}
export const desktopPageUrl=()=>{const base=server();return base?base+'/desktop':'';};
export async function desktopDevices():Promise<{id:string;name:string;platform:string;version?:string;online:boolean;locked?:boolean;lastSeen:number|null;active:boolean}[]>{const j:any=await call('/v1/desktop/devices',{},10000,'GET');return Array.isArray(j.devices)?j.devices:[];}
export async function desktopRevoke(deviceId?:string):Promise<void>{await call('/v1/desktop/revoke',deviceId?{deviceId}:{},10000);}
export async function desktopRemoteCommand(command:'screenshot'|'emergency_stop'|'status'|'open_file',path?:string,targetDeviceId?:string):Promise<{ok:boolean;cmdId:string;delivered:boolean;online:boolean}>{return await call('/v1/desktop/command',{command,...(path?{path}:{}),...(targetDeviceId?{targetDeviceId}:{})},10000);}
export async function ownerDashboard():Promise<any>{return await call('/v1/owner/dashboard',{},10000,'GET');}
export async function desktopRemoteCommandResult(cmdId:string):Promise<{ready:boolean;ok?:boolean;text?:string;imageBase64?:string}>{return await call('/v1/desktop/command-result?cmdId='+encodeURIComponent(cmdId),{},10000,'GET');}
export async function sendProblemReport(text:string,area='general',app='',kind:'problem'|'feature'='problem',provider:'auto'|'codex'|'claude'='auto'):Promise<{ok:boolean;id:string;deduped?:boolean}>{return await call('/v1/report',{text,area,app,kind,provider},20000);}
export async function reportStatus(id:string):Promise<{id:string;status:string;by:string;note:string;kind:string;provider?:string}>{return await call('/v1/report?id='+encodeURIComponent(id),undefined,15000,'GET');}
export async function desktopFilesRequest(op:'roots'|'list'|'search'|'download'|'upload'|'task',payload:Record<string,unknown>={}):Promise<{reqId:string;delivered:boolean;online:boolean}>{return await call('/v1/desktop/files/request',{op,...payload},15000);}
export async function desktopFilesResult(reqId:string):Promise<{found:boolean;ready:boolean;op?:string;result?:any}>{return await call('/v1/desktop/files/result?reqId='+encodeURIComponent(reqId),{},15000,'GET');}
export async function syncPull(since=0){return await call('/v1/sync?since='+encodeURIComponent(String(since)),{},15000,'GET');}
export async function syncPush(payload:Record<string,unknown>){return await call('/v1/sync',payload,15000);}
export async function budgetSummary(){return await call('/v1/budget',{},10000,'GET');}
export async function budgetUpdate(patch:Record<string,unknown>){return await call('/v1/budget',patch,10000);}

/** Settings screen: is the server reachable, which AI is active? */
export async function serverStatus(): Promise<{ ok: boolean; providers: string[]; detail: string }> {
  if(getSettings().privacyMode)return {ok:false,providers:[],detail:'Privacy mode is on.'};
  const origin=server();if(!origin)return {ok:false,providers:[],detail:'Invalid HTTPS server origin.'};
  const rev=revision,ctl=new AbortController();activeRequests.add(ctl);const timeout=setTimeout(()=>ctl.abort(),5000);
  try {
    const h = await (await fetch(origin+'/health',{signal:ctl.signal,redirect:'error'})).json();assertOnline(rev,origin);
    const providers: string[] = h.providers ?? [];
    return { ok: !!h.ok, providers, detail: providers.length ? `Connected · AI: ${providers.join(', ')}` : 'Server is up, but no AI key is set on it yet.' };
  } catch {
    return { ok: false, providers: [], detail: getSettings().privacyMode?'Privacy mode is on.':"Can't reach Alice's server." };
  }finally{clearTimeout(timeout);activeRequests.delete(ctl);}
}

/** Alice's natural voice: text -> WAV (base64) from the server. */
export async function speechAudio(text: string, voice: string, style?: string): Promise<{ audioBase64: string; mime: string }> {
  const j = await call('/v1/speak', { text, voice, style }, 30000);
  if (!j.audioBase64) throw new AIError('No audio came back.');
  return { audioBase64: j.audioBase64, mime: j.mime ?? 'audio/wav' };
}

/** Short-lived token + endpoints for a real-time conversation (src/live.ts). */
export async function liveSession(): Promise<{ token: string; model: string; endpoints: string[]; provider: 'gemini' | 'openai'; transcribeModel?: string }> {
  const j = await call('/v1/live', {}, 20000);
  if((j.provider!=='openai'&&j.provider!=='gemini')||typeof j.token!=='string'||typeof j.model!=='string')throw new AIError('Invalid live session response.');
  const endpoints=safeLiveEndpoints(j.endpoints,j.provider,j.token,j.model);
  return {token:j.token,model:j.model,endpoints,provider:j.provider,transcribeModel:typeof j.transcribeModel==='string'?j.transcribeModel:undefined};
}
