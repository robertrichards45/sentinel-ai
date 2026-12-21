// Turns Alice's automatic diagnostics into repair reports: when the same problem event repeats (3 times in a day on
// one install, or any fatal crash), it files one report per problem per day. Claude's fix loop and Alice's own
// repair workflow then handle it like a spoken report. Only event names and numbers are used — never text.
const PROBLEMS = { 'js-error': 'the app hit a code error', 'ai-error': 'answers failed', 'live-error': 'live conversation failed', 'tool-loop': 'Alice got stuck repeating a tool', 'stream-no-reply': 'a reply never arrived', 'glasses-turn-error': 'a glasses turn failed', 'learn-error': 'memory learning failed', 'settings-recovered': 'settings had to be recovered', 'repair-outcome': 'a self-repair did not work' };

export function createAutoReports(reports, { threshold = 3, now = () => Date.now() } = {}) {
  const counts = new Map(); // `${day}|${install}|${kind}` -> { n, codes:Set, filed }
  return function observe(installId, event) {
    if (!event || !PROBLEMS[event.k]) return null;
    if (event.k === 'repair-outcome' && event.d?.status !== 2) return null;
    const day = new Date(now()).toISOString().slice(0, 10);
    for (const key of counts.keys()) if (!key.startsWith(day)) counts.delete(key);
    const key = `${day}|${installId}|${event.k}`;
    const c = counts.get(key) ?? { n: 0, codes: new Set(), filed: false };
    c.n++; if (typeof event.d?.code === 'number') c.codes.add(event.d.code);
    counts.set(key, c);
    if (c.filed || (c.n < threshold && !(event.k === 'js-error' && event.d?.fatal === true))) return null;
    c.filed = true;
    return reports.add({ kind: 'problem', source: 'auto', area: event.k, text: `Automatic diagnostics: ${PROBLEMS[event.k]} (${event.k}) ${c.n} time${c.n > 1 ? 's' : ''} today${c.codes.size ? `, codes ${[...c.codes].slice(0, 5).join(', ')}` : ''}${event.d?.fatal ? ', fatal' : ''}. Find the cause from the code and the diagnostic events around it.` });
  };
}
