/** System check: every tool Alice's live voice can call, and every action the typed/offline paths can produce,
 *  is validated (intents.ts) and handled (actions.ts); every capability example is reachable. */
import { readFileSync } from 'fs';
const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const live = src('live.ts'), intents = src('intents.ts'), actions = src('actions.ts'), offline = src('offlineCore.ts');
const tools = [...live.matchAll(/\{\s*name:\s*'([a-z_0-9]+)'/g)].map((m) => m[1]);
const iCases = new Set([...intents.matchAll(/case '([a-z_0-9]+)'/g)].map((m) => m[1]));
const aCases = new Set([...actions.matchAll(/case '([a-z_0-9]+)'/g)].map((m) => m[1]));
const offTypes = [...offline.matchAll(/type:\s*'([a-z_0-9]+)'/g)].map((m) => m[1]);
const schema = [...intents.matchAll(/\{"type":"([a-z_0-9]+)"/g)].map((m) => m[1]);
let fails = 0;
const check = (name: string, ok: boolean, got?: unknown) => { if (!ok) { fails++; console.log('FAIL', name, got ?? ''); } else console.log('PASS', name); };
check(`${tools.length} live tools all validated`, tools.every((t) => iCases.has(t)), tools.filter((t) => !iCases.has(t)));
check('live tools all handled', tools.every((t) => aCases.has(t)), tools.filter((t) => !aCases.has(t)));
check('offline commands all handled', offTypes.every((t) => aCases.has(t)), offTypes.filter((t) => !aCases.has(t)));
check(`typed-chat schema (${new Set(schema).size} actions) all handled`, schema.every((t) => aCases.has(t)), schema.filter((t) => !aCases.has(t)));
check('new Watchtower tools included', ['watch_draft','watch_review'].every(t=>tools.includes(t)), tools);
check('no duplicate live tool names', new Set(tools).size === tools.length, tools.filter((t, i) => tools.indexOf(t) !== i));
const home=src('screens/Home.tsx'),assist=src('screens/Assist.tsx');
check('home voice action requests listening',home.includes("go('assist');requestListen();")&&assist.includes('onListenRequest('));
check('home quick prompts use existing ask listener',home.includes("go('assist');requestAsk(text);")&&assist.includes('onAsk('));
check('home retains daily productivity and monitoring', ['TodayCard','CommandCenterCard','AssignmentCard','WatchtowerCard','PageWatchCard','CouncilCard'].every(name=>home.includes('<'+name)));
const today = src('screens/TodayCard.tsx');
check('Home calendar uses the current Expo API', today.includes('Calendar.listEvents(') && !/Calendar\.(getEventsAsync|getCalendarPermissionsAsync|requestCalendarPermissionsAsync)\(/.test(today));
check('conversation composer stays present with guarded send',assist.includes('onSubmitEditing={submitText}')&&assist.includes('disabled={!canSend}')&&assist.includes('accessibilityLabel="Send message"'));
check('conversation voice state always has a readable label',assist.includes('accessibilityLiveRegion="polite"')&&assist.includes('{status}'));
check('visual mode retains camera tools',assist.includes('toolsOpen||!!attached||look||mode.wantsImage'));
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exitCode = fails ? 1 : 0;
