import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrainingStore} from '../src/trainingImportStore';
const now=Date.parse('2026-12-10T12:00:00Z');
const payload=(stamp:string,name='Legs')=>JSON.stringify({app:'Repwright Training',version:1,exported:stamp,state:{activeProgramId:'x',startDate:'2026-12-01',profile:'private'},programs:[{id:'x',name:'Plan',weeksTotal:4,blocks:[]}],sessions:[{name,start:now-86400000,setCount:8}],meals:{secret:'private'}});
const first=payload('2026-12-10T09:00:00Z'),second=payload('2026-12-10T10:00:00Z'),third=payload('2026-12-10T11:00:00Z');
function setup(initial:string|null=null){
 let raw=initial,rev=0,writes=0,fail=false,events=0;
 const store=createTrainingStore({read:async()=>raw,write:async v=>{if(fail)throw Error('disk error');raw=v;writes++;},clear:async()=>{raw=null;}},()=>rev,()=>now);
 store.on(()=>{events++;});
 return {store,raw:()=>raw,writes:()=>writes,events:()=>events,switch:()=>{rev++;},fail:()=>{fail=true;}};
}
test('preview does not write; confirm stores only reduced fields and duplicate is not written twice',async()=>{
 const h=setup(),p=await h.store.preview(first);assert.equal(p.decision,'new');assert.equal(h.raw(),null);assert.equal(h.events(),0);
 await h.store.save(p);assert.equal(h.writes(),1);assert.equal(h.events(),1);assert.doesNotMatch(h.raw()!,/private|meals|profile/);
 await h.store.save(p);assert.equal(h.writes(),1);
});
test('two previews cannot silently overwrite intervening imports',async()=>{
 const h=setup(first),a=await h.store.preview(second),b=await h.store.preview(third);
 const results=await Promise.allSettled([h.store.save(a),h.store.save(b)]);
 assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(h.writes(),1);
 assert.equal((await h.store.read())?.summary.exported,'2026-12-10T10:00:00.000Z');
});
test('corrupt or JSON null storage is preserved until explicit clear',async()=>{
 for(const raw of ['broken','null']){
  const h=setup(raw);await assert.rejects(h.store.preview(first));assert.equal(h.raw(),raw);assert.equal(h.writes(),0);
  await h.store.clear();assert.equal(h.raw(),null);const p=await h.store.preview(first);await h.store.save(p);assert.equal(h.writes(),1);
 }
});
test('context switch invalidates stale preview and in-flight read before write',async()=>{
 const h=setup(first),p=await h.store.preview(second);h.switch();await assert.rejects(h.store.save(p),/context changed/i);assert.equal(h.writes(),0);
 let release!:(s:string)=>void,rev=0,writes=0;
 const store=createTrainingStore({read:()=>new Promise(r=>{release=r;}),write:async()=>{writes++;},clear:async()=>{}},()=>rev,()=>now);
 const pending=store.preview(second);await Promise.resolve();rev++;release(first);await assert.rejects(pending,/context changed/i);assert.equal(writes,0);
});
test('failed write is reported and not published as success',async()=>{
 const h=setup(first),p=await h.store.preview(second);h.fail();await assert.rejects(h.store.save(p),/disk error/);assert.equal(h.raw(),first);assert.equal(h.events(),0);
});
