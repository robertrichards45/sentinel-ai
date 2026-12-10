import {isolated} from './contextScopeCore';
import type {Turn} from './memoryCore';
export type LearningConsent={memoryEnabled:boolean;privacyMode:boolean;autoLearn:boolean;learningConsentAt:number;conversationScope?:unknown};
export const mayLearn=(s:LearningConsent)=>!isolated(s)&&s.memoryEnabled&&!s.privacyMode&&s.autoLearn&&Number.isFinite(s.learningConsentAt)&&s.learningConsentAt>0;
/** Consent only applies to subsequent user statements. Exclude obvious secrets and sensitive records from automatic learning. This is a conservative filter, not comprehensive classification. */
export const ordinaryLearningText=(text:string)=>text.length<=1200&&!/\b(password|passcode|api.?key|access.?token|secret|ssn|social security|credit card|bank account|routing number|medical|diagnos(?:is|ed)|medication|prescription|patient|health|disability|police report|case number|classified|confidential)\b/i.test(text)&&!/\b\d{3}-\d{2}-\d{4}\b|\b(?:\d[ -]?){13,19}\b/.test(text);
export function learningTurns(turns:Turn[],s:LearningConsent,watermark:number){
 if(!mayLearn(s))return [];
 const after=Math.max(watermark,s.learningConsentAt);
 return turns.filter(t=>t.role==='user'&&t.t>after&&ordinaryLearningText(t.text)).slice(-8);
}
export const maySuggest=(s:{memoryEnabled:boolean;privacyMode:boolean;proactiveMemory:boolean;conversationScope?:unknown})=>!isolated(s)&&s.memoryEnabled&&!s.privacyMode&&s.proactiveMemory;
