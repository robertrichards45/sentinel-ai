/** Explicit conversation context policy. Not an account, OS or organizational security boundary. */
export type ConversationScope='personal'|'isolated';
export const isolated=(s:{conversationScope?:unknown})=>s.conversationScope==='isolated';
export const personalContextAllowed=(s:{conversationScope?:unknown;memoryEnabled:boolean})=>s.memoryEnabled&&!isolated(s);
export const scopePrompt='You are Alice in an isolated, single-turn advisory conversation. Answer only the current request. No saved personal context, history, contacts, shortcuts, files or connected services are available. Do not propose or claim tool actions, access to accounts, saved information, or completion of external tasks. Reply with plain text only.';
export function scopedReply(text:string){
 try{const value=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));if(value&&typeof value.reply==='string')return value.reply;if(value&&typeof value==='object')return 'I can answer questions in this conversation, but cannot run actions.';}catch{}
 return text;
}
