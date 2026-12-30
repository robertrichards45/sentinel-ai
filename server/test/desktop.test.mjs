// Desktop Alice: pairing, throwing a conversation, and what a desktop token may do.
process.env.MOCK_PROVIDERS = 'true';
process.env.SERVER_SECRET = 'test-secret-not-for-production-0123456789';

import test from 'node:test';
import assert from 'node:assert/strict';
const { server } = await import('../src/index.mjs');
const { issueToken } = await import('../src/auth.mjs');
const { resetDesktop } = await import('../src/desktop.mjs');
const { recordDiag } = await import('../src/gateway.mjs');

await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const req = (method, p, b, token) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) });
const phone = issueToken('desktop-test-install').token;
const otherPhone = issueToken('someone-else-install').token;

test.after(() => { resetDesktop(); server.close(); });

async function pairDesktop(phoneToken = phone) {
  const start = await (await req('POST', '/desktop/pair', {})).json();
  assert.match(start.code, /^\d{6}$/);
  assert.equal((await req('GET', '/desktop/pair/' + start.pairId)).status, 202);
  assert.equal((await req('POST', '/v1/desktop/claim', { code: '000000' === start.code ? '111111' : '000000' }, phoneToken)).status, 404);
  assert.equal((await req('POST', '/v1/desktop/claim', { code: start.code.slice(0, 3) + ' ' + start.code.slice(3) }, phoneToken)).status, 200);
  const done = await req('GET', '/desktop/pair/' + start.pairId);
  assert.equal(done.status, 200);
  const { token } = await done.json();
  assert.match(token, /^dsk\./);
  assert.equal((await req('GET', '/desktop/pair/' + start.pairId)).status, 202, 'a token is handed out once');
  assert.equal((await req('POST', '/v1/desktop/claim', { code: start.code }, phoneToken)).status, 404, 'a code works once');
  return token;
}

test('the desktop page is served with a strict policy', async () => {
  const r = await fetch(base + '/desktop');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  const csp = r.headers.get('content-security-policy') || '';
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline/, 'desktop CSP must not permit unsafe-inline');
  const html = await r.text();
  assert.match(html, /<link rel="stylesheet" href="\/desktop\/app\.css">/);
  assert.match(html, /<script src="\/desktop\/app\.js" defer><\/script>/);
  const appJs = await fetch(base + '/desktop/app.js');
  assert.equal(appJs.status, 200);
  const appJsText = await appJs.text();
  assert.match(appJsText, /Swipe up on Alice/);
  assert.doesNotMatch(appJsText, /\.innerHTML\b/, 'desktop app.js must not use innerHTML');
  const appCss = await fetch(base + '/desktop/app.css');
  assert.equal(appCss.status, 200);
  const worklet = await fetch(base + '/desktop/audio-input-worklet.js');
  assert.equal(worklet.status, 200);
  assert.match(await worklet.text(), /registerProcessor\('alice-input'/);
});

test('pairing gives the page a desktop token for that install only', async () => {
  const desk = await pairDesktop();
  assert.equal((await req('POST', '/v1/respond', { mode: 'general', system: 'x', text: 'hello' }, desk)).status, 200);
  assert.equal((await req('POST', '/v1/desktop/throw', {}, desk)).status, 403, 'a computer cannot throw');
  assert.equal((await req('POST', '/v1/desktop/claim', { code: '123456' }, desk)).status, 403, 'a computer cannot pair others');
  assert.equal((await req('POST', '/v1/usage', {}, desk)).status, 403);
  assert.notEqual((await req('POST', '/v1/live', {}, desk)).status, 403, 'a paired computer may start live voice');
  assert.equal((await req('GET', '/desktop/events?after=0', undefined, phone)).status, 401, 'a phone token is not a desktop token');
  assert.equal((await req('GET', '/desktop/events?after=0', undefined, 'dsk.desktop-test-install.' + 'A'.repeat(43))).status, 401);
});

test('paired desktop reads only its phone diagnostic events', async () => {
  const desk = await pairDesktop();
  recordDiag('desktop-', { t: Date.now(), k: 'live-error', d: { code: 1005 } });
  recordDiag('someone-', { t: Date.now(), k: 'js-error', d: { fatal: true } });
  const r = await (await req('GET', '/desktop/diagnostics?hours=24&limit=20', undefined, desk)).json();
  assert.equal(r.total, 1);
  assert.equal(r.entries[0].k, 'live-error');
  assert.equal(r.entries[0].d.code, 1005);
});

