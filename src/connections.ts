/**
 * Connections to other services (each optional, set up in Settings, Connections):
 *  - Home Assistant: one connection controls nearly every smart-home brand (lights, plugs, locks, thermostats,
 *    garage doors, TVs, vacuums, many cars). Alice passes what you said to Home Assistant's own assistant
 *    ("turn off the kitchen lights") and reads back its answer.
 *  - IFTTT webhooks: "Alice, trigger start car" fires an IFTTT applet (works with hundreds of services).
 *  - Custom webhooks: any URL you name, e.g. a Make/Zapier scenario.
 * Keys and tokens are kept in the iPhone Keychain, never in files, logs or Alice's server.
 */
import * as SecureStore from 'expo-secure-store';
import { getSettings,onSettings } from './settings';
import { isolated } from './contextScopeCore';
import {Alert,AppState} from 'react-native';
import {exactHook,secureConnectionUrl,validEvent,connectionApprovalCurrent,connectionContextCurrent} from './connectionCore';
import { note } from './diary';

const opts = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
export const connSecret = {
  get: (k: 'ha-token' | 'ifttt-key') => SecureStore.getItemAsync(k, opts).catch(() => null),
  set: async (k: 'ha-token' | 'ifttt-key', v: string) => {secretWrites++;invalidate();try{await (v ? SecureStore.setItemAsync(k, v.trim(), opts) : SecureStore.deleteItemAsync(k, opts));}finally{secretWrites--;invalidate();}},
};

