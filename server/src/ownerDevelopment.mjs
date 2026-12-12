import { timingSafeEqual, createHash } from 'node:crypto';

// Separate owner credential. Never accept an install identifier, voice claim,
// model-generated role, or client-side settings as proof of ownership.
export function ownerAuthorized(header, secret=process.env.ALICE_OWNER_DEVELOPMENT_SECRET){
 if(typeof secret!=='string'||secret.length<32||typeof header!=='string'||header.length>1024)return false;
 const m=/^Bearer ([^\s]+)$/.exec(header);
 if(!m)return false;
 const digest=value=>createHash('sha256').update(value).digest();
 return timingSafeEqual(digest(m[1]),digest(secret));
}
export function selectUpgrades(catalog, selection){
 if(!Array.isArray(catalog)||catalog.length<1||catalog.length>50)return null;
 if(catalog.some(item=>!item||typeof item.id!=='string'||!/^[a-z0-9-]{1,64}$/.test(item.id)))return null;
 if(new Set(catalog.map(item=>item.id)).size!==catalog.length)return null;
 if(selection==='all')return catalog.map(item=>item.id);
 if(!Array.isArray(selection)||!selection.length||selection.length>catalog.length)return null;
 if(selection.some(n=>!Number.isInteger(n)||n<1||n>catalog.length))return null;
 return [...new Set(selection)].map(n=>catalog[n-1].id);
}
// Dispatch is deliberately disabled until a separately secured worker, durable
// queue, spending ceiling and reviewed release policy are configured.
export function developmentDispatchEnabled(){return false;}
