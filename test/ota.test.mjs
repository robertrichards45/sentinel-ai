// End to end: CI builds (and, with signing on, signs) an update (scripts/ota-publish.mjs) -> the Alice server serves it (server/src/ota.mjs)
// -> what the phone receives verifies against the certificate and every file matches its hash.
// Uses a throwaway key generated for this run. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,verify,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {createOta,parseUpdateFile} from '../server/src/ota.mjs';

const repo='robertrichards45/sentinel-ai',sha='a'.repeat(40);
const runtime=JSON.parse(readFileSync('app.json','utf8')).expo.runtimeVersion;
const keys=mkdtempSync(join(tmpdir(),'alice-ota-keys-'));
execFileSync(process.execPath,['node_modules/expo-updates/bin/cli.js','codesigning:generate','--key-output-directory',keys,'--certificate-output-directory',keys,'--certificate-validity-duration-years','1','--certificate-common-name','Alice OTA test'],{stdio:'pipe'});
const testKey=readFileSync(join(keys,'private-key.pem'),'utf8'),testCert=join(keys,'certificate.pem');
const cert=new X509Certificate(readFileSync(testCert));
const signedApp=join(keys,'app.json');
const unsignedApp=join(keys,'unsigned-app.json');
{const a=JSON.parse(readFileSync('app.json','utf8'));a.expo.updates={...a.expo.updates,codeSigningCertificate:testCert,codeSigningMetadata:{keyid:'main',alg:'rsa-v1_5-sha256'}};writeFileSync(signedApp,JSON.stringify(a));}
{const u=JSON.parse(readFileSync('app.json','utf8'));delete u.expo.updates.codeSigningCertificate;delete u.expo.updates.codeSigningMetadata;writeFileSync(unsignedApp,JSON.stringify(u));}

function publish(run,bundleText,signed=true){
 const dir=mkdtempSync(join(tmpdir(),'alice-ota-'));
 const exp=join(dir,'dist'),out=join(dir,'out');
 mkdirSync(join(exp,'assets'),{recursive:true});mkdirSync(join(exp,'_expo'),{recursive:true});
 writeFileSync(join(exp,'_expo','ios.hbc'),bundleText+' ios');writeFileSync(join(exp,'_expo','android.hbc'),bundleText+' android');
 writeFileSync(join(exp,'assets','abc'),'PNGDATA');
 writeFileSync(join(exp,'metadata.json'),JSON.stringify({version:0,bundler:'metro',fileMetadata:{ios:{bundle:'_expo/ios.hbc',assets:[{path:'assets/abc',ext:'png'}]},android:{bundle:'_expo/android.hbc',assets:[{path:'assets/abc',ext:'png'}]}}}));
 writeFileSync(join(dir,'config.json'),JSON.stringify({name:'Alice',extra:{googleIosClientId:'x'}}));
 execFileSync(process.execPath,['scripts/ota-publish.mjs',exp,join(dir,'config.json'),out],{env:{...process.env,...(signed?{OTA_PRIVATE_KEY:testKey,OTA_APP_JSON:signedApp}:{OTA_PRIVATE_KEY:'',OTA_APP_JSON:unsignedApp}),GITHUB_REPOSITORY:repo,GITHUB_RUN_NUMBER:String(run),GITHUB_SHA:sha},stdio:'pipe'});
 return out;
}

// A fake GitHub: release list + release downloads served from the publish output folders.
function fakeGithub(releases){
 let listCalls=0;
 const fetchImpl=async(url)=>{
  if(url.startsWith(`https://api.github.com/repos/${repo}/releases`)){listCalls++;return new Response(JSON.stringify(releases.map(({tag,out,draft})=>({tag_name:tag,draft:!!draft,assets:readdirSync(out).map(name=>({name,state:'uploaded',browser_download_url:`https://github.com/${repo}/releases/download/${tag}/${name}`}))}))));}
  const m=url.match(new RegExp(`^https://github.com/${repo}/releases/download/([^/]+)/(.+)$`));
  const rel=m&&releases.find(r=>r.tag===m[1]);
  return rel?new Response(readFileSync(join(rel.out,m[2]))):new Response('missing',{status:404});
 };
 return {fetchImpl,calls:()=>listCalls};
}

