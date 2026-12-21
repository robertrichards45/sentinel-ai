/** iOS AVAudioSessionErrorCodeCannotInterruptOthers (fourcc "!int"). */
export const CANNOT_INTERRUPT_OTHERS = 560557684;

/** True when iOS refused to activate a microphone session from the background. */
export function cannotInterruptOthers(error: unknown): boolean {
  const e = error as { error?: unknown; code?: unknown; message?: unknown } | null;
  const text = `${e?.code ?? ''} ${e?.message ?? ''}`;
  return e?.error === 'audio-capture' && (text.includes(String(CANNOT_INTERRUPT_OTHERS)) || /cannot\s*interrupt/i.test(text));
}

/** Activation failures cannot be resolved by hammering the native recorder. */
export function activationBlocked(error:unknown):boolean {
 const e=error as {error?:unknown;code?:unknown;message?:unknown}|null;
 return e?.error==='audio-capture'&&(cannotInterruptOthers(e)||/561017449|2003329396|insufficient.?priority|session activation failed|failed to activate audio session/i.test(String(e.code??'')+' '+String(e.message??'')));
}
export function wakeRecoveryDelay(failures:number):number {
 return Math.min(300000,5000*2**Math.min(6,Math.max(0,failures-1)));
}
/** Background retries after iOS refused the microphone: frequent at first, then at most once a minute. */
export function backgroundRetryDelay(failures:number):number {
 return Math.min(60000,5000*2**Math.min(4,Math.max(0,failures-1)));
}
