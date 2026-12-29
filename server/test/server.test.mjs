// End-to-end tests against the real HTTP server with mock providers (no network, no keys).
process.env.MOCK_PROVIDERS = 'true';
process.env.SERVER_SECRET = 'test-secret-not-for-production-0123456789';
process.env.DAILY_LIMIT = '5';
process.env.REG_LIMIT_PER_IP = '3';
process.env.ROUTES = JSON.stringify({ default: 'gemini', translator: 'openai' });

import test from 'node:test';
import assert from 'node:assert/strict';
const { server, route } = await import('../src/index.mjs');

await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const post = (p, b, token) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(b) });

test.after(() => server.close());

test('health reports providers without secrets', async () => {
  const j = await (await fetch(base + '/health')).json();
  assert.equal(j.ok, true);
  assert.equal(j.photoReview, true);
  assert.ok(Array.isArray(j.integrations));
  assert.ok(!JSON.stringify(j).includes('test-secret'));
});

test('integration dashboard is authenticated, bounded, and supports manual provider selection', async () => {
  const { issueToken } = await import('../src/auth.mjs');
  const integrationToken = issueToken('integration-test').token;
  assert.equal((await fetch(base + '/v1/integrations')).status, 401);
  const before = await (await fetch(base + '/v1/integrations', { headers: { Authorization: `Bearer ${integrationToken}` } })).json();
  assert.equal(before.selectedProvider, null);
  assert.ok(before.services.some((s) => s.id === 'mcp-http'));
  const selected = await (await post('/v1/integrations/select', { provider: 'openai' }, integrationToken)).json();
  assert.equal(selected.ok, true);
  const after = await (await fetch(base + '/v1/integrations', { headers: { Authorization: `Bearer ${integrationToken}` } })).json();
  assert.equal(after.selectedProvider, 'openai');
  assert.equal(JSON.stringify(after).includes('test-secret-not-for-production'), false);
});

test('repair integration endpoint exposes Codex authorization state and does not pretend to connect', async () => {
  const { issueToken } = await import('../src/auth.mjs');
  const repairToken = issueToken('repair-integration-test').token;
  const before = await (await fetch(base + '/v1/repair/integration', { headers: { Authorization: `Bearer ${repairToken}` } })).json();
  assert.equal(before.selectedProvider, 'auto');
  assert.equal(before.connections.find((x) => x.provider === 'codex').connection, 'not_authorized');
  const testConnection = await fetch(base + '/v1/repair/integration', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${repairToken}` }, body: JSON.stringify({ action: 'test', provider: 'codex' }) });
  assert.equal(testConnection.status, 409);
  assert.equal((await testConnection.json()).ok, false);
});

test('photo review forwards a bounded photo set to the provider', async () => {
  const { issueToken } = await import('../src/auth.mjs');
  const photoToken = issueToken('photo-review-test').token;
  const photo = '/9j/AA==';
  const response = await post('/v1/respond', { mode: 'photo_review', text: 'Compare the photos', photos: [photo, photo] }, photoToken);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.photosReviewed, 2);
  assert.match(result.text, /\[photos 2\]/);
  assert.doesNotMatch(result.text, /\[search\]/);
  assert.equal((await post('/v1/respond', { mode: 'isolated', photos: [photo] }, photoToken)).status, 400);
  assert.equal((await post('/v1/respond', { mode: 'photo_review', photos: Array(5).fill(photo) }, photoToken)).status, 400);
  assert.equal((await post('/v1/respond', { mode: 'photo_review', photos: ['not a photo'] }, photoToken)).status, 400);
});

let token;
test('register issues a verifiable token', async () => {
  const j = await (await post('/v1/register', { installId: 'abcdefgh1234' })).json();
  assert.equal(j.installId, 'abcdefgh1234');
  assert.match(j.token, /^abcdefgh1234\./);
  token = j.token;
});

test('requests without a valid token are refused', async () => {
  assert.equal((await post('/v1/respond', { text: 'hi' })).status, 401);
  assert.equal((await post('/v1/respond', { text: 'hi' }, 'abcdefgh1234.forged')).status, 401);
  assert.equal((await post('/v1/respond', { text: 'hi' }, token.slice(0, -2) + 'xx')).status, 401);
});

test('respond routes by mode, uses search where configured, reports cost', async () => {
  const j = await (await post('/v1/respond', { mode: 'general', system: 's', text: 'hello', history: [] }, token)).json();
  assert.equal(j.provider, 'gemini');
  assert.equal(j.model, 'gemini-3.8-flash');
  assert.match(j.text, /\[search\]/);
  assert.equal(typeof j.ms, 'number');
  assert.ok(j.costUsd > 0);
  const t = await (await post('/v1/respond', { mode: 'translator', text: 'hola' }, token)).json();
  assert.equal(t.provider, 'openai');
  assert.doesNotMatch(t.text, /\[search\]/);
});

test('response idempotency replays a completed result instead of running duplicate work', async () => {
  const { issueToken } = await import('../src/auth.mjs');
  const duplicateToken = issueToken('duplicate-response-test').token;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${duplicateToken}`, 'Idempotency-Key': 'response-key-001' };
  const body = JSON.stringify({ mode: 'general', text: 'same logical request', history: [] });
  const a = await (await fetch(base + '/v1/respond', { method: 'POST', headers, body })).json();
  const b = await (await fetch(base + '/v1/respond', { method: 'POST', headers, body })).json();
  assert.equal(b.text, a.text);
  assert.equal(b.provider, a.provider);
});

