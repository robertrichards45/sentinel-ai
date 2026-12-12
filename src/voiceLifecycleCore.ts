/** A generation token invalidates delayed work without waiting for native callbacks. */
export class VoiceGeneration {
  private value=0;
  begin(){return ++this.value;}
  invalidate(){this.value++;}
  current(token:number){return token===this.value;}
}
export function canWake(s:{enabled:boolean;running:boolean;busy:boolean;pending:boolean;deep:boolean;elapsed:number}){
  return s.enabled&&s.running&&!s.busy&&!s.pending&&!s.deep&&s.elapsed>=4000;
}
/** A bounded wait: callers must stop their session rather than reopen a mic on timeout. */
export const canFollowUp=(current:boolean,busy:boolean,elapsed:number,max=30000)=>current&&!busy&&elapsed<max;

export function voiceStopMode(text: string): 'conversation' | 'microphone' | null {
  const command = text.toLowerCase().replace(/[’]/g, "'").replace(/[,.!?]+/g, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:hey|hay) )?alice\s+/, '').replace(/^please\s+/, '')
    .replace(/\s+(?:alice|please)$/, '');
  if (/^(go to sleep|pause (?:the )?wake word|pause hey alice|turn (?:the )?microphone off|turn off (?:the )?microphone)$/.test(command)) return 'microphone';
  if (/^(stop(?: listening(?: to me)?)?|quit listening|be quiet|that'?s all(?: for now)?|good ?bye|bye|you can stop|stop the conversation|end the conversation)$/.test(command)) return 'conversation';
  return null;
}
