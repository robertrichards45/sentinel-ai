// Runs the task manager from the desktop page with a stand-in browser and AI.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const html = readFileSync(new URL('../src/desktop/page.html', import.meta.url), 'utf8');
const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
const a = js.indexOf('  const BG_PROMPT'), b = js.indexOf('  // Find something on the screen and circle it:');
const block = js.slice(a, b);
const log = [], acts = [];
let aiReplies = {};
const ctx = {
  console, setTimeout, clearTimeout, JSON, Math, Date, Promise, String, Number, Array, Object, RegExp, Set, Map,
  localStorage: { _s: {}, getItem(k) { return this._s[k] ?? null; }, setItem(k, v) { this._s[k] = v; } },
  $: () => null, trace: (t) => log.push('trace ' + t), add: (c, t) => log.push(c + ': ' + t), ensureSession: () => ({ history: [] }),
  rt: { ws: null }, rtSend: () => {}, token: '', sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))),
  drive: async (goal, t) => { await new Promise((r) => setTimeout(r, 30)); return t.status === 'running' ? 'Done on screen.' : 'Stopped.'; },
  api: async (_p, o) => { const body = JSON.parse(o.body); const id = /Job: (.*)/.exec(body.text)[1]; const q = aiReplies[id] || []; const r = q.length > 1 ? q.shift() : q[0]; await new Promise((res) => setTimeout(res, 15)); return { text: JSON.stringify(r) }; },
  host: { notify: () => {}, act: async (x) => { acts.push(x.type + ':' + (x.session || '')); if (x.type === 'bg_look') return { ok: true, imageBase64: 'img' + Math.random(), url: 'https://x', text: 'controls' }; return { ok: true, text: 'ok' }; } },
};
vm.createContext(ctx);
vm.runInContext(block + '\n;globalThis.T={startTask,describeTasks,findTask,stopTask,pauseTask,resumeTask,updateTask,prioritizeTask,chooseKind,tasks:()=>tasks};', ctx);
test('desktop tasks: queue, two at once, find/pause/resume/update/stop, results announced', async () => {
const T = ctx.T, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const slow = [{ action: { type: 'click', id: 1 } }];
aiReplies = { 'find earbuds under 100': slow, 'check github': slow, 'compare flights': [{ action: { type: 'open', url: 'https://example.com' } }, { action: { type: 'done', summary: 'Cheapest is $120.' } }] };
const ok = (c, m) => assert.ok(c, m);
ok(T.chooseKind('find earbuds under 100') === 'background', 'research defaults to background');
ok(T.chooseKind('rename files in File Explorer') === 'screen', 'desktop app job uses the screen');
T.startTask('find earbuds under 100'); T.startTask('check github'); T.startTask('compare flights');
await wait(20);
const st = () => T.tasks().map((t) => t.id + ':' + t.status).join(' ');
ok(st().startsWith('1:running 2:running 3:queued'), 'two run at once, third waits: ' + st());
ok(T.findTask('the second one').id === 2 && T.findTask('github').id === 2 && T.findTask('3').id === 3, 'finds tasks by order, words and number');
ok(/Got it/.test(T.updateTask('earbuds', 'make it cheaper, under 60')) && T.tasks()[0].notes[0].includes('cheaper'), 'mid-task change recorded');
ok(T.pauseTask('2') === 'Paused task #2.', 'pause');
await wait(30);
ok(T.tasks()[2].status === 'running' || T.tasks()[2].status === 'done', 'queued task starts when a slot frees: ' + st());
ok(T.stopTask('first') === 'Stopped task #1.' && T.tasks()[0].status === 'stopped', 'stop by order');
await wait(200);
ok(T.tasks()[2].status === 'done' && /\$120/.test(T.tasks()[2].summary), 'background task finishes with a summary: ' + T.tasks()[2].summary);
ok(log.some((l) => /Task #3 .*\$120/.test(l)), 'result announced');
ok(/Continuing task #2/.test(T.resumeTask('2')), 'resume');
ok(acts.some((x) => x === 'bg_close:task1'), 'stopped task closes its own background page');
ok(/Current tasks|Recently finished/.test(T.describeTasks()), 'describe for "what are you working on"');
T.stopTask('all'); await wait(20);
ok(T.tasks().every((t) => ['stopped', 'done', 'failed'].includes(t.status)), 'stop all: ' + st());

});
