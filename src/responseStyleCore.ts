export const responseStyles=['balanced','serious','playful','professional','supportive','flirty','bold'] as const;
export type ResponseStyle=typeof responseStyles[number];
export const responseLengths=['auto','brief','detailed'] as const;
export type ResponseLength=typeof responseLengths[number];
export const validStyle=(v:unknown):v is ResponseStyle=>responseStyles.includes(v as ResponseStyle);
export const validLength=(v:unknown):v is ResponseLength=>responseLengths.includes(v as ResponseLength);
export type StyleChange={style?:ResponseStyle;length?:ResponseLength};
export function parseStyleChange(input:string):StyleChange|null{
 const t=input.toLowerCase().replace(/[’]/g,"'").trim().replace(/^(?:(?:hey )?alice[, ]+|(?:ok(?:ay)?|alright)[, ]+|please )+/,'').replace(/[.!?]+$/,'').trim();
 const patterns:[RegExp,StyleChange][]=[
 [/^(?:let's be|be|act|talk|speak|respond)(?: a little| a bit)?(?: more)? flirty(?: now| please)?$|^flirty mode$|^flirt with me$/, {style:'flirty'}],
 [/^(?:let's be|be|act|talk|speak|respond)(?: a little| a bit)?(?: more)? (?:bold|suggestive|cheeky|explicit)(?: now| please)?$|^(?:bold|suggestive) mode$/, {style:'bold'}],
 [/^(?:let's be|be|act|talk|speak|respond|answer)(?: a little| a bit)?(?: more)? serious(?: now| please)?$|^(?:serious mode|stop joking|no (?:more )?jokes|cut the jokes)(?: now| please)?$/, {style:'serious',length:'brief'}],
 [/^(?:let's be|be|act|talk|speak|respond|answer)(?: a little| a bit)?(?: more)? playful(?: now| please)?$|^(?:playful mode|let's joke around|you can joke again)$/, {style:'playful'}],
 [/^(?:be|let's be|act|respond)(?: more)? professional$|^professional mode$/, {style:'professional'}],
 [/^(?:be|let's be)(?: more)? supportive$|^supportive mode$/, {style:'supportive'}],
 [/^(?:back to normal|normal mode|balanced mode|be yourself)$/, {style:'balanced',length:'auto'}],
 [/^(?:just (?:give me )?(?:the )?straight answers?|give me (?:a )?straight answers?|keep (?:it|your answers) (?:short|brief)|short answers?|be concise|just the facts|no fluff)(?: please| now)?$/, {style:'serious',length:'brief'}],
 [/^(?:give me more detail|be more detailed|detailed answers|explain in detail)(?: please)?$/, {length:'detailed'}],
 ];
 for(const [re,change] of patterns)if(re.test(t))return change;
 return null;
}
export function responsePolicy(style:unknown,length:unknown):string{
 const s=validStyle(style)?style:'balanced',l=validLength(length)?length:'auto';
 const tone={balanced:'Natural, warm and context-aware; humor is optional, never forced.',serious:'Be serious and direct. No jokes, teasing, flirtation, banter, punchlines or playful framing.',playful:'Light, friendly humor is welcome when appropriate; never sacrifice accuracy or joke about serious situations.',professional:'Use respectful, clear, work-appropriate language; no banter or flirtation.',supportive:'Be patient, warm and practical without forced humor.',flirty:'Use warm, playful compliments and light flirtatious banter when invited. Keep it non-graphic, respectful and natural; stop immediately when asked.',bold:'When invited, use confident teasing, cheeky double meanings and somewhat more suggestive but non-graphic banter. Avoid explicit sexual descriptions, pressure, or pretending to be a human partner. Switch to direct factual answers when the topic or user calls for it.'}[s];
 const size={auto:'Match detail to the question; lead with the answer.',brief:'Give the answer first, normally one or two concise sentences. Include essential safety or accuracy context only; do not add filler.',detailed:'Provide useful explanation and steps when relevant, without filler.'}[l];
 return 'CURRENT USER RESPONSE PREFERENCE (overrides personality defaults, not safety or task requirements): '+tone+' '+size+' Honor a direct request for a different tone or detail immediately; for ongoing changes use the response_style action. Do not announce a saved change unless the action succeeds.';
}
export function styleConfirmation(change:StyleChange):string{
 return [change.style?'Tone: '+change.style+'.':'',change.length?'Answer length: '+change.length+'.':''].filter(Boolean).join(' ');
}