async function serve(handler){
 const s=createServer(async(req,res)=>{const url=new URL(req.url,'http://x');try{if(!(await handler(req,res,url))){res.writeHead(404);res.end();}}catch(e){res.writeHead(e.status??500);res.end(String(e.message));}});
 await new Promise(r=>s.listen(0,r));
 return {base:`http://127.0.0.1:${s.address().port}`,close:()=>s.close()};
}
const ask=(base,headers)=>fetch(base+'/ota/manifest',{headers:{'expo-protocol-version':'1','expo-runtime-version':runtime,accept:'multipart/mixed',...headers}});
function readManifestPart(body,contentType){
 const boundary=contentType.match(/boundary=(.+)$/)[1];
 const part=body.split('--'+boundary)[1];
 const [head,manifest]=part.replace(/^\r\n/,'').split('\r\n\r\n');
 return {head,manifest:manifest.replace(/\r\n$/,'')};
}

test('signed update round trip: newest build wins, signature and hashes verify', async () => {
 const older=publish(7,'old code'),newer=publish(9,'new code'),draft=publish(11,'unfinished');
 // GitHub lists the newer build first only sometimes; the server must order by build number, and skip drafts.
 const gh=fakeGithub([{tag:'alice-ota-7',out:older},{tag:'alice-ota-9',out:newer},{tag:'alice-ota-11',out:draft,draft:true}]);
 const srv=await serve(createOta({repo,fetchImpl:gh.fetchImpl}));
 try{
  const res=await ask(srv.base,{'expo-platform':'ios'});
  assert.equal(res.status,200);
  assert.equal(res.headers.get('expo-protocol-version'),'1');
  assert.equal(res.headers.get('expo-sfv-version'),'0');
  const {head,manifest}=readManifestPart(await res.text(),res.headers.get('content-type'));
  assert.match(head,/name="manifest"/);
  const sig=head.match(/expo-signature: sig="([^"]+)", keyid="main"/)[1];
  assert.ok(verify('sha256',Buffer.from(manifest,'utf8'),cert.publicKey,Buffer.from(sig,'base64')),'manifest must verify against the certificate');
  const m=JSON.parse(manifest);
  assert.equal(m.runtimeVersion,runtime);
  assert.equal(m.extra.alice.run,9);
  assert.equal(m.extra.expoClient.extra.googleIosClientId,'x');
  for(const a of [m.launchAsset,...m.assets]){
   assert.ok(a.url.startsWith(`https://github.com/${repo}/releases/download/alice-ota-9/`));
   const bytes=Buffer.from(await (await gh.fetchImpl(a.url)).arrayBuffer());
   assert.equal(createHash('sha256').update(bytes).digest('base64url'),a.hash);
   assert.equal(createHash('md5').update(bytes).digest('hex'),a.key,'key must be the MD5 Metro uses to find the asset');
  }
  assert.equal(Buffer.from(await (await gh.fetchImpl(m.launchAsset.url)).arrayBuffer()).toString(),'new code ios');
  // Already on it -> empty "no update" answer. Unknown runtime -> no update. Release list is cached.
  assert.equal((await ask(srv.base,{'expo-platform':'ios','expo-current-update-id':m.id.toUpperCase()})).status,204);
  assert.equal((await ask(srv.base,{'expo-platform':'android','expo-runtime-version':'999'})).status,204);
  const android=await ask(srv.base,{'expo-platform':'android'});
  assert.equal(android.status,200);
  assert.equal(gh.calls(),1);
  // Bad requests are refused.
  assert.equal((await ask(srv.base,{'expo-platform':'web'})).status,400);
  assert.equal((await ask(srv.base,{'expo-platform':'ios','expo-protocol-version':'0'})).status,400);
  assert.equal((await ask(srv.base,{'expo-platform':'ios','expo-runtime-version':'../x'})).status,400);
 }finally{srv.close();}
});

