export const responseStyles=['balanced','serious','playful','professional','supportive','flirty','bold'] as const;
export type ResponseStyle=typeof responseStyles[number];
export const responseLengths=['auto','brief','detailed'] as const;
export type ResponseLength=typeof responseLengths[number];
export const validStyle=(v:unknown):v is ResponseStyle=>responseStyles.includes(v as ResponseStyle);
export const validLength=(v:unknown):v is ResponseLength=>responseLengths.includes(v as ResponseLength);
export type StyleChange={style?:ResponseStyle;length?:ResponseLength};
export function parseStyleChange(input:string):StyleChange|null{
 const t=input.toLowerCase().replace(/[’]/g,"'").trim().replace(/^(?:(?:hey )?alice[, ]+|(?:ok(?:ay)?|alright)[, ]+|please )+/,'').replace(/[.!?]+$/,'').trim();
 const persistent=t.replace(/^(?:always|from now on[, ]+)\s*/,'').replace(/\s+(?:from now on|going forward|until i say otherwise)$/,'');
 const patterns:[RegExp,StyleChange][]=[
 [/^(?:no[, ]+)?(?:you're|you are) (?:being )?too (?:playful|flirty|cheeky|sarcastic|silly)(?: right now)?$|^(?:quit|stop) (?:with the )?(?:banter|sarcasm|joking around)$|^i'm not joking$|^i'm being serious$/, {style:'serious',length:'brief'}],
 [/^(?:you're|you are) (?:being )?too (?:serious|formal|stiff)$|^(?:loosen up|relax a little|don't be so serious)$/, {style:'playful'}],
 [/^(?:you're|you are) (?:talking too much|giving me too much detail)$|^(?:get to the point|skip the fluff|keep your responses short|don't ramble)$/, {length:'brief'}],
 [/^(?:stop being so brief|don't be so brief)$/, {length:'detailed'}],
 [/^(?:less flirting|tone down the flirting|don't be so flirty)$/, {style:'balanced'}],
 [/^(?:i (?:need|want) you to|can you|could you|would you|i'd like you to) (?:be|act|sound|respond)(?: a little| a bit)?(?: more)? (serious|playful|flirty|professional|supportive|bold)(?: now| please)?$/, {}],
 [/^(?:stop (?:being playful|flirting|teasing)|this is serious|i need (?:a straight answer|you to take this seriously)|let's get serious|enough with the jokes)$/, {style:'serious',length:'brief'}],
 [/^(?:lighten up|have some fun|we can joke again|let's have some fun)$/, {style:'playful',length:'auto'}],
 [/^(?:keep it|keep things|make it) (?:a little |a bit )?more (?:flirty|flirtatious)$/, {style:'flirty'}],
 [/^(?:less talking|no long explanations|just answer the question|answer directly|don't give me a long explanation|short and sweet)$/, {length:'brief'}],
 [/^(?:let's be|be|act|talk|speak|respond)(?: a little| a bit)?(?: more)? flirty(?: again| now| please)?$|^flirty mode$|^flirt with me$/, {style:'flirty'}],
 [/^(?:let's be|be|act|talk|speak|respond)(?: a little| a bit)?(?: more)? (?:bold|suggestive|cheeky|explicit)(?: now| please)?$|^(?:bold|suggestive) mode$/, {style:'bold'}],
 [/^(?:let's be|be|act|talk|speak|respond|answer)(?: a little| a bit)?(?: more)? serious(?: now| please)?$|^(?:serious mode|stop joking|no (?:more )?jokes|cut the jokes)(?: now| please)?$/, {style:'serious',length:'brief'}],
 [/^(?:let's be|be|act|talk|speak|respond|answer)(?: a little| a bit)?(?: more)? playful(?: again| now| please)?$|^(?:playful mode|let's joke around|you can joke again)$/, {style:'playful'}],
 [/^(?:be|let's be|act|respond)(?: more)? professional$|^professional mode$/, {style:'professional'}],
 [/^(?:be|let's be)(?: more)? supportive$|^supportive mode$/, {style:'supportive'}],
 [/^(?:back to normal|normal mode|balanced mode|be yourself)$/, {style:'balanced',length:'auto'}],
 [/^(?:just (?:give me )?(?:the )?straight answers?|give me (?:a )?straight answers?|keep (?:it|your answers|your responses) (?:short|brief)|short answers?|be concise|just the facts|no fluff)(?: please| now)?$/, {style:'serious',length:'brief'}],
 [/^(?:be more detailed|detailed answers)(?: please)?$/, {length:'detailed'}],
 ];
 for(const [re,change] of patterns){const match=persistent.match(re);if(!match)continue;if(validStyle(match[1]))return match[1]==='serious'?{style:'serious',length:'brief'}:{style:match[1]};return change;}
 return null;
}
export function responsePolicy(style:unknown,length:unknown):string{
 const s=validStyle(style)?style:'balanced',l=validLength(length)?length:'auto';
 const tone={balanced:'Natural, warm and context-aware; humor is optional, never forced.',serious:'Be serious and direct. No jokes, teasing, flirtation, banter, punchlines or playful framing.',playful:'Light, friendly humor is welcome when appropriate; never sacrifice accuracy or joke about serious situations.',professional:'Use respectful, clear, work-appropriate language; no banter or flirtation.',supportive:'Be patient, warm and practical without forced humor.',flirty:'Use warm, playful compliments and light flirtatious banter when invited. Keep it non-graphic, respectful and natural; stop immediately when asked.',bold:'When invited, use confident teasing, cheeky double meanings and somewhat more suggestive but non-graphic banter. Avoid explicit sexual descriptions, pressure, or pretending to be a human partner. Switch to direct factual answers when the topic or user calls for it.'}[s];
 const size={auto:'Match detail to the question; lead with the answer.',brief:'Give the answer first, normally one or two concise sentences. Include essential safety or accuracy context only; do not add filler.',detailed:'Provide useful explanation and steps when relevant, without filler.'}[l];
 return 'CURRENT USER RESPONSE PREFERENCE (overrides personality defaults, not safety or task requirements): '+tone+' '+size+' Explicit current instructions override earlier conversation tone. For serious work, health, safety, distress or urgent factual questions, drop flirtation and humor regardless of the saved style. Honor a direct request for a different tone or detail immediately; for ongoing changes use the response_style action. For a one-question request, change only that answer, not the saved preference. Do not announce a saved change unless the action succeeds.';
}
export function styleConfirmation(change:StyleChange):string{
 const wording={balanced:'Back to normal.',serious:'Understood. Straight answers.',playful:'Okay, let’s have some fun.',professional:'Understood. I’ll keep it professional.',supportive:'Of course. I’ll keep it supportive.',flirty:'A little flirting it is.',bold:'A little bolder, understood.'};
 return [change.style?wording[change.style]:'',change.length&&!(change.style==='serious'&&change.length==='brief')?({auto:'I’ll adjust the detail as needed.',brief:'I’ll keep it short.',detailed:'I’ll explain in more detail.'}[change.length]):''].filter(Boolean).join(' ');
}

/** Separate a leading explicit tone instruction from a substantive request.
 * Only split clearly delimited commands, never quoted or embedded speech. */
export function splitStyleRequest(input:string):{change:StyleChange;request:string}|null{
 const text=input.trim();
 if(!text||text.length>2000||/["“”]/.test(text))return null;
 const match=text.match(/^(.+?)(?:\s*,\s*|\s*;\s*|\s*\.\s+|\s+and\s+)(\S[\s\S]*)$/i);
 if(!match)return null;
 // A greeting or introductory "okay" can contain a delimiter; inspect subsequent boundaries too.
 const boundaries=Array.from(text.matchAll(/\s*,\s*|\s*;\s*|\s*\.\s+|\s+and\s+/gi));
 for(const b of boundaries){
   const i=b.index??0,change=parseStyleChange(text.slice(0,i));
   const request=text.slice(i+b[0].length).trim();
   if(change&&request&&/^(?:tell|explain|show|find|check|give|what|why|how|when|where|who|which|can|could|would|do|is|are|help|read|play|list|calculate|summarize|answer|look|search|compare|write|draft|create|make|review)\b/i.test(request))return {change,request};
 }
 return null;
}

/** Delivery affects prosody, not voice identity, accent, consent, or factual content. */
export function personalityDelivery(style:unknown):string{
 const s=validStyle(style)?style:'balanced';
 return {
 balanced:'Use natural, conversational inflection and pauses.',
 serious:'Use a composed, matter-of-fact delivery, measured pace, and no teasing, exaggerated excitement or laughter.',
 playful:'Use lively, relaxed inflection and a light smile when appropriate; avoid forced laughter.',
 professional:'Use clear, composed, confident articulation and an even pace.',
 supportive:'Use patient, gentle, reassuring inflection without sounding theatrical.',
 flirty:'Use warm, confident, lightly teasing inflection when invited, without exaggerated performance.',
 bold:'Use confident, cheeky, non-graphic delivery when invited, without sexualized sound effects or exaggerated performance.'
 }[s]+' For serious factual, health, safety, urgent or workplace material, use clear neutral delivery regardless of the preference.';
}

/** Explicitly temporary instructions are never persisted. A follow-up request
 * for more detail must produce an answer, not a settings confirmation. */
export function temporaryStyle(input:string):StyleChange|null{
 const t=input.trim().toLowerCase().replace(/[’]/g,"'");
 if(!t||/["“”]/.test(t)||/\b(?:always|from now on|going forward|until i say otherwise)\b/.test(t))return null;
 if(/^(?:please[, ]+)?(?:tell me more|give me more detail|go into more detail|explain (?:that )?in (?:more )?detail)[.!?]*$/.test(t))return {length:'detailed'};
 if(/\b(?:this (?:answer|question|time)|answer to this|for (?:this|the next) (?:answer|question)|just this once)\b/.test(t)){
   if(/\b(?:brief|short|concise|quick)\b/.test(t))return {length:'brief'};
   if(/\b(?:detailed|detail|thorough)\b/.test(t))return {length:'detailed'};
   if(/\b(?:serious|direct|straight)\b/.test(t))return {style:'serious'};
   if(/\bprofessional\b/.test(t))return {style:'professional'};
 }
 return null;
}
export function effectiveStyle(saved:{responseStyle:ResponseStyle;responseLength:ResponseLength},change:StyleChange|null|undefined){
 return {style:change?.style??saved.responseStyle,length:change?.length??saved.responseLength};
}
