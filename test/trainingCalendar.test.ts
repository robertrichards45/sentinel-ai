import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRepwright} from '../src/repwrightCore';
import {upcomingWorkouts,workoutCalendarService,checkedConflicts} from '../src/trainingCalendarCore';
const summary=parseRepwright(JSON.stringify({app:'Repwright Training',version:1,exported:'2026-12-01T12:00:00Z',state:{activeProgramId:'p',startDate:'2026-11-30'},programs:[{id:'p',name:'Plan',weeksTotal:4,blocks:[{name:'Block',weeks:[1,2,3,4],days:[{dow:1,name:'Legs'},{dow:1,name:'Legs'}]}]}],sessions:[]})).summary;
const now=new Date(2026,10,30,12);
const slot=upcomingWorkouts(summary,now,180,120,60)[0];
test('training calendar maps pre-cutoff times to following civil date and deduplicates names',()=>{
 assert.equal(slot.workoutDay,'2026-11-30');assert.equal(new Date(slot.start).getDate(),1);assert.equal(new Date(slot.start).getHours(),2);
 assert.equal(upcomingWorkouts(summary,now,180,120,60).length,2);
 assert.equal(upcomingWorkouts(summary,new Date(2026,10,28,12),0,1080,60)[0].workoutDay,'2026-11-30');
});
test('calendar conflict handling rejects malformed event coverage and allows adjacent slots',()=>{
 assert.throws(()=>checkedConflicts([{startDate:'bad',endDate:'bad'}],slot));
 assert.equal(checkedConflicts([{startDate:slot.start-3600000,endDate:slot.start}],slot).length,0);
 assert.equal(checkedConflicts([{title:slot.title,startDate:slot.start,endDate:slot.end}],slot)[0].duplicate,true);
});
function fixture(){
 let current='source',rev=1,clock=now.getTime(),writes=0,events:any[]=[],allowed=true,readError=false,beforeCreate:()=>void=()=>{};
 const service=workoutCalendarService({source:async()=>current,calendars:async()=>[{id:'cal',title:'Personal'}],events:async()=>{if(readError)throw Error('read failed');return events;},create:async(_id,_slot,guard)=>{beforeCreate();guard();writes++;},scope:()=>rev,allowed:()=>allowed,clock:()=>clock});
 return {service,writes:()=>writes,change:()=>{current='new';},switch:()=>{rev++;},pause:()=>{allowed=false;},expire:()=>{clock+=120000;},conflict:()=>{events=[{title:slot.title,startDate:slot.start,endDate:slot.end}];},fail:()=>{readError=true;},atDispatch:(fn:()=>void)=>{beforeCreate=fn;}};
}
test('preview is read only; confirmed free slot writes once',async()=>{const h=fixture(),p=await h.service.preview(slot,'source','cal');assert.equal(h.writes(),0);await h.service.save(p);assert.equal(h.writes(),1);});
test('late conflict, stale source, expiry, changed context or read failure all refuse writes',async()=>{
 for(const change of ['conflict','change','expire','switch','pause','fail'] as const){const h=fixture(),p=await h.service.preview(slot,'source','cal');h[change]();await assert.rejects(h.service.save(p));assert.equal(h.writes(),0);}
});
test('duplicate preview cannot be confirmed',async()=>{const h=fixture();h.conflict();const p=await h.service.preview(slot,'source','cal');assert.equal(p.conflicts[0].duplicate,true);await assert.rejects(h.service.save(p));assert.equal(h.writes(),0);});

test('same preview cannot be replayed or concurrently confirmed',async()=>{
 const h=fixture(),p=await h.service.preview(slot,'source','cal');
 const results=await Promise.allSettled([h.service.save(p),h.service.save(p)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(h.writes(),1);await assert.rejects(h.service.save(p));
});
test('unissued copies and failed confirmations require a new preview',async()=>{
 const h=fixture(),p=await h.service.preview(slot,'source','cal');
 await assert.rejects(h.service.save({...p}));assert.equal(h.writes(),0);
 h.fail();await assert.rejects(h.service.save(p));await assert.rejects(h.service.save(p),/already used/);
});
test('scope or expiry changes during final native lookup prevent dispatch',async()=>{
 for(const change of ['switch','pause','expire'] as const){
  const h=fixture(),p=await h.service.preview(slot,'source','cal');
  h.atDispatch(h[change]);await assert.rejects(h.service.save(p));assert.equal(h.writes(),0);
 }
});
