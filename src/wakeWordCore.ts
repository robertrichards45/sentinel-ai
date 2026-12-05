/** iOS AVAudioSessionErrorCodeCannotInterruptOthers (fourcc "!int"). */
export const CANNOT_INTERRUPT_OTHERS = 560557684;

/** True when iOS refused to activate a microphone session from the background. */
export function cannotInterruptOthers(error: unknown): boolean {
  const e = error as { error?: unknown; code?: unknown; message?: unknown } | null;
  const text = `${e?.code ?? ''} ${e?.message ?? ''}`;
  return e?.error === 'audio-capture' && (text.includes(String(CANNOT_INTERRUPT_OTHERS)) || /cannot\s*interrupt/i.test(text));
}
