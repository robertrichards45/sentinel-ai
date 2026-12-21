export type BuildIdentity={sha:string;run:number};
export type ReleaseInfo={sha:string|null;version:string|null;published:string;platformReady:boolean;run:number|null};
export const shaValid=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{40}$/i.test(s);
const versionValid=(s:unknown):s is string=>typeof s==='string'&&/^\d+\.\d+\.\d+$/.test(s);
export function isUpdateRequest(input:string){
 const t=input.trim().toLowerCase().replace(/^[\s,]*(?:hey\s+)?alice[, ]+/,'').replace(/[’]/g,"'").replace(/[.!?]+$/,'').trim();
 return /^(?:(?:are there |is there |do you have |have you got )?(?:any )?(?:new )?updates(?: (?:for (?:you|alice|the app)|available|yet|today))?|check (?:for )?(?:app |alice |your )?updates|(?:what's|what is) new(?: (?:with you|in alice|in the app|with alice|in this update))?|(?:are you|is alice) up to date|(?:what's|what is) (?:your|the latest) (?:build|version)|what (?:build|version) are you(?: running)?|(?:what did they|what has been) update(?:d)?|what can you do now)$/.test(t);
}
export function parseRelease(raw:unknown,platform:'ios'|'android'):ReleaseInfo|null{
 if(!raw||typeof raw!=='object')return null;
 const j=raw as Record<string,unknown>;
 if(j.draft!==false||j.prerelease!==false||(typeof j.tag_name!=='string'||!(j.tag_name==='latest'||/^alice-build-[1-9]\d*$/.test(j.tag_name)))||typeof j.published_at!=='string'||!Number.isFinite(Date.parse(j.published_at))||!Array.isArray(j.assets))return null;
 const names=j.assets.filter(a=>a&&typeof a==='object'&&a.state==='uploaded').map(a=>a.name);
 const ready=names.includes(platform==='ios'?'Alice.ipa':'Alice.apk');
 const body=typeof j.body==='string'?j.body:'';
 const sha=body.match(/^Source commit: ([a-f0-9]{40})$/mi)?.[1]??null;
 const runText=body.match(/^Build run: (\d+)$/m)?.[1];const run=runText?Number(runText):null;
 if(j.tag_name!=='latest'&&(!shaValid(sha)||run===null||!Number.isSafeInteger(run)||j.tag_name!=='alice-build-'+run))return null;
 const version=body.match(/\bVersion (\d+\.\d+\.\d+)\b/i)?.[1]??(typeof j.name==='string'?j.name.match(/^Alice (\d+\.\d+\.\d+)$/)?.[1]:undefined)??null;
 return {sha:shaValid(sha)?sha:null,run:run!==null&&Number.isSafeInteger(run)&&run>0?run:null,version:versionValid(version)?version:null,published:j.published_at,platformReady:ready};
}
export function updateReport(installedVersion:string,installedBuild:string|null,identity:BuildIdentity|null,release:ReleaseInfo|null,main:string|null){
 const installed='Installed: Alice '+installedVersion+(installedBuild?' (build '+installedBuild+')':'')+(identity?' · source '+identity.sha.slice(0,7):'')+'.';
 if(!release)return installed+' I could not verify the latest published release. I cannot tell whether you are up to date.';
 const label='Latest published release: '+(release.version??'version unknown')+(release.run?' · build run '+release.run:'')+(release.sha?' · source '+release.sha.slice(0,7):'')+' ('+release.published.slice(0,10)+').';
 let status:string;
 if(!release.platformReady)status='A download for this phone is not yet published.';
 else if(identity&&release.sha&&release.run&&identity.sha===release.sha&&identity.run===release.run)status='This phone matches the published build.';
 else if(identity&&release.run&&identity.run<release.run)status='A newer downloadable build is available.';
 else if(identity&&release.run&&identity.run>release.run)status='This phone has a later build run than the published download.';
 else if(release.version&&versionValid(installedVersion)&&release.version!==installedVersion){
 const a=installedVersion.split('.').map(Number),b=release.version.split('.').map(Number);const cmp=b[0]-a[0]||b[1]-a[1]||b[2]-a[2];
 status=cmp>0?'A newer app version is available.':'The installed app version is newer than the published download.';
 }else status='Exact build match could not be verified; matching version numbers alone do not prove you have the latest build.';
 const development=main&&release.sha&&main!==release.sha?' Main also has a different source revision; that work is not confirmed in the published release.':main&&release.sha===main?' Published source matches main.':' Development status could not be verified against the release.';
 return [installed,label,status+development].join(' ');
}

export type SeenBuild={v:string;key?:string;told:boolean;pending?:string[];seen?:string[]};
export type BundledRelease={version:string;items:string[]};
export function installedBuildKey(version:string,nativeBuild:string|null,identity:BuildIdentity|null){
 return [version,nativeBuild??'unknown',identity?.sha??'',identity?.run??''].join(':');
}
/** A same-version rebuild must not repeat a marketing changelog as if it were new. */
export function installationNews(previous:SeenBuild,key:string,version:string,releases:BundledRelease[],existing:boolean):string[]{
 const exact=releases.find(r=>r.version===version);
 if(previous.key===key){if(previous.told)return [];return Array.isArray(previous.pending)?previous.pending.filter(x=>typeof x==='string').slice(0,100):exact?[...exact.items]:[];}
 if(!previous.v)return existing&&exact?[...exact.items]:[];
 if(previous.v===version){
  if(!previous.key)return [];
  if(previous.key!==key){
   // An over-the-air update at the same version: announce only release lines added since the last build (e.g. fixes).
   if(Array.isArray(previous.seen)&&exact){const seen=new Set(previous.seen);const fresh=exact.items.filter(i=>!seen.has(i));if(fresh.length)return fresh;}
   return ['A different native build is installed. Ask me to check for the latest published release.'];
  }
  return exact?[...exact.items]:[];
 }
 if(!versionValid(previous.v)||!versionValid(version))return [];
 const cmp=(a:string,b:string)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2];};
 return releases.filter(r=>versionValid(r.version)&&cmp(r.version,previous.v)>0&&cmp(r.version,version)<=0).flatMap(r=>r.items);
}

/** What the Alice server is actually running, compared with main. The server reports its deployed commit. */
export function gatewayReport(health:unknown,main:string|null){
 const sha=(health as {version?:{sha?:unknown}}|null)?.version?.sha;
 if(health===null)return 'I could not reach the Alice server to read its version.';
 if(!shaValid(sha))return 'The Alice server did not report which version it is running.';
 return 'The Alice server is running source '+sha.slice(0,7)+(main?(main===sha?', which matches main.':'; main is '+main.slice(0,7)+', so server changes since then may not be deployed yet.'):'.');
}