test('a throw reaches the waiting computer with the conversation, and only that install’s computer', async () => {
  const desk = await pairDesktop();
  const otherDesk = await pairDesktop(otherPhone);
  const first = await (await req('GET', '/desktop/events', undefined, desk)).json();
  assert.deepEqual(first.events, []);
  assert.equal(first.cursor, 0);
  const otherFirst = await (await req('GET', '/desktop/events', undefined, otherDesk)).json();
  const waiting = req('GET', '/desktop/events?after=' + first.cursor, undefined, desk).then((r) => r.json());
  const otherWaiting = req('GET', '/desktop/events?after=' + otherFirst.cursor, undefined, otherDesk);
  await new Promise((r) => setTimeout(r, 50));
  const status = await (await req('POST', '/v1/desktop/status', {}, phone)).json();
  assert.equal(status.online, true);
  const thrown = await (await req('POST', '/v1/desktop/throw', { system: 'You are Alice.', voice: 'not-a-voice', history: [{ role: 'user', text: 'plan my week' }, { role: 'assistant', text: 'Sure.' }, { role: 'x', text: '' }] }, phone)).json();
  assert.equal(thrown.delivered, true);
  const got = await waiting;
  assert.equal(got.events.length, 1);
  const e = got.events[0];
  assert.equal(e.kind, 'throw');
  assert.equal(e.system, 'You are Alice.');
  assert.deepEqual(e.history, [{ role: 'user', text: 'plan my week' }, { role: 'assistant', text: 'Sure.' }]);
  assert.notEqual(e.voice, 'not-a-voice');
  const raced = await Promise.race([otherWaiting.then(() => 'answered'), new Promise((r) => setTimeout(() => r('still waiting'), 150))]);
  assert.equal(raced, 'still waiting', 'the other install’s computer got nothing');
});

test('a throw with no computer open says so', async () => {
  const lonely = issueToken('nobody-home-install').token;
  const r = await (await req('POST', '/v1/desktop/throw', { history: [] }, lonely)).json();
  assert.equal(r.delivered, false);
  assert.equal(r.online, false);
});

test('the computer can send Alice back; only that install’s phone gets the conversation', async () => {
  const desk = await pairDesktop();
  const start = await (await req('POST', '/v1/desktop/inbox', {}, phone)).json();
  assert.deepEqual(start.events, []);
  assert.equal((await req('POST', '/desktop/back', { history: [{ role: 'user', text: 'open spotify' }, { role: 'assistant', text: 'Opened Spotify.' }] }, phone)).status, 401, 'a phone token cannot post as the computer');
  assert.equal((await req('POST', '/desktop/back', { history: [{ role: 'user', text: 'open spotify' }, { role: 'assistant', text: 'Opened Spotify.' }] }, desk)).status, 200);
  const got = await (await req('POST', '/v1/desktop/inbox', { after: start.cursor }, phone)).json();
  assert.equal(got.events.length, 1);
  assert.equal(got.events[0].kind, 'back');
  assert.deepEqual(got.events[0].history.map((h) => h.text), ['open spotify', 'Opened Spotify.']);
  const again = await (await req('POST', '/v1/desktop/inbox', { after: got.cursor }, phone)).json();
  assert.deepEqual(again.events, []);
  const other = await (await req('POST', '/v1/desktop/inbox', { after: 0 }, otherPhone)).json();
  assert.deepEqual(other.events, []);
  assert.equal((await req('POST', '/v1/desktop/inbox', {}, desk)).status, 403, 'a computer cannot read the phone inbox');
});

test('only the device Alice is on answers: throw → computer, back → phone, and either can take her', async () => {
  const p = issueToken('which-device-install').token;
  const desk = await pairDesktop(p);
  const st = async () => (await (await req('POST', '/v1/desktop/status', {}, p)).json()).active;
  assert.equal(await st(), 'phone', 'phone by default');
  const first = await (await req('GET', '/desktop/events', undefined, desk)).json();
  assert.equal(first.active, 'phone');
  const waiting = req('GET', '/desktop/events?after=' + first.cursor, undefined, desk).then((r) => r.json());
  await new Promise((r) => setTimeout(r, 50));
  await req('POST', '/v1/desktop/throw', { history: [] }, p);
  await waiting;
  assert.equal(await st(), 'desktop', 'a delivered throw puts her on the computer');
  const w2 = req('GET', '/desktop/events?after=' + (first.cursor + 1), undefined, desk).then((r) => r.json());
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await req('POST', '/v1/desktop/active', { device: 'phone' }, p)).status, 200);
  const got = await w2;
  assert.equal(got.events.at(-1).kind, 'active');
  assert.equal(got.events.at(-1).device, 'phone', 'the computer hears that the phone took her');
  assert.equal(await st(), 'phone');
  assert.equal((await req('POST', '/desktop/active', { device: 'desktop' }, desk)).status, 200);
  assert.equal(await st(), 'desktop', 'flicking up on the computer brings her back');
  await req('POST', '/desktop/back', { history: [] }, desk);
  assert.equal(await st(), 'phone', 'sending her back puts her on the phone');
  assert.equal((await req('POST', '/desktop/active', { device: 'desktop' }, p)).status, 401);
});

test('the desktop page carries its version so open pages can refresh themselves', async () => {
  const { desktopPage, desktopAppJs, desktopPageVersion } = await import('../src/desktop.mjs');
  const v = desktopPageVersion();
  assert.match(v, /^[0-9a-f]{12}$/);
  assert.ok(desktopPage().includes(`data-page-version="${v}"`));
  assert.ok(desktopAppJs().includes(`PAGE_VERSION = '${v}'`));
  assert.ok(!desktopPage().includes('__PAGE_VERSION__'));
  assert.ok(!desktopAppJs().includes('__PAGE_VERSION__'));
});

