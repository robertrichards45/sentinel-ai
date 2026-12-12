/** A model tool proposal is not user consent. Direct parsed local commands retain their existing behavior. */
import type {Action} from './intents';
import { namesMemoryPhrase } from './rosterCore';
export type ActionContext={isCurrent:()=>boolean};
export const approvalLifetime=60000;
export function explicitMemoryFact(input: string): string | null {
  const match = /^(?:(?:hey )?alice[, ]+)?(?:please )?remember(?: that)?[: ,]+([^\r\n]+)$/i.exec(input.trim());
  const fact = match?.[1].trim();
  return fact && fact.length <= 1000 && !/[?]$/.test(fact) && !namesMemoryPhrase(fact) &&
    !/^(?:(?:what|when|where|why|how|whether)\b|my (?:parking spot|car)(?:[.!]|$)|this (?:place|spot|location)\b)/i.test(fact) ? fact : null;
}
export const approvalValid=(accepted:boolean,current:boolean,foreground:boolean,privateMode:boolean,elapsed:number)=>accepted&&current&&foreground&&!privateMode&&Number.isFinite(elapsed)&&elapsed>=0&&elapsed<approvalLifetime;
export function memoryApproval(a:Action):{title:string;body:string}|null{
 switch(a.type){
 case 'remember':return {title:'Save this fact to personal memory?',body:a.fact};
 case 'forget':return {title:'Remove this remembered fact?',body:a.match};
 case 'person_note':return {title:'Save a person note?',body:a.name+'\n'+a.note};
 case 'note':return {title:'Save this note?',body:a.text};
 case 'undo_last':return {title:'Undo the last calendar or reminder change?',body:'Only approve if you requested this change.'};
 default:return null;
 }
}

/** Recheck the original foreground approval at final dispatch, not only when the dialog closes. */
export const nativeApprovalCurrent=(accepted:boolean,current:boolean,foreground:boolean,privateMode:boolean,elapsed:number,originalRevision:number,revision:number)=>originalRevision===revision&&approvalValid(accepted,current,foreground,privateMode,elapsed);
