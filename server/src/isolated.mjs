/** The isolated route never forwards client-supplied history, instructions, documents or images. */
export const ISOLATED_PROMPT='You are Alice in an isolated, single-turn advisory conversation. Answer only the current request. No saved personal context, history, contacts, shortcuts, files or connected services are available. Do not propose or claim tool actions, access to accounts, saved information, or completion of external tasks. Reply with plain text only.';
export function isolatedInput(body){
 if(body.file!==undefined||body.imageBase64!==undefined||body.photos!==undefined)throw Object.assign(Error('Attachments and images are disabled in isolated conversation.'),{status:400});
 return {system:ISOLATED_PROMPT,history:[],text:typeof body.text==='string'?body.text:'',audio:body.audio,mode:'isolated'};
}
