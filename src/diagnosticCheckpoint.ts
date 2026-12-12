export const PROBES=['server','microphone','speech recognition','calendar','reminders','location','contacts','notifications','wake recovery','glasses recovery'] as const;
export type Probe=typeof PROBES[number];
export type Checkpoint={active:Probe|null;quarantined:Probe[]};
export const emptyCheckpoint=():Checkpoint=>({active:null,quarantined:[]});
const valid=(p:unknown):p is Probe=>typeof p==='string'&&(PROBES as readonly string[]).includes(p);
export function recoverCheckpoint(raw:unknown):{state:Checkpoint;interrupted:Probe|null}{
 const r=raw as Partial<Checkpoint>|null;
 const interrupted=valid(r?.active)?r.active:null;
 const quarantined=Array.isArray(r?.quarantined)?r.quarantined.filter(valid):[];
 return {state:{active:null,quarantined:[...new Set([...quarantined,...(interrupted?[interrupted]:[])])]},interrupted};
}
export function beginProbe(state:Checkpoint,probe:Probe):Checkpoint|null{
 if(state.active||state.quarantined.includes(probe))return null;
 return {...state,active:probe};
}
export function finishProbe(state:Checkpoint,probe:Probe,uncertain=false):Checkpoint{
 if(state.active!==probe)return state;
 return {active:null,quarantined:uncertain?[...new Set([...state.quarantined,probe])]:state.quarantined};
}