test('tampered or foreign update files are ignored', async () => {
 const out=publish(3,'code');
 const file=JSON.parse(readFileSync(join(out,`ota-ios-${runtime}.json`),'utf8'));
 assert.ok(parseUpdateFile(JSON.stringify(file),runtime));
 assert.equal(parseUpdateFile(JSON.stringify(file),'other-runtime'),null);
 assert.equal(parseUpdateFile(JSON.stringify({...file,signature:'not base64!'}),runtime),null);
 assert.equal(parseUpdateFile('{oops',runtime),null);
 // A release whose download link points somewhere else is skipped.
 const fetchImpl=async(url)=>url.includes('api.github.com')?new Response(JSON.stringify([{tag_name:'alice-ota-3',draft:false,assets:[{name:`ota-ios-${runtime}.json`,state:'uploaded',browser_download_url:'https://evil.example/x.json'}]}])):new Response('{}');
 const srv=await serve(createOta({repo,fetchImpl}));
 try{assert.equal((await ask(srv.base,{'expo-platform':'ios'})).status,204);}finally{srv.close();}
});

test('publishing refuses a key that does not match the certificate', () => {
 const keys2=mkdtempSync(join(tmpdir(),'alice-ota-keys2-'));
 execFileSync(process.execPath,['node_modules/expo-updates/bin/cli.js','codesigning:generate','--key-output-directory',keys2,'--certificate-output-directory',keys2,'--certificate-validity-duration-years','1','--certificate-common-name','Other'],{stdio:'pipe'});
 const other=JSON.parse(readFileSync(signedApp,'utf8'));other.expo.updates.codeSigningCertificate=join(keys2,'certificate.pem');
 const otherApp=join(keys,'other-app.json');writeFileSync(otherApp,JSON.stringify(other));
 assert.throws(()=>execFileSync(process.execPath,['scripts/ota-publish.mjs','x','y','z'],{env:{...process.env,OTA_PRIVATE_KEY:testKey,OTA_APP_JSON:otherApp,GITHUB_REPOSITORY:repo,GITHUB_RUN_NUMBER:'1',GITHUB_SHA:sha},stdio:'pipe'}),/does not match/);
 assert.throws(()=>execFileSync(process.execPath,['scripts/ota-publish.mjs','x','y','z'],{env:{...process.env,OTA_PRIVATE_KEY:'',OTA_APP_JSON:signedApp,GITHUB_REPOSITORY:repo,GITHUB_RUN_NUMBER:'1',GITHUB_SHA:sha},stdio:'pipe'}),/OTA_PRIVATE_KEY is not set/);
});

test('unsigned update (signing off): served without a signature, withheld from phones that expect one', async () => {
 const out=publish(5,'plain code',false);
 const file=JSON.parse(readFileSync(join(out,`ota-ios-${runtime}.json`),'utf8'));
 assert.equal(file.signature,null);assert.equal(file.keyid,null);
 assert.ok(parseUpdateFile(JSON.stringify(file),runtime));
 assert.equal(parseUpdateFile(JSON.stringify({...file,signature:null,keyid:'main'}),runtime),null);
 const gh=fakeGithub([{tag:'alice-ota-5',out}]);
 const srv=await serve(createOta({repo,fetchImpl:gh.fetchImpl}));
 try{
  const r=await ask(srv.base,{'expo-platform':'ios'});
  assert.equal(r.status,200);
  const {head,manifest}=readManifestPart(await r.text(),r.headers.get('content-type'));
  assert.ok(!/expo-signature/i.test(head));
  const m=JSON.parse(manifest);
  for(const a of [m.launchAsset,...m.assets]){
   assert.ok(a.url.startsWith(`https://github.com/${repo}/releases/download/alice-ota-5/`));
   const bytes=Buffer.from(await (await gh.fetchImpl(a.url)).arrayBuffer());
   assert.equal(createHash('sha256').update(bytes).digest('base64url'),a.hash);
  }
  assert.equal((await ask(srv.base,{'expo-platform':'ios','expo-expect-signature':'sig, keyid="main", alg="rsa-v1_5-sha256"'})).status,204);
 }finally{srv.close();}
});
