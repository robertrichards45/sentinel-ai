/** Named companion portal links are owner-configured launch targets, not authenticated API integrations. */
export type PortalId='va'|'mcpd';
export function portalId(name:string):PortalId|null{
  const n=name.trim().toLowerCase().replace(/\s+/g,' ');
  if(['va assistance','vet assistance','veteran benefits assistance','va portal'].includes(n))return 'va';
  if(['mcpd','mcpd assistance','mcpd portal','watch command'].includes(n))return 'mcpd';
  return null;
}
export const portalLabel=(id:PortalId)=>id==='va'?'VA Assistance':'MCPD Assistance';
export function safePortalUrl(raw:unknown):string|null{
  if(typeof raw!=='string'||raw.length>500||/[\x00-\x20\x7f\\]/.test(raw.trim()))return null;
  try{const u=new URL(raw.trim());if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.search||u.hash)return null;return u.href;}catch{return null;}
}
