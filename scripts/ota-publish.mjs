// Builds Alice's over-the-air code update from `npx expo export` output.
//
//   node scripts/ota-publish.mjs <export-dir> <expo-config.json> <out-dir>
//   env: GITHUB_REPOSITORY, GITHUB_RUN_NUMBER, GITHUB_SHA; OTA_PRIVATE_KEY only when signing is on
//
// For each platform it writes ota-<platform>-<runtimeVersion>.json ({manifest, signature, keyid}) plus every bundle
// and image the manifest names, renamed to <sha256>.<ext> so they can sit flat in one GitHub release.
// Signing is on when app.json's updates block names a codeSigningCertificate. Then the manifest is signed here,
// in CI, with the ALICE_OTA_PRIVATE_KEY secret, and the app refuses anything that doesn't verify. With signing off
// (the current setting, see docs/OTA_UPDATES.md) signature and keyid are null.
import {createHash,createPrivateKey,createPublicKey,sign,verify,X509Certificate} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,sep} from 'node:path';

const [exportDir,configPath,outDir]=process.argv.slice(2);
if(!exportDir||!configPath||!outDir)throw Error('usage: ota-publish.mjs <export-dir> <expo-config.json> <out-dir>');
const repo=process.env.GITHUB_REPOSITORY,run=Number(process.env.GITHUB_RUN_NUMBER),sha=process.env.GITHUB_SHA??'';
if(!/^[\w.-]+\/[\w.-]+$/.test(repo??'')||!Number.isSafeInteger(run)||run<=0||!/^[a-f0-9]{40}$/.test(sha))throw Error('Missing or invalid GitHub build identity');
const app=JSON.parse(readFileSync(process.env.OTA_APP_JSON||'app.json','utf8')).expo; // OTA_APP_JSON: tests only
const runtimeVersion=app.runtimeVersion;
if(typeof runtimeVersion!=='string'||!/^[A-Za-z0-9._-]{1,64}$/.test(runtimeVersion))throw Error('app.json runtimeVersion must be a plain string like "1"');

const certPath=app.updates?.codeSigningCertificate;
let key=null;
if(certPath){
 // The secret must match the certificate inside the app, or every phone would reject the update.
 const pem=process.env.OTA_PRIVATE_KEY;
 if(!pem)throw Error('Signing is on in app.json but OTA_PRIVATE_KEY is not set');
 key=createPrivateKey(pem);
 const cert=new X509Certificate(readFileSync(process.env.OTA_CERTIFICATE||certPath)); // OTA_CERTIFICATE: tests only
 const probe=Buffer.from('alice-ota-key-check');
 if(!verify('sha256',probe,cert.publicKey,sign('sha256',probe,key)))throw Error('ALICE_OTA_PRIVATE_KEY does not match '+certPath);
 if(createPublicKey(key).export({type:'spki',format:'der'}).compare(cert.publicKey.export({type:'spki',format:'der'}))!==0)throw Error('Signing key and certificate differ');
}

const metadata=JSON.parse(readFileSync(join(exportDir,'metadata.json'),'utf8'));
const expoClient=JSON.parse(readFileSync(configPath,'utf8'));
const tag='alice-ota-'+run;
const base=`https://github.com/${repo}/releases/download/${tag}/`;
const TYPES={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml',ttf:'font/ttf',otf:'font/otf',woff:'font/woff',woff2:'font/woff2',json:'application/json',mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',mp4:'video/mp4',txt:'text/plain'};
const b64url=b=>b.toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const uuidFrom=hex=>{const h=hex.slice(0,32).split('');h[12]='4';h[16]=((parseInt(h[16],16)&3)|8).toString(16);const s=h.join('');return `${s.slice(0,8)}-${s.slice(8,12)}-${s.slice(12,16)}-${s.slice(16,20)}-${s.slice(20,32)}`;};
mkdirSync(outDir,{recursive:true});
const createdAt=new Date().toISOString();

function asset(rel,ext,launch){
 const file=resolve(exportDir,rel);
 if(!file.startsWith(resolve(exportDir)+sep)||!existsSync(file))throw Error('Missing exported file '+rel);
 const data=readFileSync(file);
 const hex=createHash('sha256').update(data).digest('hex');
 // key must be the MD5 that Metro put in the bundle's asset registry; expo-asset looks local files up by it.
 const md5=createHash('md5').update(data).digest('hex');
 const name=hex+'.'+(launch?'bundle':ext||'bin');
 if(!/^[a-f0-9]{64}\.[a-z0-9]{1,8}$/.test(name))throw Error('Unexpected asset extension '+ext);
 copyFileSync(file,join(outDir,name));
 const contentType=launch?'application/javascript':TYPES[ext]??'application/octet-stream';
 return launch?{hash:b64url(Buffer.from(hex,'hex')),key:md5,contentType,url:base+name}:{hash:b64url(Buffer.from(hex,'hex')),key:md5,contentType,fileExtension:'.'+ext,url:base+name};
}

const written=[];
for(const platform of ['ios','android']){
 const files=metadata.fileMetadata?.[platform];
 if(!files?.bundle)throw Error('Export has no '+platform+' bundle');
 const launchAsset=asset(files.bundle,null,true);
 const assets=(files.assets??[]).map(a=>asset(a.path,String(a.ext??'').toLowerCase(),false));
 const id=uuidFrom(createHash('sha256').update([sha,run,platform,runtimeVersion,launchAsset.hash,...assets.map(a=>a.hash)].join('\n')).digest('hex'));
 const manifest=JSON.stringify({id,createdAt,runtimeVersion,launchAsset,assets,metadata:{},extra:{expoClient,alice:{sha,run}}});
 const signature=key?sign('sha256',Buffer.from(manifest,'utf8'),key).toString('base64'):null;
 const name=`ota-${platform}-${runtimeVersion}.json`;
 writeFileSync(join(outDir,name),JSON.stringify({manifest,signature,keyid:key?'main':null}));
 written.push(`${name} (${assets.length} assets, update ${id})`);
}
writeFileSync(join(outDir,'ota-build.txt'),`Source commit: ${sha}\nBuild run: ${run}\nRuntime version: ${runtimeVersion}\n`);
console.log('Prepared '+(key?'signed':'unsigned')+' '+tag+': '+written.join('; '));
