import test from 'node:test';
import assert from 'node:assert/strict';
import {OTA_AUTO_INTERVAL_MS,otaSummary,shouldAutoCheck} from '../src/otaCore';
import {gatewayReport} from '../src/updateStatusCore';

test('automatic code update checks are spaced out and respect privacy', () => {
 assert.equal(shouldAutoCheck(null,1000,false),true);
 assert.equal(shouldAutoCheck(1000,1000+OTA_AUTO_INTERVAL_MS-1,false),false);
 assert.equal(shouldAutoCheck(1000,1000+OTA_AUTO_INTERVAL_MS,false),true);
 assert.equal(shouldAutoCheck(5000,1000,false),true); // clock moved back
 assert.equal(shouldAutoCheck(null,1000,true),false);
});

test('code update status reads plainly', () => {
 const base={enabled:true,embedded:true,createdAt:null,runtime:'1',ready:false,emergency:false,lastError:null,lastCheck:null};
 assert.equal(otaSummary({...base,enabled:false}),'Over-the-air code updates are not active in this build.');
 assert.equal(otaSummary(base),'Running the code that came with this install (runtime 1).');
 assert.match(otaSummary({...base,embedded:false,createdAt:'2026-12-12T01:00:00.000Z',ready:true}),/code update from 2026-12-12 \(runtime 1\)\. A newer code update is downloaded/);
 assert.match(otaSummary({...base,lastCheck:1}),/No newer code update/);
 assert.match(otaSummary({...base,lastCheck:1,lastError:'x'}),/check failed/);
 assert.match(otaSummary({...base,emergency:true}),/failed to start/);
});

test('server version is reported against main, never guessed', () => {
 const a='a'.repeat(40),b='b'.repeat(40);
 assert.match(gatewayReport({version:{sha:a}},a),/aaaaaaa, which matches main/);
 assert.match(gatewayReport({version:{sha:a}},b),/main is bbbbbbb/);
 assert.match(gatewayReport({version:{sha:null}},a),/did not report/);
 assert.match(gatewayReport({ok:true},a),/did not report/);
 assert.match(gatewayReport(null,a),/could not reach/);
});
