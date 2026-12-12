/** Pure rules for over-the-air code updates (kept free of native imports so tests can run them). */
export const OTA_AUTO_INTERVAL_MS=6*60*60*1000;
export function shouldAutoCheck(last:number|null,now:number,blocked:boolean){
 return !blocked&&(last===null||now<last||now-last>=OTA_AUTO_INTERVAL_MS);
}
export type OtaView={enabled:boolean;embedded:boolean;createdAt:string|null;runtime:string|null;ready:boolean;emergency:boolean;lastError:string|null;lastCheck:number|null};
export function otaSummary(v:OtaView):string{
 if(!v.enabled)return 'Over-the-air code updates are not active in this build.';
 const parts=[(v.embedded?'Running the code that came with this install':'Running a code update from '+(v.createdAt?.slice(0,10)??'an unknown date'))+(v.runtime?' (runtime '+v.runtime+').':'.')];
 if(v.emergency)parts.push('The last code update failed to start, so I went back to the installed version.');
 if(v.ready)parts.push('A newer code update is downloaded. It applies the next time I restart.');
 else if(v.lastError)parts.push('The last code update check failed.');
 else if(v.lastCheck!==null)parts.push('No newer code update was found at the last check.');
 return parts.join(' ');
}
