/** Serialize calendar writes initiated by Alice. External calendar clients may still change events. */
let tail:Promise<unknown>=Promise.resolve();
export function calendarWrite<T>(fn:()=>Promise<T>):Promise<T>{
 const next=tail.then(fn,fn);tail=next.catch(()=>undefined);return next;
}
