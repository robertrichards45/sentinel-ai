export type InstallUsage={day:string;scope:'this-install-this-process'|'this-install-durable-single-server';aiRequests:number;aiLimit:number;voiceRequests:number;voiceLimit:number;liveTokens:number;liveLimit:number;pageReads:number;answers:number;fastAnswers:number;researchAnswers:number;estimatedAnswers:number;unknownAnswers:number;estimatedResponseUsd:number};
export function parseInstallUsage(raw:unknown):InstallUsage{
 const v=raw as InstallUsage;
 if(!v||!['this-install-this-process','this-install-durable-single-server'].includes(v.scope)||typeof v.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v.day)||!Number.isFinite(v.estimatedResponseUsd)||v.estimatedResponseUsd<0)throw Error('Usage data unavailable or invalid.');
 const keys=['aiRequests','aiLimit','voiceRequests','voiceLimit','liveTokens','liveLimit','pageReads','answers','fastAnswers','researchAnswers','estimatedAnswers','unknownAnswers'] as const;
 if(keys.some(k=>!Number.isSafeInteger(v[k])||v[k]<0)||v.fastAnswers+v.researchAnswers!==v.answers||v.estimatedAnswers+v.unknownAnswers!==v.answers)throw Error('Usage counters could not be verified.');
 return v;
}