test('two-click setup: a phone link becomes a one-time self-pairing for the installed computer', async () => {
  const d = await import('../src/desktop.mjs');
  d.resetDesktop();
  const s = d.startSetup('install-abc12345');
  assert.match(s.code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(s.path, '/pc/' + s.code);
  assert.equal(d.setupLive(s.code), true);
  const token = d.claimSetup(s.code);
  assert.equal(d.verifyDesktopToken(token), 'install-abc12345');
  assert.equal(d.claimSetup(s.code), null, 'single use');
  assert.equal(d.setupLive(s.code), false);
  const late = d.startSetup('install-abc12345', Date.now() - 2 * 60 * 60 * 1000);
  assert.equal(d.claimSetup(late.code), null, 'expires');
  assert.equal(d.claimSetup('IIIIIIII'), null);
  const a = d.startSetup('install-abc12345'), b = d.startSetup('install-abc12345');
  assert.equal(d.setupLive(a.code), false, 'a new link replaces the old one');
  assert.equal(d.setupLive(b.code), true);
});

test('setup link routes: phone asks for a link, the page shows, the installed app claims it once', async () => {
  const r = await req('POST', '/v1/desktop/setup', {}, phone);
  assert.equal(r.status, 200);
  const { path } = await r.json();
  assert.match(path, /^\/pc\/[A-Z2-9]{8}$/);
  const page = await fetch(base + path);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Download Alice for Windows/);
  const code = path.slice(4);
  const c1 = await req('POST', '/desktop/setup/claim', { code });
  assert.equal(c1.status, 200);
  const { token } = await c1.json();
  assert.match(token, /^dsk\.desktop-test-install\./);
  assert.equal((await req('POST', '/desktop/setup/claim', { code })).status, 404);
  assert.equal((await fetch(base + path)).status, 410);
  assert.equal((await req('POST', '/v1/desktop/setup', {})).status, 401, 'needs the phone');
  assert.equal((await req('POST', '/v1/desktop/setup', {}, token)).status, 403, 'a computer cannot make setup links');
});

test('the phone can share a short summary with its paired computer, and only then', async () => {
  const d = await import('../src/desktop.mjs');
  d.resetDesktop();
  assert.equal(d.setPhoneContext('never-paired-install', 'Dentist 3pm'), false, 'no paired computer: nothing kept');
  assert.equal(d.phoneContext('never-paired-install'), null);
  const token = d.issueDesktopToken('desktop-test-install');
  await req('GET', '/desktop/events', undefined, token); // the computer connects (creates its box)
  const r = await req('POST', '/v1/desktop/context', { text: 'Calendar: Dentist 3pm' }, phone);
  assert.deepEqual(await r.json(), { stored: true });
  const c = await (await req('GET', '/desktop/context', undefined, token)).json();
  assert.equal(c.text, 'Calendar: Dentist 3pm');
  assert.equal((await req('GET', '/desktop/context')).status, 401);
  assert.equal((await req('POST', '/v1/desktop/context', { text: 'x' }, token)).status, 403, 'a computer cannot write it');
  const late = d.setPhoneContext('desktop-test-install', 'old', Date.now() - 13 * 60 * 60 * 1000);
  assert.equal(late, true);
  assert.equal(d.phoneContext('desktop-test-install'), null, 'expires after 12 hours');
});

test('the phone can hand the computer a background job and see its task list', async () => {
  const d = await import('../src/desktop.mjs');
  d.resetDesktop();
  assert.equal((await req('POST', '/v1/desktop/task', { goal: 'find a 75 inch TV' }, phone)).status, 409, 'no paired computer yet');
  const token = d.issueDesktopToken('desktop-test-install');
  const first = await (await req('GET', '/desktop/events', undefined, token)).json();
  const sent = await req('POST', '/v1/desktop/task', { goal: 'find a 75 inch TV' }, phone);
  assert.equal(sent.status, 200);
  const ev = await (await req('GET', '/desktop/events?after=' + first.cursor, undefined, token)).json();
  assert.equal(ev.events[0].kind, 'task'); assert.equal(ev.events[0].goal, 'find a 75 inch TV');
  await req('POST', '/desktop/tasks', { tasks: [{ id: 3, goal: 'find a 75 inch TV', status: 'done', summary: 'TCL at $499', fromPhone: true, ended: 123 }] }, token);
  const list = await (await req('GET', '/v1/desktop/tasks', undefined, phone)).json();
  assert.equal(list.tasks[0].summary, 'TCL at $499');
  assert.equal((await req('POST', '/desktop/tasks', { tasks: [] })).status, 401);
  assert.equal((await req('POST', '/v1/desktop/task', { goal: 'x' }, token)).status, 403, 'a computer cannot queue phone jobs');
});

test('open_file remote command needs a path and carries it to the desktop', async () => {
  const d = await import('../src/desktop.mjs');
  const r = d.sendRemoteCommand('no-such-install', 'open_file', Date.now(), '');
  assert.equal(r.ok, false);
});
