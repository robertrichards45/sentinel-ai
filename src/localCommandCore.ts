import {diagnosticRequest} from './problemCore';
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
  if(/^(?:do not|don't|never|please don't)\b/i.test(t))return null;
  if(diagnosticRequest(t))return {type:'self_check'};
  if(/^(?:so[, ]+)?(?:did you fix (?:it|everything|the problems)|what (?:did you fix|repairs have you completed)|(?:show|read|check) (?:your |the )?repair (?:history|status|results))$/i.test(t))return {type:'repair_status'};
  if(isUpdateRequest(t))return {type:'whats_new'};
  if(/^(?:show|list|read|what are) (?:my )?(?:open |active )?assignments$/i.test(t)
    ||/^(?:check|show|review) (?:my )?(?:local )?watchtower(?: alerts)?$/i.test(t)){
    const r=parseOffline(t);return r&&'action'in r?r.action:null;
  }
  if(/^(?:show|read|check) (?:my )?(?:beyond\s*rep|rep\s*(?:wrigh?t|write|right)) (?:status|plan|workout)$/i.test(t))return {type:'repwright_status'};
  const open=t.match(/^open (.+)$/i);
  if(open&&(portalId(open[1])||['BeyondRep','BeyondRep Coach','PatrolAssist AI'].includes(appUrl(open[1])?.label??'')))return {type:'open_app',name:open[1]};
  if(/^track (?:an? |my )?assignment:\s*\S/i.test(t)){
    const title=t.slice(t.indexOf(':')+1).trim();return title.length<=160?{type:'assignment_create',title}:null;
  }
  if(/^complete (?:the |my )?assignment:\s*\S/i.test(t)){
    const ref=t.slice(t.indexOf(':')+1).trim();return ref.length<=160?{type:'assignment_update',ref,status:'done'}:null;
  }
  // Zero-cloud-cost deterministic local commands (timers, quick notes, music transport, shopping list)
  const timerM = t.match(/^(?:set (?:a |an )?)?timer (?:for )?(\d+(?:\.\d+)?)\s*(sec(?:ond)?s?|min(?:ute)?s?|hours?|hrs?)(?:\s+(?:for|called|named)\s+(.+))?$/i)
    || t.match(/^(\d+(?:\.\d+)?)\s*(sec(?:ond)?s?|min(?:ute)?s?|hours?|hrs?)\s+timer(?:\s+(?:for|called|named)\s+(.+))?$/i);
  if (timerM) {
    const qty = Number(timerM[1]);
    const unit = timerM[2].toLowerCase();
    const mult = unit.startsWith('h') ? 3600 : unit.startsWith('m') ? 60 : 1;
    const seconds = Math.round(qty * mult);
    if (seconds > 0 && seconds <= 86400) return { type: 'timer', seconds, ...(timerM[3]?.trim() ? { label: timerM[3].trim().slice(0, 80) } : {}) };
  }
  const noteM = t.match(/^(?:take a |save a |add a )?note:\s*(.+)$/i);
  if (noteM && noteM[1].trim().length <= 400) return { type: 'note', text: noteM[1].trim() };
  const listM = t.match(/^add (.+?) to (?:my )?(shopping|groceries|grocery|to-?do|tasks?) list$/i);
  if (listM && listM[1].trim().length <= 120) {
    const listName = /grocer|shop/i.test(listM[2]) ? 'shopping' : 'todo';
    const items = listM[1].split(/\s*(?:,| and )\s*/i).map((x) => x.trim()).filter(Boolean).slice(0, 12);
    if (items.length) return { type: 'list_add', list: listName, items };
  }
  if (/^(?:pause|stop) (?:the )?(?:music|song|track|playback)$/i.test(t)) return { type: 'music_control', command: 'pause' };
  if (/^(?:resume|play) (?:the )?(?:music|song|track)$/i.test(t)) return { type: 'music_control', command: 'play' };
  if (/^(?:next|skip)(?: (?:the )?(?:song|track))?$/i.test(t)) return { type: 'music_control', command: 'next' };
  if (/^(?:previous|last|back) (?:song|track)$/i.test(t)) return { type: 'music_control', command: 'previous' };
  return null;
}
