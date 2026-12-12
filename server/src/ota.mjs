// Over-the-air code updates for Alice (Expo Updates protocol, version 1).
//
//   GET /ota/manifest   headers: expo-platform, expo-runtime-version, expo-protocol-version: 1
//
// CI uploads each update manifest, with its bundle and images, to a GitHub prerelease named alice-ota-<run>.
// This server only finds the newest such release for the phone's platform and runtime version, from this
// repository's own release URLs, and passes the manifest (and its signature, if signing is on) through unchanged.
// It holds no signing key. With signing on, the app checks every manifest against the certificate built into it;
// signing is currently off (docs/OTA_UPDATES.md). No answer means "no update"; errors never break the app.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RUNTIME=/^[A-Za-z0-9._-]{1,64}$/;
const TAG=/^alice-ota-([1-9]\d{0,9})$/;
const MAX_MANIFEST_BYTES=2_000_000;

export function createOta({repo=process.env.OTA_REPO||'robertrichards45/sentinel-ai',ttlMs=Number(process.env.OTA_CACHE_MS??120_000),fetchImpl=globalThis.fetch,now=Date.now}={}){
 if(!/^[\w.-]+\/[\w.-]+$/.test(repo))throw Error('OTA_REPO must look like owner/name');
 const downloadPrefix=`https://github.com/${repo}/releases/download/`;
 let list={at:-Infinity,releases:null,pending:null};
 const manifests=new Map(); // tag/name -> parsed file; release assets never change once published

 async function releases(){
  if(list.releases&&now()-list.at<ttlMs)return list.releases;
  if(!list.pending)list.pending=(async()=>{
   try{
    const r=await fetchImpl(`https://api.github.com/repos/${repo}/releases?per_page=30`,{headers:{Accept:'application/vnd.github+json','User-Agent':'alice-server'},signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw Object.assign(Error('GitHub releases '+r.status),{status:502});
    const j=await r.json();
    if(!Array.isArray(j))throw Object.assign(Error('GitHub releases unreadable'),{status:502});
    list={at:now(),releases:j,pending:null};
   }catch(e){list.pending=null;if(!list.releases)throw e;} // keep serving the last good list if GitHub hiccups
   return list.releases;
  })();
  return list.pending;
 }

 async function latest(platform,runtime){
  const name=`ota-${platform}-${runtime}.json`;
  const candidates=(await releases())
   .map(r=>({r,run:Number(TAG.exec(String(r?.tag_name))?.[1])}))
   .filter(({r,run})=>run&&r.draft===false&&Array.isArray(r.assets))
   .sort((a,b)=>b.run-a.run); // newest build wins, whatever order GitHub published in
  for(const {r} of candidates){
   const a=r.assets.find(x=>x?.name===name&&x.state==='uploaded');
   if(!a)continue;
   const key=r.tag_name+'/'+name;
   if(manifests.has(key))return manifests.get(key);
   const url=String(a.browser_download_url??'');
   if(url!==`${downloadPrefix}${r.tag_name}/${name}`)continue; // only this repo's own release files
   const res=await fetchImpl(url,{headers:{'User-Agent':'alice-server'},redirect:'follow',signal:AbortSignal.timeout(8000)});
   if(!res.ok)throw Object.assign(Error('Update file '+res.status),{status:502});
   const text=await res.text();
   if(text.length>MAX_MANIFEST_BYTES)throw Object.assign(Error('Update file too large'),{status:502});
   const parsed=parseUpdateFile(text,runtime);
   if(!parsed)continue;
   manifests.set(key,parsed);
   return parsed;
  }
  return null;
 }

 /** Returns true when it answered the request. */
 return async function handleOta(req,res,url){
  if(url.pathname!=='/ota/manifest')return false;
  const common={'expo-protocol-version':'1','expo-sfv-version':'0','Cache-Control':'private, max-age=0'};
  const fail=(status,error)=>{res.writeHead(status,{...common,'Content-Type':'application/json'});res.end(JSON.stringify({error}));return true;};
  if(req.method!=='GET')return fail(405,'Expected GET.');
  const platform=req.headers['expo-platform'],runtime=req.headers['expo-runtime-version'];
  if(req.headers['expo-protocol-version']!=='1')return fail(400,'Expo Updates protocol version 1 is required.');
  if(platform!=='ios'&&platform!=='android')return fail(400,'Unsupported platform.');
  if(typeof runtime!=='string'||!RUNTIME.test(runtime))return fail(400,'Missing or invalid runtime version.');
  const update=await latest(platform,runtime);
  // Nothing published for this runtime, or the phone already runs it: an empty answer means "no update".
  // A phone built with a signing certificate asks for a signature; it would reject an unsigned update, so it gets none.
  const wantsSig=req.headers['expo-expect-signature']!==undefined;
  if(!update||(wantsSig&&!update.signature)||String(req.headers['expo-current-update-id']??'').toLowerCase()===update.id){res.writeHead(204,common);res.end();return true;}
  const boundary='alice-'+update.id.replace(/-/g,'');
  const part=[`--${boundary}`,'Content-Disposition: form-data; name="manifest"','Content-Type: application/json; charset=utf-8',...(update.signature?[`expo-signature: sig="${update.signature}", keyid="main"`]:[]),'',update.manifest,`--${boundary}--`,''].join('\r\n');
  res.writeHead(200,{...common,'Content-Type':`multipart/mixed; boundary=${boundary}`});
  res.end(part);
  return true;
 };
}

/** Checks the CI-written file's shape. A signature, when there is one, is verified on the phone, not here. */
export function parseUpdateFile(text,runtime){
 let file,m;
 try{file=JSON.parse(text);m=JSON.parse(file?.manifest);}catch{return null;}
 if(typeof file.manifest!=='string'||!(file.signature===null&&file.keyid===null||typeof file.signature==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(file.signature)&&file.keyid==='main'))return null;
 if(!m||typeof m!=='object'||!UUID.test(String(m.id))||m.runtimeVersion!==runtime||!Number.isFinite(Date.parse(m.createdAt))||!m.launchAsset?.url||!Array.isArray(m.assets))return null;
 return {id:String(m.id).toLowerCase(),manifest:file.manifest,signature:file.signature};
}
