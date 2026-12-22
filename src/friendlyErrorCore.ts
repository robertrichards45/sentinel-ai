/** What the user reads when something goes wrong: plain English, no codes. The exact text still goes to the diary/log.
 *  Returns null for hiccups Alice recovers from by herself (show nothing). Same wording as desktop Alice. */
export function friendlyError(raw: unknown): string | null {
  const x = String((raw as any)?.message ?? raw ?? '').trim();
  if (!x) return null;
  if (/already has an active response|response_cancel_not_active|conversation_already/i.test(x)) return null;
  if (/failed to fetch|network ?error|network request failed|ECONN|ENOTFOUND|ETIMEDOUT|internet connection appears to be offline/i.test(x)) return "I can't reach the internet right now. Check your connection and try again.";
  if (/\b(401|unauthori[sz]ed|invalid token|expired token|not paired)\b/i.test(x)) return 'I need to sign back in to my server. Close and reopen Alice, then try again.';
  if (/\b(429|rate limit|quota|too many requests)\b/i.test(x)) return "I'm being asked too much at once. Give me a few seconds.";
  if (/\b5\d\d\b|internal server error|bad gateway|service unavailable|gateway timeout/i.test(x)) return 'My server is busy. Try again in a moment.';
  if (/timed? ?out|took too long|abort/i.test(x)) return 'That took too long. Try again, or ask in a simpler way.';
  if (/permission|not authori[sz]ed to|denied/i.test(x)) return x.length <= 140 ? x : 'I need a permission for that. Open Settings → Alice to allow it.';
  return x.length > 140 ? x.slice(0, 137).replace(/\s+\S*$/, '') + '…' : x;
}
