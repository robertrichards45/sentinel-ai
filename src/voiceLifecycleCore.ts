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
