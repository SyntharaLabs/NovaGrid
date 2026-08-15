import test from 'node:test';
import assert from 'node:assert/strict';
import {createVerifierHttpAdapter} from '../public/browser-production.mjs';

test('get and voucher reread send the run bearer and use dedicated routes',async()=>{
  const requests=[];
  const fetchImpl=async(_url,options)=>{requests.push({headers:options.headers,body:JSON.parse(options.body)});const route=requests.at(-1).body.route;return {ok:true,json:async()=>route==='getChallenge'?{wave:2,challengeId:'c',aiSeed:Buffer.alloc(32).toString('base64')}:{status:'issued',kind:'continue',identity:'1'.repeat(64),digest:'2'.repeat(64)}}};
  const adapter=createVerifierHttpAdapter({root:{location:{origin:'https://nova.test'}},fetchImpl,apiBase:'/api/novagrid/v1'});
  await adapter.getChallenge({accessToken:'run-token',challengeId:'c'});
  await adapter.rereadVoucher({kind:'continue',wave:2,challengeId:'c',playerMoves:[3],identity:'1'.repeat(64),fingerprint:'2'.repeat(64)},{accessToken:'run-token'});
  assert.deepEqual(requests.map(x=>x.body.route),['getChallenge','rereadVoucher']);
  assert.deepEqual(requests.map(x=>x.headers.authorization),['Bearer run-token','Bearer run-token']);
});

test('wave rotation replaces the prior bearer with the silently renewed bearer',async()=>{
  const requests=[],player='11111111111111111111111111111111',seed=Buffer.alloc(32).toString('base64');
  const fetchImpl=async(_url,options)=>{const body=JSON.parse(options.body);requests.push({body,authorization:options.headers.authorization});const values={createAuthNonce:{wave:1,nonceId:'n',message:Buffer.from('auth').toString('base64')},authenticateChallenge:{wave:1,challengeId:'c1',aiSeed:seed,accessToken:'wave-1-token'},createWaveChallenge:{wave:2,challengeId:'c2',aiSeed:seed,accessToken:'wave-2-token',accessExpiresAtSlot:'999'}};return {ok:true,json:async()=>values[body.route]}};
  const adapter=createVerifierHttpAdapter({root:{location:{origin:'https://nova.test'}},fetchImpl,apiBase:'/api/novagrid/v1'});
  await adapter.requestMessage({player,wave:1});await adapter.exchange({player,signature:new Uint8Array(64)});
  const next=await adapter.createWaveChallenge({wave:2,previousChallengeId:'c1'});
  assert.equal(next.accessToken,'wave-2-token');assert.equal(requests.at(-1).authorization,'Bearer wave-1-token');
});