const activeRequests=new Set<AbortController>();
let revision=0,approvalBusy=false,secretWrites=0;
const permitted=()=>!getSettings().privacyMode&&!isolated(getSettings())&&secretWrites===0;
function invalidate(){revision++;activeRequests.forEach(c=>c.abort());}
onSettings(()=>invalidate());
AppState.addEventListener('change',state=>{if(state!=='active')invalidate();});
async function approve(title:string,preview:string,sameTarget:()=>Promise<boolean>,current:()=>boolean,originRevision:number){
  if(approvalBusy||AppState.currentState!=='active'||!connectionContextCurrent(originRevision,revision,permitted(),current()))return null;
  approvalBusy=true;
  const start=Date.now(),version=revision;
  try{
    const accepted=await new Promise<boolean>(resolve=>{
      let done=false;const finish=(yes:boolean)=>{if(done)return;done=true;clearTimeout(timer);resolve(yes);};
      const timer=setTimeout(()=>finish(false),60000);
      Alert.alert(title,preview,[{text:'Cancel',style:'cancel',onPress:()=>finish(false)},{text:'Confirm',onPress:()=>finish(true)}],{cancelable:true,onDismiss:()=>finish(false)});
    });
    if(!accepted)return null;
    const same=await sameTarget();
    const guard=()=>connectionApprovalCurrent(accepted,AppState.currentState==='active',!permitted(),same&&connectionContextCurrent(version,revision,permitted(),current()),Date.now()-start);
    return guard()?guard:null;
  }finally{approvalBusy=false;}
}
async function post(url:string,body:unknown,guard:()=>boolean,headers:Record<string,string>={},ms=12000){
  if(!guard())throw Error('Connection approval no longer valid.');
  if(!secureConnectionUrl(url))throw Error('Use an HTTPS connection without embedded credentials.');
  const ctl=new AbortController();activeRequests.add(ctl);const t=setTimeout(()=>ctl.abort(),ms);
  try{
    if(!guard())throw Error('Connection approval no longer valid.');
    const r=await fetch(url,{method:'POST',signal:ctl.signal,redirect:'error',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
    if(!guard())throw Error('Connection interrupted.');
    return r;
  }finally{clearTimeout(t);activeRequests.delete(ctl);}
}

/** "Turn off the living room lights", "set the thermostat to 70", "lock the front door". */
export async function homeControl(command: string,current:()=>boolean=()=>true): Promise<string> {
  if(!permitted()||!current())return 'Connection unavailable in this context. No external request was sent.';
  const originRevision=revision;
  const base = (getSettings().homeAssistantUrl || '').trim().replace(/\/+$/, '');
  const token = await connSecret.get('ha-token');
  if (!base || !token) return 'Home Assistant isn\'t connected yet. Add its address and a long-lived access token in Settings, Connections. Or I can run a Siri Shortcut instead.';
  const target=secureConnectionUrl(base,true);if(!target)return 'Use an HTTPS Home Assistant address without credentials or query parameters.';
  const guard=await approve('Run Home Assistant command?',target.origin+'\n'+command,async()=>base===(getSettings().homeAssistantUrl||'').trim().replace(/\/+$/,'')&&token===await connSecret.get('ha-token'),current,originRevision);if(!guard)return 'Connection action cancelled or expired. No request was sent.';
  try {
    const r = await post(`${base}/api/conversation/process`, { text: command, language: 'en' }, guard, { Authorization: `Bearer ${token}` });
    if (r.status === 401) return 'Home Assistant rejected the token. Make a new long-lived access token in your Home Assistant profile and paste it in Settings.';
    const j: any = await r.json().catch(() => ({}));
    if(!guard())throw Error('Connection interrupted.');
    const said = j?.response?.speech?.plain?.speech;
    note('home-control', { ok: r.ok, type: j?.response?.response_type });
    if (j?.response?.response_type === 'error') return `Home Assistant says: ${said || 'it couldn\'t do that'}.`;
    if(!r.ok)return `Home Assistant answered with an error (${r.status}). Check the device before retrying.`;
    return said ? String(said) : 'Home Assistant accepted the request but did not confirm the device state. Check the device before retrying.';
  } catch { return 'Home Assistant did not confirm the result. Check the target before retrying; the command may already have run.'; }
}

export async function iftttTrigger(event: string, value?: string,current:()=>boolean=()=>true): Promise<string> {
  if(!permitted()||!current())return 'Connection unavailable in this context. No external request was sent.';
  const originRevision=revision;
  const key = await connSecret.get('ifttt-key');
  if (!key) return 'IFTTT isn\'t connected yet. Add your Webhooks key in Settings, Connections.';
  const ev=event.trim();if(!validEvent(ev))return 'Use the exact IFTTT event identifier (letters, numbers or underscores).';
  const guard=await approve('Trigger IFTTT applet?',ev+(value?'\nValue: '+value:''),async()=>key===await connSecret.get('ifttt-key'),current,originRevision);if(!guard)return 'Connection action cancelled or expired. No request was sent.';
  try {
    const r = await post(`https://maker.ifttt.com/trigger/${encodeURIComponent(ev)}/with/key/${encodeURIComponent(key)}`, value ? { value1: value } : {},guard);
    note('ifttt', { ok: r.ok });
    return r.ok ? `Triggered ${ev.replace(/_/g, ' ')}.` : `IFTTT didn't accept that (${r.status}).`;
  } catch { return 'IFTTT did not confirm the result. Check the applet before retrying; it may already have run.'; }
}

export async function runWebhook(name: string, value?: string,current:()=>boolean=()=>true): Promise<string> {
  if(!permitted()||!current())return 'Connection unavailable in this context. No external request was sent.';
  const originRevision=revision;
  const hooks = getSettings().webhooks ?? [];
  const h=exactHook(hooks,name);
  if (!h) return hooks.length ? `I don't have a connection called ${name}. I have: ${hooks.map((x) => x.name).join(', ')}.` : 'No custom connections yet. Add one in Settings, Connections.';
  const target=secureConnectionUrl(h.url);if(!target)return 'That connection needs a valid HTTPS address.';
  const guard=await approve('Run external connection?',h.name+'\nDestination: '+target.origin+(value?'\nValue: '+value:''),async()=>exactHook(getSettings().webhooks??[],name)?.url===h.url,current,originRevision);if(!guard)return 'Connection action cancelled or expired. No request was sent.';
  try { const r = await post(h.url, { from: 'Alice', name: h.name, value: value ?? '' },guard); note('webhook', { ok: r.ok }); return r.ok ? `Done: ${h.name}.` : `${h.name} answered with an error (${r.status}).`; }
  catch { return `${h.name} did not confirm the result. Check the destination before retrying; it may already have run.`; }
}
