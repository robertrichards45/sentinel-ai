import test from 'node:test';
import assert from 'node:assert/strict';
import {runCouncil,councilCost,CouncilRole} from '../src/councilCore';
const answer=(role:CouncilRole)=>({text:'Result '+role,provider:'mock',model:'test',costUsd:role==='council'?null:0.001});
test('Council runs independent requests then bounded synthesis with explicit provenance',async()=>{
 const calls:{role:CouncilRole;text:string;system:string}[]=[];
 const result=await runCouncil('Original question',async(role,system,text)=>{calls.push({role,system,text});return answer(role);},()=>true);
 assert.equal(result.status,'complete');assert.equal(result.attempts,3);
 assert.deepEqual(calls.map(c=>c.role),['planner','reviewer','council']);
 assert.equal(calls[0].text,calls[1].text);assert.deepEqual(JSON.parse(calls[2].text),{question:'Original question',planning:'Result planner',review:'Result reviewer'});
 assert.ok(calls.every(c=>c.system.includes('Do not execute')));
 assert.deepEqual(councilCost(result.receipts),{known:0.002,unknown:1,priced:2});
});
test('failure preserves successful work and never repeats or continues after failure',async()=>{
 let calls=0;const result=await runCouncil('Question',async role=>{calls++;if(role==='reviewer')throw Error('mock failure');return answer(role);},()=>true);
 assert.equal(result.status,'partial');assert.equal(calls,2);assert.equal(result.receipts.length,1);
});
test('cancellation during request discards late response and blocks subsequent requests',async()=>{
 let active=true,calls=0;const result=await runCouncil('Question',async role=>{calls++;active=false;return answer(role);},()=>active);
 assert.equal(result.status,'cancelled');assert.equal(calls,1);assert.equal(result.receipts.length,0);
});
test('invalid input and pre-start cancellation make no provider calls',async()=>{
 let calls=0;const runner=async(role:CouncilRole)=>{calls++;return answer(role);};
 await assert.rejects(runCouncil('x'.repeat(3001),runner,()=>true));
 assert.equal((await runCouncil('Question',runner,()=>false)).attempts,0);assert.equal(calls,0);
});
test('specialist outputs are capped and invalid estimates are unknown',async()=>{
 const result=await runCouncil('Question',async role=>({...answer(role),text:'x'.repeat(10000),costUsd:-1}),()=>true);
 assert.ok(result.receipts.every(r=>r.answer.text.length===2000));assert.equal(councilCost(result.receipts).unknown,3);
});

import {SingleFlight} from '../src/serverScopeCore';
test('gateway registration coalesces only same scope and clears failed flights',async()=>{
 const flight=new SingleFlight<string>();let calls=0,resolve!:(s:string)=>void;
 const a=flight.run('origin:1',()=>{calls++;return new Promise(r=>{resolve=r;});});
 const b=flight.run('origin:1',()=>{calls++;return Promise.resolve('wrong');});
 const c=flight.run('origin:2',async()=>{calls++;return 'other';});
 assert.equal(a,b);assert.equal(await c,'other');resolve('first');assert.equal(await a,'first');assert.equal(calls,2);
 await assert.rejects(flight.run('fail',async()=>{throw Error('expected');}));
 assert.equal(await flight.run('fail',async()=> 'retry'),'retry');
});
