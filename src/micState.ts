/**
 * Is Alice using a microphone right now (phone mic, or the glasses' mic through the iPhone when they are
 * connected as headphones)? While she is, the glasses raise their "busy" flag for the MIC, not the camera,
 * so the camera warning and the "Recording video" announcement must stay quiet.
 */
let phoneMic = false;
let lastOff = 0;
export const setPhoneMic = (on: boolean) => { if (phoneMic && !on) lastOff = Date.now(); phoneMic = on; };
/** True while Alice listens, and for 3 s after (the glasses lower their flag a little late). */
export const appMicBusy = () => phoneMic || Date.now() - lastOff < 3000;
/** Is some part of Alice recording right now (no 3 s tail)? */
export const phoneMicOn = () => phoneMic;

/**
 * Microphone hand-off between "Hey Alice" and the conversation, with no gap. iOS lets a background app
 * keep its microphone running, but refuses to START it from the background once it has been idle
 * (error 560557684 / '!int' in the diary, 2026-12-05). So in the background the wake word keeps listening
 * until the conversation's microphone is about to open, and takes the microphone back the moment the
 * conversation's microphone closes.
 */
type Handoff = { release: () => Promise<void>; takeBack: () => void };
let handoff: Handoff | null = null;
export const setMicHandoff = (h: Handoff) => { handoff = h; };
export const releaseWakeMic = () => (handoff ? handoff.release() : Promise.resolve());
export const returnMicToWake = () => { try { handoff?.takeBack(); } catch {} };

/** Set by glassesVoice: lets the camera warning know a glasses conversation is running. */
let sessionCheck: () => boolean = () => false;
export const setSessionCheck = (fn: () => boolean) => { sessionCheck = fn; };
/** Busy flag means "microphone", not "camera", while either of these is true. */
export const micExplainsBusy = () => appMicBusy() || sessionCheck() || Date.now() - lastSession < 5000;
let lastSession = 0;
setInterval(() => { if (sessionCheck()) lastSession = Date.now(); }, 500);
