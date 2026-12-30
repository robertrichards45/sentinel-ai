// Over-the-air updates may only carry JavaScript and images. If native code or native config changed, phones
// need a new IPA/APK, and the update must target a new runtime version so old installs never load it.
//
//   node scripts/ota-native-guard.mjs          check (CI): fails if native inputs changed without a runtime bump
//   node scripts/ota-native-guard.mjs --bump   after a native change: runtimeVersion +1 and record the new hash
//
// Native inputs = every installed package that ships iOS/Android code (name@version), the app config minus
// fields that change on every build, the local native modules in modules/, config plugins in plugins/,
// Apple targets in targets/, and the app icons in assets/.
// Run after `npm ci` so node_modules matches package-lock.json.
import {createHash} from 'node:crypto';
import {existsSync,readdirSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const NATIVE_MARKERS=['ios','android','expo-module.config.json','react-native.config.js'];
const lock=JSON.parse(readFileSync('package-lock.json','utf8'));
const files=dir=>existsSync(dir)?readdirSync(dir).sort().flatMap(n=>{const p=join(dir,n);return statSync(p).isDirectory()?files(p):[p];}):[];

export function nativeHash(){
 if(!existsSync('node_modules'))throw Error('node_modules is missing; run `npm ci` before running ota-native-guard.mjs.');
 const h=createHash('sha256');
 const pkgs=Object.entries(lock.packages??{}).filter(([p,v])=>p.startsWith('node_modules/')&&!v.dev&&!v.optional).map(([p,v])=>[p,v.version]).sort(([a],[b])=>a<b?-1:1);
 for(const [p,version] of pkgs){
  if(!existsSync(p))continue;
  const entries=readdirSync(p);
  if(NATIVE_MARKERS.some(m=>entries.includes(m))||entries.some(e=>e.endsWith('.podspec')))h.update(`pkg ${p.slice('node_modules/'.length)}@${version}\n`);
 }
 const config=structuredClone(JSON.parse(readFileSync('app.json','utf8')).expo);
 delete config.version;delete config.runtimeVersion;delete config.ios?.buildNumber;delete config.android?.versionCode;
 h.update('config '+JSON.stringify(config)+'\n');
 for(const f of [...files('modules'),...files('plugins'),...files('assets'),...files('targets')])h.update(`file ${f} ${createHash('sha256').update(readFileSync(f)).digest('hex')}\n`);
 return h.digest('hex');
}

const recordPath='ota/native.json';
const app=JSON.parse(readFileSync('app.json','utf8'));
const runtime=app.expo.runtimeVersion;
const current=nativeHash();
if(process.argv.includes('--bump')){
 const next=String(Number(runtime)+1);
 if(!/^\d+$/.test(String(runtime))||next==='NaN')throw Error('runtimeVersion must be a whole number to bump');
 app.expo.runtimeVersion=next;
 writeFileSync('app.json',JSON.stringify(app,null,2)+'\n');
 writeFileSync(recordPath,JSON.stringify({runtimeVersion:next,nativeHash:nativeHash()},null,2)+'\n');
 console.log(`runtimeVersion ${runtime} -> ${next}. Build and install a new IPA/APK; over-the-air updates now target runtime ${next}.`);
}else if(process.argv.includes('--record')){
 writeFileSync(recordPath,JSON.stringify({runtimeVersion:runtime,nativeHash:current},null,2)+'\n');
 console.log('Recorded native hash for runtime '+runtime);
}else{
 const rec=JSON.parse(readFileSync(recordPath,'utf8'));
 if(rec.runtimeVersion!==runtime){console.error(`::error::app.json runtimeVersion ${runtime} differs from ${recordPath} (${rec.runtimeVersion}). Run: node scripts/ota-native-guard.mjs --bump`);process.exit(1);}
 if(rec.nativeHash!==current){console.error(`::error::Native code or config changed since runtime ${runtime} was recorded, so this cannot ship over the air. Run: node scripts/ota-native-guard.mjs --bump, commit, then install the new IPA/APK once.`);process.exit(1);}
 console.log(`Native inputs unchanged for runtime ${runtime}; safe to ship over the air.`);
}
