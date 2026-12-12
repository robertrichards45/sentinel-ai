/** Pure helpers for crash containment: redaction, boot counting and the diagnostic snapshot. */
export type CrashRecord = { at: number; component: string; message: string };
export type BootState = { boots: number; last: CrashRecord | null };
export const SAFE_START_AFTER = 3;
export const STABLE_AFTER_MS = 30_000;

/** Removes things that could identify the owner or unlock an account. Keeps the shape of the error. */
export function redact(text: string, max = 300): string {
  return String(text ?? '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\bhttps?:\/\/[^\s?#'")]+[^\s'")]*/gi, u => u.split(/[?#]/)[0].replace(/^(https?:\/\/[^/]+).*$/i, '$1/…'))
    .replace(/\b(?:sk|pk|rk|ghp|gho|xox[abp])[-_][\w-]{8,}/gi, '[key]')
    .replace(/\b(?:bearer|token|key|secret|password)\s*[:=]?\s*\S+/gi, m => m.split(/[\s:=]/)[0] + ' [hidden]')
    .replace(/\b[A-Za-z0-9+/_-]{32,}={0,2}/g, '[long value]')
    .replace(/\+?\d[\d ().-]{7,}\d/g, '[number]')
    .replace(/\/(?:var|private|Users|data)\/[^\s'")]+/g, '[path]')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}

/** First component name in a React component stack, so the owner sees which screen failed. */
export function failingComponent(stack: string | null | undefined, fallback = 'App'): string {
  const m = String(stack ?? '').match(/(?:^|\n)\s*(?:in|at)\s+([A-Z][\w$.]*)/);
  return m ? m[1] : fallback;
}

export function checkedBootState(v: unknown): BootState {
  const o = v && typeof v === 'object' ? v as Record<string, unknown> : {};
  const boots = Number.isInteger(o.boots) && (o.boots as number) >= 0 && (o.boots as number) < 1000 ? o.boots as number : 0;
  const l = o.last as Record<string, unknown> | null | undefined;
  const last = l && typeof l === 'object' && typeof l.at === 'number' && typeof l.component === 'string' && typeof l.message === 'string'
    ? { at: l.at, component: redact(l.component, 60), message: redact(l.message) } : null;
  return { boots, last };
}

/** True when Alice has started this many times in a row without staying up long enough to count as stable. */
export const needsSafeStart = (s: BootState) => s.boots >= SAFE_START_AFTER;

export type SnapshotInput = { build: string; runtime: string | null; update: string | null; boots: number; last: CrashRecord | null; now: number };
/** A short text the owner can copy and share. Holds no settings, memory, conversation or keys. */
export function crashSnapshot(i: SnapshotInput): string {
  return [
    'Alice diagnostic',
    `Build: ${i.build}`,
    `Code runtime: ${i.runtime ?? 'unknown'}`,
    `Code update: ${i.update ?? 'built in'}`,
    `Unfinished starts in a row: ${i.boots}`,
    i.last ? `Last failure: ${i.last.component} at ${new Date(i.last.at).toISOString()}` : 'Last failure: none recorded',
    i.last ? `Error: ${redact(i.last.message)}` : '',
    `Taken: ${new Date(i.now).toISOString()}`,
  ].filter(Boolean).join('\n');
}