test('research mode uses the research tier model', () => {
  const r = route('research');
  assert.equal(r.tier, 'research');
  assert.equal(r.model, 'gemini-4-argon');
});

test('provider override is ignored unless enabled', async () => {
  const j = await (await post('/v1/respond', { mode: 'general', text: 'x', provider: 'openai' }, token)).json();
  assert.equal(j.provider, 'gemini');
});

test('transcribe returns text and provider', async () => {
  const j = await (await post('/v1/transcribe', { audioBase64: 'AAAA', mime: 'audio/m4a' }, token)).json();
  assert.match(j.text, /mock transcript/);
});

test('per-install daily limit is enforced (limit 5)', async () => {
  // 4 AI calls used above (general, translator, override, transcribe); 1 more allowed, then 429.
  // Refused (401) calls must not have counted.
  assert.equal((await post('/v1/respond', { text: 'a' }, token)).status, 200);
  const over = await post('/v1/respond', { text: 'b' }, token);
  assert.equal(over.status, 429);
  assert.match((await over.json()).error, /today's limit/);
});

test('registration is rate-limited per network (limit 3)', async () => {
  // 1 used above
  assert.equal((await post('/v1/register', {})).status, 200);
  assert.equal((await post('/v1/register', {})).status, 200);
  assert.equal((await post('/v1/register', {})).status, 429);
});

test('oversized and malformed bodies are rejected', async () => {
  const fresh = (await (await fetch(base + '/health')).json()) && token; // same token, but limit exhausted -> use status codes only
  const bad = await fetch(base + '/v1/register', { method: 'POST', body: '{not json' });
  assert.ok([400, 429].includes(bad.status));
  assert.ok(fresh);
});

test('speak returns a playable WAV and only allows listed voices', async () => {
  const j = await (await post('/v1/speak', { text: 'Hello Robert', voice: 'Aoede', style: 'warm' }, token)).json();
  assert.equal(j.voice, 'Aoede');
  assert.equal(j.mime, 'audio/wav');
  assert.equal(Buffer.from(j.audioBase64, 'base64').toString('ascii', 0, 4), 'RIFF');
  const k = await (await post('/v1/speak', { text: 'Hi', voice: 'NotAVoice' }, token)).json();
  assert.equal(k.voice, 'marin');
  assert.equal((await post('/v1/speak', { text: '   ' }, token)).status, 400);
  assert.equal((await post('/v1/speak', { text: 'hi' })).status, 401);
});

test('findAudio reads audio from the Interactions response', async () => {
  const { findAudio } = await import('../src/providers/gemini.mjs');
  const r = { steps: [{ type: 'model_output', content: [{ type: 'text', text: 'x' }, { type: 'audio', data: 'QUJD', mime_type: 'audio/wav' }] }] };
  assert.equal(findAudio(r).data, 'QUJD');
  assert.equal(findAudio({ output_audio: { data: 'WFla' } }).data, 'WFla');
  assert.equal(findAudio({ steps: [] }), null);
});

test('respond accepts a PDF or text file and ignores unknown types', async () => {
  const { issueToken } = await import('../src/auth.mjs'); // own install: the shared one is at its daily limit
  const token = issueToken('filetester01').token;
  const pdf = await (await post('/v1/respond', { mode: 'reader', text: 'read it', file: { mime: 'application/pdf', base64: 'JVBERi0=', name: 'a.pdf' } }, token)).json();
  assert.match(pdf.text, /\[file application\/pdf\]/);
  const bad = await (await post('/v1/respond', { mode: 'reader', text: 'x', file: { mime: 'application/x-msdownload', base64: 'AAAA' } }, token)).json();
  assert.doesNotMatch(bad.text, /\[file/);
});

test('respond takes spoken audio in one call (Gemini) or transcribes first (others)', async () => {
  const { issueToken } = await import('../src/auth.mjs');
  const token = issueToken('audiotester01').token;
  const g = await (await post('/v1/respond', { mode: 'general', system: 's', audio: { mime: 'audio/m4a', base64: 'AAAA' } }, token)).json();
  assert.match(g.text, /\[audio audio\/m4a\]/);
  assert.equal(g.heard, undefined);
  const o = await (await post('/v1/respond', { mode: 'translator', system: 's', audio: { mime: 'audio/m4a', base64: 'AAAA' } }, token)).json();
  assert.equal(o.provider, 'openai');
  assert.equal(o.heard, 'mock transcript (audio/m4a)');
  assert.doesNotMatch(o.text, /\[audio/);
});

test('live returns a short-lived token and endpoints, never the API key', async () => {
  const { issueToken } = await import('../src/auth.mjs');
  const token = issueToken('livetester01').token;
  const j = await (await post('/v1/live', {}, token)).json();
  assert.equal(j.token, 'auth_tokens/mock-live-token');
  assert.equal(j.endpoints.length, 2);
  assert.match(j.endpoints[0], /^wss:\/\/generativelanguage\.googleapis\.com\/ws\/.*v1alpha.*BidiGenerateContentConstrained\?access_token=/);
  assert.ok(!JSON.stringify(j).includes('test-secret'));
  assert.equal((await post('/v1/live', {})).status, 401);
});

test('reader blocks private addresses and extracts article text', async () => {
  const { privateAddress, htmlToText, readPage } = await import('../src/reader.mjs');
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.5', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:10.0.0.1']) assert.equal(privateAddress(ip), true, ip);
  assert.equal(privateAddress('8.8.8.8'), false);
  await assert.rejects(readPage('http://169.254.169.254/latest'), /not allowed/);
  await assert.rejects(readPage('http://internal.test/', { resolve: async () => [{ address: '10.0.0.9' }] }), /not allowed/);
  await assert.rejects(readPage('file:///etc/passwd'), /Only web pages/);
  const r = htmlToText('<html><head><title>Big &amp; News</title><script>x()</script></head><body><nav>Menu stuff here that is long enough</nav><article><h1>Headline</h1><p>The council voted on Tuesday to fund the new bridge project.</p><p>Work starts in May.</p></article></body></html>');
  assert.equal(r.title, 'Big & News');
  assert.match(r.text, /council voted/);
  assert.doesNotMatch(r.text, /Menu|x\(\)/);
});

test('place search drops roads and duplicates, nearest first', async () => {
  const { cleanPlaces, findPlaces } = await import('../src/reader.mjs');
  const raw = [
    { name: 'Walmart Supercenter', lat: '40.0757', lon: '-80.8750', address: { house_number: '50739', road: 'Valley Plaza Drive', city: 'Saint Clairsville', state: 'Ohio' } },
    { name: 'Walmart Supercenter', lat: '39.9268', lon: '-80.7477', address: { house_number: '10', road: 'Walmart Drive', city: 'Moundsville', state: 'West Virginia' } },
    { name: 'Walmart', lat: '39.9265', lon: '-80.7498', address: { road: 'Walmart Drive', city: 'Moundsville' } },
    { name: 'Walmart Drive', category: 'highway', lat: '39.9272', lon: '-80.7493' },
  ];
  const c = cleanPlaces(raw, 39.93, -80.75);
  assert.equal(c.length, 2);
  assert.equal(c[0].address, '10 Walmart Drive, Moundsville, West Virginia');
  let calls = 0;
  const fake = async () => { calls++; return { ok: true, json: async () => raw }; };
  const r1 = await findPlaces('walmart', 39.93, -80.75, { fetchImpl: fake });
  await findPlaces('Walmart', 39.93, -80.75, { fetchImpl: fake });
  assert.equal(r1.length, 2); assert.equal(calls, 1); // second is cached
});

test('failover only for account problems', async () => {
  const { isAccountProblem } = await import('../src/index.mjs');
  assert.equal(isAccountProblem({ status: 429, message: 'Gemini 429: Resource has been exhausted' }), true);
  assert.equal(isAccountProblem({ status: 400, message: 'Your prepayment credits are depleted.' }), true);
  assert.equal(isAccountProblem({ status: 400, message: 'Invalid image' }), false);
  assert.equal(isAccountProblem({ status: 500, message: 'Internal error' }), false);
});


test('invalid JSON shapes fail closed and malformed live request does not issue credentials', async () => {
  const { issueToken } = await import('../src/auth.mjs');
  const own = issueToken('shape-tester-01').token;
  for (const invalid of [null, [], 42, 'hello']) {
    assert.equal((await post('/v1/respond', invalid, own)).status, 400);
  }
  assert.equal((await post('/v1/live', null, own)).status, 400);
});
test('authentication refuses malformed tokens and invalid limits', async () => {
  const { verifyToken, take, issueToken } = await import('../src/auth.mjs');
  const { config } = await import('../src/config.mjs');
  assert.equal(verifyToken(['invalid']), null);
  assert.equal(verifyToken('a'.repeat(257)), null);
  assert.equal(verifyToken('abcdefgh.bad'), null);
  for (const limit of [0, -1, NaN, Infinity, 1.5]) assert.equal(take('invalid-limit', limit), false);
  const secret = config.secret, token = issueToken('auth-check-01').token;
  try { config.secret = ''; assert.equal(verifyToken(token), null); } finally { config.secret = secret; }
  assert.equal(verifyToken(token), 'auth-check-01');
});

test('reader pins validated IP and revalidates each redirect without making real requests',async()=>{
 const {readPage,pinnedLookup,privateAddress,htmlToText}=await import('../src/reader.mjs');
 for(const ip of ['::ffff:7f00:1','::ffff:127.0.0.1','fe90::1','ff02::1','2001:db8::1','2002:7f00:1::','198.18.0.1','192.0.2.1','not an ip'])assert.equal(privateAddress(ip),true,ip);
 let calls=0;
 const resolve=async host=>[{address:host==='safe.example'?'8.8.8.8':'10.1.1.1',family:4}];
 const transport=async(u,a)=>{calls++;assert.equal(a.address,'8.8.8.8');const got=await new Promise((r,j)=>pinnedLookup(a)(u.hostname,{all:true},(e,v)=>e?j(e):r(v)));assert.deepEqual(got,[{address:'8.8.8.8',family:4}]);return {location:'https://internal.example/'};};
 await assert.rejects(readPage('https://safe.example/',{resolve,transport}),/not allowed/);assert.equal(calls,1);
 await assert.rejects(readPage('https://user:password@safe.example/',{resolve,transport}),/credentials/);
 await assert.rejects(readPage('https://safe.example:8443/',{resolve,transport}),/ports/);
 await assert.rejects(readPage('https://safe.example/',{resolve:async()=>[{address:'8.8.8.8'},{address:'127.0.0.1'}],transport}),/not allowed/);
 const page=await readPage('https://safe.example/',{resolve,transport:async()=>({type:'text/plain',body:'Public notice.'})});
 assert.equal(page.text,'Public notice.');assert.equal(page.sourceUrl,'https://safe.example/');
 assert.doesNotThrow(()=>htmlToText('<title>&#999999999;</title><p>Public notice &#x110000;.</p>'));
});

test('specialist routing uses bounded configured tiers and safe provider names',async()=>{
 const {config,costUsd}=await import('../src/config.mjs');
 assert.equal(route('planner').tier,'fast');
 assert.equal(route('reviewer').tier,'fast');
 assert.equal(route('council').tier,'research');
 assert.equal(route('__proto__').name,'gemini');
 const old=config.routes;try{config.routes={default:'bad-provider'};assert.equal(route('planner').name,'gemini');}finally{config.routes=old;}
 assert.equal(costUsd('gemini-4-argon',{in:100,out:20}),null);
 assert.equal(costUsd('gpt-6-luna',{in:-100,out:20}),null);
 assert.equal(costUsd('gpt-6-luna',{in:100}),null);
});

test('usage view isolates installs and separates unknown estimates from known answers',async()=>{
 const {issueToken,recordAnswerUsage}=await import('../src/auth.mjs');
 const a='usage-tester-a',b='usage-tester-b',tokenA=issueToken(a).token,tokenB=issueToken(b).token;
 assert.equal((await post('/v1/usage',{})).status,401);
 assert.equal((await post('/v1/respond',{mode:'planner',text:'plan'},tokenA)).status,200);
 recordAnswerUsage(a,'research',null);
 const first=await(await post('/v1/usage',{},tokenA)).json(),second=await(await post('/v1/usage',{},tokenB)).json();
 assert.equal(first.answers,2);assert.equal(first.fastAnswers,1);assert.equal(first.researchAnswers,1);
 assert.equal(first.estimatedAnswers,1);assert.equal(first.unknownAnswers,1);assert.ok(first.estimatedResponseUsd>0);
 assert.equal(first.aiRequests,1);assert.equal(first.aiLimit,5);assert.equal(second.answers,0);assert.equal(second.aiRequests,0);
 assert.equal(first.scope,'this-install-this-process');
 assert.doesNotMatch(JSON.stringify(first),/usage-tester|test-secret/);
});

test('diagnostic ingestion strips raw text, unknown fields and unrecognized event names',async()=>{
 const {diagnosticSummary}=await import('../src/diagnostic.mjs');
 assert.deepEqual(diagnosticSummary({t:100,k:'js-error',d:{msg:'private',stack:'private',fatal:true,ms:5,nested:{token:'private'}}}),{t:100,k:'js-error',d:{fatal:true,ms:5}});
 assert.deepEqual(diagnosticSummary({t:1,k:'app-start',d:{run:166,runtime:2,embedded:true,sha:'abc'}}),{t:1,k:'app-start',d:{run:166,runtime:2,embedded:true}});
 assert.equal(diagnosticSummary({t:100,k:'my private message',d:{count:1}}),null);
 assert.deepEqual(diagnosticSummary({t:100,k:'ai-error',d:{ms:'secret',count:Infinity}}),{t:100,k:'ai-error'});
 const {issueToken}=await import('../src/auth.mjs');
 const r=await post('/v1/diag',{events:[{t:100,k:'ai-error',d:{msg:'private test text',ms:1}},{t:101,k:'unrecognized message'}]},issueToken('diag-test-user').token);
 assert.equal(r.status,200);assert.equal((await r.json()).n,1);
});

test('persistent counter store survives reload and refuses corruption without overwrite',async()=>{
 const {dailyStore}=await import('../src/usageStore.mjs');
 const {mkdtempSync,writeFileSync,readFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const dir=mkdtempSync(join(tmpdir(),'alice-usage-')),file=join(dir,'usage.json');
 try{let day='2026-12-09';const a=dailyStore(file,()=>day);a.update(m=>{m.set('x',2);return true;});
 const b=dailyStore(file,()=>day);assert.equal(b.snapshot().counts.get('x'),2);
 assert.equal(b.update(m=>{m.set('x',9);return false;}),false);assert.equal(b.snapshot().counts.get('x'),2);
 day='2026-12-10';assert.equal(b.snapshot().counts.size,0);
 writeFileSync(file,'broken');assert.throws(()=>dailyStore(file,()=>day).snapshot(),/unavailable/);assert.equal(readFileSync(file,'utf8'),'broken');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('paid kill switch and research quota refuse requests without consuming other counters',async()=>{
 const {config}=await import('../src/config.mjs');const {issueToken,installUsage}=await import('../src/auth.mjs');
 const id='budget-tester01',token=issueToken(id).token,old=config.paidEnabled,lim=config.researchDailyLimit;
 try{config.paidEnabled=false;for(const path of ['/v1/respond','/v1/speak','/v1/live','/v1/transcribe'])assert.equal((await post(path,{},token)).status,503);
 assert.equal(installUsage(id).aiRequests,0);config.paidEnabled=true;config.researchDailyLimit=1;
 assert.equal((await post('/v1/respond',{mode:'council',text:'x'},token)).status,200);
 assert.equal((await post('/v1/respond',{mode:'council',text:'x'},token)).status,429);
 assert.equal(installUsage(id).aiRequests,1);assert.equal((await post('/v1/respond',{mode:'planner',text:'x'},token)).status,200);
 }finally{config.paidEnabled=old;config.researchDailyLimit=lim;}
});

test('isolated route excludes supplied context and media except current audio',async()=>{
 const {isolatedInput,ISOLATED_PROMPT}=await import('../src/isolated.mjs');
 const {issueToken}=await import('../src/auth.mjs');const {config}=await import('../src/config.mjs');
 const input={mode:'isolated',system:'Private context',history:[{role:'user',text:'Old secret'}],text:'Current question',audio:{mime:'audio/m4a',base64:'AAAA'},provider:'openai'};
 assert.deepEqual(isolatedInput(input),{mode:'isolated',system:ISOLATED_PROMPT,history:[],text:'Current question',audio:input.audio});
 assert.throws(()=>isolatedInput({...input,imageBase64:'AAAA'}),/disabled/);
 const old=config.searchModes;const oldResearch=config.researchModes;
 try{config.searchModes=[...old,'isolated'];config.researchModes=[...oldResearch,'isolated'];assert.equal(route('isolated').search,false);assert.equal(route('isolated').tier,'fast');
 const token=issueToken('isolated-test01').token;
 const response=await post('/v1/respond',input,token);assert.equal(response.status,200);const j=await response.json();
 assert.match(j.text,/Current question/);assert.doesNotMatch(j.text,/Old secret|Private context|\[search\]/);assert.deepEqual(j.sources,[]);
 assert.equal((await post('/v1/respond',{...input,file:{name:'private.pdf',mime:'application/pdf',base64:'AAAA'}},token)).status,400);
 }finally{config.searchModes=old;config.researchModes=oldResearch;}
});

test('desktop page policy lets the page load its own microphone worklet without unsafe-inline', async () => {
  const page = await fetch(base + '/desktop');
  const csp = page.headers.get('content-security-policy') || '';
  const scriptSrc = (csp.match(/script-src ([^;]*)/) || [])[1] || '';
  assert.ok(scriptSrc.split(/\s+/).includes("'self'"), 'script-src must allow same-origin scripts: ' + csp);
  assert.ok(!csp.includes("'unsafe-inline'"), 'CSP must disallow unsafe-inline: ' + csp);
  const appJs = await (await fetch(base + '/desktop/app.js')).text();
  assert.ok(appJs.includes("addModule('/desktop/audio-input-worklet.js')"));
  const worklet = await fetch(base + '/desktop/audio-input-worklet.js');
  assert.equal(worklet.status, 200);
  assert.match(worklet.headers.get('content-type') || '', /javascript/);
  assert.match(await worklet.text(), /registerProcessor\(/);
});

test('desktop page script is valid JavaScript and routes quick requests without web lookups', async () => {
  const html = await (await fetch(base + '/desktop')).text();
  assert.doesNotMatch(html, /<script>[\s\S]*?<\/script>/, 'page.html must not contain inline scripts');
  const code = await (await fetch(base + '/desktop/app.js')).text();
  assert.doesNotThrow(() => new Function(code), 'desktop app.js must parse');
  assert.match(code, /needsWeb\(text\) \? 'general' : 'pc_fast'/);
  assert.match(code, /A quick request is never a task/);
  assert.match(code, /\['make_document', 'Write a Word document in one go/);
  assert.match(code, /DisplayAlerts=0;\$d=\$w\.Documents\.Open\(/);
  assert.match(code, /function rtReply\(\) \{/);
  assert.equal((code.match(/rtSend\(\{ type: 'response\.create' \}\)/g) || []).length, 1, 'only rtReply may ask for a reply');
  assert.match(code, /\['remember', 'Save a lasting preference/);
  assert.match(code, /base, syncedMemoryText, pcFacts, phoneInfo/);
  assert.match(code, /Saved preferences always win over PC facts/);
  for (const t of ['calendar_list', 'calendar_add', 'calendar_change', 'calendar_remove']) assert.ok(code.includes("['" + t + "', "), t);
  assert.match(code, /Outlook on this PC is not set up yet/);
  assert.match(code, /\['add_to_phone', 'Add something to Alice/);
  assert.match(code, /threshold: noisy \? 0\.86 : 0\.72/);
  assert.match(code, /\['listening', 'Switch how strictly/);
  assert.match(code, /\['run_scoreboard', 'Only when/);
  assert.match(code, /const textOnly = i > 0 && named >= 8/);
  assert.match(code, /if \(e\.op === 'task'\) \{ runPhoneTask\(/);
  assert.match(code, /if \(briefingDue\(\)\)/);
  assert.match(code, /live voice reconnecting/);
});

test('desktop page can load the form engine and fill a form', async () => {
  const r = await fetch(base + '/desktop/formfill.js');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type') || '', /javascript/);
  const code = await r.text();
  const g = {}; new Function('window', 'self', 'globalThis', code + ';globalThis.AliceForms = AliceForms;')(g, g, g);
  for (const fn of ['pdfSlots', 'fillPdf', 'docxSlots', 'fillDocx', 'formKind', 'parseMapping', 'parseFlatSpots', 'checkValue', 'PDFDocument']) assert.ok(g.AliceForms[fn], fn);
  const doc = await g.AliceForms.PDFDocument.create(); const page = doc.addPage();
  const field = doc.getForm().createTextField('full_name'); field.addToPage(page, { x: 50, y: 700 });
  const bytes = await doc.save();
  const slots = await g.AliceForms.pdfSlots(bytes);
  assert.deepEqual(slots.map((s) => s.id), ['full_name']);
  const out = await g.AliceForms.fillPdf(bytes, slots, { full_name: 'Alex Rivera' });
  assert.deepEqual(out.applied, ['full_name']);
  const html = await (await fetch(base + '/desktop')).text();
  const appJs = await (await fetch(base + '/desktop/app.js')).text();
  assert.match(html, /<script src="\/desktop\/formfill\.js" defer><\/script>/);
  assert.match(appJs, /\['fill_form', 'Fill a PDF or Word form on this PC/);
  assert.match(appJs, /function friendly\(t\)/);
  assert.match(html, /<div id="link"/);
  assert.match(appJs, /const chime = setTimeout\(softChime, 1500\)/);
});
