import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ownerAuthorized,selectUpgrades,developmentDispatchEnabled} from '../src/ownerDevelopment.mjs';
import {developmentQueue,validateProposal} from '../src/developmentQueue.mjs';
test('owner authorization fails closed and rejects install tokens',()=>{
 const secret='a'.repeat(48);
 assert.equal(ownerAuthorized('Bearer '+secret,secret),true);
 for(const token of [undefined,'Bearer fake.install-token','Bearer '+secret+'x',secret])assert.equal(ownerAuthorized(token,secret),false);
 assert.equal(ownerAuthorized('Bearer short','short'),false);
 assert.equal(developmentDispatchEnabled(),false);
});
test('durable approval supports new capabilities and rejects stale selection',()=>{
 const dir=mkdtempSync(join(tmpdir(),'alice-dev-'));
 try{
 const file=join(dir,'queue.json'),q=developmentQueue(file);
 const proposal={title:'Scheduling',goal:'Build recurring roster capabilities',kind:'new-capability',acceptance:['Offline schedule tests pass']};
 assert.equal(validateProposal({...proposal,acceptance:[]}),null);
 const first=q.propose([proposal,{...proposal,title:'Calendar'}]);
 assert.equal(q.approve(first.revision,[3]),null);
 assert.equal(q.approve(first.revision,[1,1]).jobs.length,1);
 assert.equal(q.approve(first.revision,'all').jobs.length,2);
 assert.equal(developmentQueue(file).snapshot().jobs.length,2);
 const next=q.propose([proposal]);
 assert.equal(q.approve(first.revision,'all'),null);
 assert.equal(q.approve(next.revision,[1]).dispatchEnabled,false);
 assert.equal(developmentQueue(file).snapshot().jobs.length,3);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('invalid selection and unconfigured queue fail closed',()=>{
 assert.equal(developmentQueue(''),null);
 assert.equal(selectUpgrades([{id:'one'}],[0]),null);
 assert.equal(selectUpgrades([{id:'one'},{id:'one'}],'all'),null);
});
