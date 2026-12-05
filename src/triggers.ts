/**
 * Ways to start Alice without touching the screen:
 *  - alice://talk link (Siri: "Hey Siri, Alice" shortcut, Action Button, Back Tap)
 *  - the glasses' button (EXPERIMENTAL until its Bluetooth command is captured)
 * A request made before the Talk screen is mounted is kept and delivered when it mounts.
 */
type Fn = () => void;
let listener: Fn | null = null;
let pending = false;

export function requestListen() {
  if (listener) listener(); else pending = true;
}
export function onListenRequest(fn: Fn) {
  listener = fn;
  if (pending) { pending = false; setTimeout(fn, 300); }
  return () => { if (listener === fn) listener = null; };
}
export const isTalkLink = (url?: string | null) => !!url && /^alice:\/\/(talk|listen)/i.test(url);
/** alice://read?url=… / alice://read?text=… (a share-sheet Shortcut) and alice://recap. */
export function parseAliceLink(url?: string | null): { kind: 'read'; url?: string; text?: string } | { kind: 'recap' } | null {
  if (!url) return null;
  const m = url.match(/^alice:\/\/(read|recap)\b\??(.*)$/i);
  if (!m) return null;
  if (m[1].toLowerCase() === 'recap') return { kind: 'recap' };
  const q = new URLSearchParams(m[2]);
  let u = q.get('url') ?? undefined, t = q.get('text') ?? undefined;
  if (u && !/^https?:\/\//i.test(u)) { t = t ?? u; u = undefined; } // shared text arrives in url=
  return { kind: 'read', ...(u ? { url: u } : {}), ...(t ? { text: t } : {}) };
}

/** "Hey Alice" heard: the app opens the Talk screen and starts listening. */
let wakeHandler: Fn | null = null;
export const onWake = (fn: Fn) => { wakeHandler = fn; return () => { if (wakeHandler === fn) wakeHandler = null; }; };
export const wake = () => { if (wakeHandler) wakeHandler(); else requestListen(); };

/** Open / close the live camera view ("Show Alice"), e.g. when you ask "what am I looking at?". */
type LookFn = (on: boolean) => void;
let lookHandler: LookFn | null = null;
let pendingLook: boolean | null = null;
export const onLook = (fn: LookFn) => {
  lookHandler = fn;
  if (pendingLook !== null) { const v = pendingLook; pendingLook = null; setTimeout(() => fn(v), 300); }
  return () => { if (lookHandler === fn) lookHandler = null; };
};
export const setLook = (on: boolean) => {
  if (lookHandler) lookHandler(on);
  else { pendingLook = on; if (on && wakeHandler) wakeHandler(); } // opens the Talk screen, which shows the camera
};

/** Open the 'What Alice can do' tour (Settings button). */
let tourFn: (() => void) | null = null;
export const onTour = (fn: () => void) => { tourFn = fn; return () => { if (tourFn === fn) tourFn = null; }; };
export const showTour = () => tourFn?.();

/** Ask Alice something from another screen (Home shortcuts). Delivered when the Talk screen is mounted. */
type AskFn = (text: string) => void;
let askHandler: AskFn | null = null;
let pendingAsk: string | null = null;
export const onAsk = (fn: AskFn) => {
  askHandler = fn;
  if (pendingAsk) { const t = pendingAsk; pendingAsk = null; setTimeout(() => fn(t), 300); }
  return () => { if (askHandler === fn) askHandler = null; };
};
export const requestAsk = (text: string) => { if (askHandler) askHandler(text); else pendingAsk = text; };

/** Opens the Scan to Calendar sheet (Action button, widget, Home, or "add this schedule to my calendar"). */
let scanFn: (() => void) | null = null;
let pendingScan = false;
export const onScanRequest = (fn: () => void) => { scanFn = fn; if (pendingScan) { pendingScan = false; setTimeout(fn, 300); } return () => { if (scanFn === fn) scanFn = null; }; };
export const requestScan = () => { if (scanFn) scanFn(); else pendingScan = true; };

// "Look at this photo" (voice): Assist opens the photo library picker and shows the picture to Alice.
let photoFn: (() => void) | null = null;
export const onPhotoRequest = (fn: () => void) => { photoFn = fn; return () => { if (photoFn === fn) photoFn = null; }; };
export const requestPhoto = () => { if (photoFn) { photoFn(); return true; } return false; };
