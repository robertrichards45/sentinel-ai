import {isUpdateRequest} from './updateStatusCore';
import type { Action } from './intents';
import {parseOffline} from './offlineCore';
import {appUrl} from './appsCore';
import {portalId} from './portalCore';
/** A deliberately narrow grammar: do not send simple explicit local requests to a paid model.
 * Do not route ambiguous phrases, calls, external writes or questions containing quoted commands. */
export function localCommand(input:string):Action|null{
  const t=input.trim().replace(/^hey alice[,:]?\s+/i,'').replace(/[.!?]+$/,'');
  if(!t||t.length>240||/[\r\n]/.test(t))return null;
  if(isUpdateRequest(t))return {type:'whats_new'};
  if(/^(?:show|list|read|what are) (?:my )?(?:open |active )?assignments$/i.test(t)
    ||/^(?:check|show|review) (?:my )?(?:local )?watchtower(?: alerts)?$/i.test(t)
    ||/^(?:show|read|check) (?:my )?(?:rep\s*w(?:right|rite)) (?:status|plan|workout)$/i.test(t)){
    const r=parseOffline(t);return r&&'action'in r?r.action:null;
  }
  if(/^(?:show|read|check) (?:my )?beyondrep (?:status|plan|workout)$/i.test(t))return {type:'repwright_status'};
  const open=t.match(/^open (.+)$/i);
  if(open&&(portalId(open[1])||['BeyondRep','BeyondRep Coach','PatrolAssist AI'].includes(appUrl(open[1])?.label??'')))return {type:'open_app',name:open[1]};
  if(/^track (?:an? |my )?assignment:\s*\S/i.test(t)){
    const title=t.slice(t.indexOf(':')+1).trim();return title.length<=160?{type:'assignment_create',title}:null;
  }
  if(/^complete (?:the |my )?assignment:\s*\S/i.test(t)){
    const ref=t.slice(t.indexOf(':')+1).trim();return ref.length<=160?{type:'assignment_update',ref,status:'done'}:null;
  }
  return null;
}
