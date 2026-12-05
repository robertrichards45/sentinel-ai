/**
 * Show Alice's frames: the newest picture from the phone camera, and a sharp close-up on request.
 * LiveCamera keeps `latest` fresh (about once a second); live.ts sends the freshest frame to the AI right
 * when you start talking (OpenAI) or streams them (Gemini). "Read this" / "look closer" takes a sharper
 * picture on the spot.
 */
export type Frame = { b64: string; at: number; width?: number; height?: number; quality: number };

let latest: Frame | null = null;
let sharpFn: (() => Promise<Frame | null>) | null = null;
export const FRESH_MS = 2500;

export const setLatestFrame = (f: Frame) => { latest = f; };
export const latestFrame = (maxAgeMs = FRESH_MS) => (latest && Date.now() - latest.at <= maxAgeMs ? latest : null);
export const clearFrames = () => { latest = null; };
/** LiveCamera registers how to take a sharp picture while it's open. */
export const registerSharp = (fn: (() => Promise<Frame | null>) | null) => { sharpFn = fn; };
export const cameraOpen = () => !!sharpFn;
export async function sharpFrame(): Promise<Frame | null> { return sharpFn ? sharpFn() : null; }

/**
 * Pick the picture size: about 2 megapixels, 4:3 if the camera offers it (pages and labels are taller than
 * 16:9), never the full 12+ MP sensor (too slow to send). Pure; unit-tested.
 */
export function choosePictureSize(sizes: string[]): string | undefined {
  const parsed = sizes.map((s) => { const m = s.match(/^(\d+)x(\d+)$/); return m ? { s, w: Math.max(+m[1], +m[2]), h: Math.min(+m[1], +m[2]) } : null; }).filter(Boolean) as { s: string; w: number; h: number }[];
  const fits = parsed.filter((p) => p.w >= 1280 && p.w <= 2600);
  const pick = (arr: typeof parsed) => arr.sort((a, b) => Math.abs(a.w * a.h - 2.4e6) - Math.abs(b.w * b.h - 2.4e6))[0]?.s;
  return pick(fits.filter((p) => Math.abs(p.w / p.h - 4 / 3) < 0.05)) ?? pick(fits) ?? (sizes.includes('High') ? 'High' : sizes.includes('1920x1080') ? '1920x1080' : undefined);
}
