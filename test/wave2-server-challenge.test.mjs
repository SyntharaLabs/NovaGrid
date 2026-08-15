import test from 'node:test';
import assert from 'node:assert/strict';
import {createNovaGridSettlementRuntime} from '../public/wallet-settlement-runtime.mjs';

const ORIGIN='https://nova.test',WALLET='CpLcbMwPj8bBLXWKBu3koYpTTbPY8r8Sbzafi1Uk3eK7';
test('Wave 2 Continue is issued against the exact rotated server challenge',async()=>{
  let issueInput;
  const provider={signMessage:async()=>new Uint8Array(64)};
  const runtime=createNovaGridSettlementRuntime({root:{location:{protocol:'https:',origin:ORIGIN},navigator:{locks:{request:async(_n,fn)=>fn()}}},config:{enabled:true,killSwitch:false,productionOrigin:ORIGIN,verifierOrigin:ORIGIN},adapters:{
    now:()=>1_000,wallet:{getState:()=>({connected:true,address:WALLET,network:'X1 Mainnet'}),getProvider:()=>provider},session:{readCanonical:async()=>({})},
    auth:{requestMessage:async()=>({player:WALLET,wave:1,nonceId:'n',messageBytes:new Uint8Array([1]),expiresAt:2_000}),exchange:async()=>({player:WALLET,wave:1,accessToken:'bearer',challengeId:'wave-1',runId:'run',aiSeed:'seed-1',expiresAt:2_000})},
    verifier:{createWaveChallenge:async input=>({wave:2,challengeId:'wave-2-server',runId:'run',aiSeed:'seed-2',accessToken:'bearer-2'}),issueContinue:async input=>{issueInput=input;return {status:'issued',kind:'continue',wave:2,identity:'continue-2',fingerprint:'digest-2'}}},
  }});
  await runtime.activate({wave:1});await runtime.createWaveChallenge({wave:2});await runtime.verifyContinue({wave:2,transcript:'[3,2]'});
  assert.equal(issueInput.challengeId,'wave-2-server');assert.equal(issueInput.accessToken,'bearer-2');
});

test('verified draw rematch consumes and rotates the exact current wave challenge',async()=>{
  const rotations=[],issues=[],provider={signMessage:async()=>new Uint8Array(64)};
  const runtime=createNovaGridSettlementRuntime({root:{location:{protocol:'https:',origin:ORIGIN},navigator:{locks:{request:async(_n,fn)=>fn()}}},config:{enabled:true,killSwitch:false,productionOrigin:ORIGIN,verifierOrigin:ORIGIN},adapters:{
    now:()=>1_000,wallet:{getState:()=>({connected:true,address:WALLET,network:'X1 Mainnet'}),getProvider:()=>provider},session:{readCanonical:async()=>({})},
    auth:{requestMessage:async()=>({player:WALLET,wave:1,nonceId:'n',messageBytes:new Uint8Array([1]),expiresAt:2_000}),exchange:async()=>({player:WALLET,wave:1,accessToken:'bearer',challengeId:'wave-1',runId:'run',aiSeed:'seed-1',expiresAt:2_000})},
    verifier:{createWaveChallenge:async input=>{rotations.push(input);return {wave:input.wave,challengeId:`wave-${input.wave}-${rotations.length}`,runId:'run',aiSeed:`seed-${input.wave}-${rotations.length}`,accessToken:`bearer-${rotations.length}`}},issueContinue:async input=>{issues.push(input);return {status:'free_retry',wave:input.wave}}},
  }});
  await runtime.activate({wave:1});await runtime.createWaveChallenge({wave:7});const next=await runtime.freeRetry({wave:7,transcript:'draw-transcript'});
  assert.equal(issues[0].wave,7);assert.equal(issues[0].challengeId,'wave-7-1');
  assert.equal(rotations[1].wave,7);assert.equal(rotations[1].previousChallengeId,'wave-7-1');assert.equal(next.challenge.wave,7);
});

test('fresh startup rejects any server attempt to substitute a historical Wave 2 run',async()=>{
  let signCalls=0;const provider={signMessage:async()=>{signCalls++;return new Uint8Array(64)}};
  const runtime=createNovaGridSettlementRuntime({root:{location:{protocol:'https:',origin:ORIGIN},navigator:{locks:{request:async(_n,fn)=>fn()}}},config:{enabled:true,killSwitch:false,productionOrigin:ORIGIN,verifierOrigin:ORIGIN},adapters:{
    now:()=>1_000,wallet:{getState:()=>({connected:true,address:WALLET,network:'X1 Mainnet'}),getProvider:()=>provider},session:{readCanonical:async()=>({})},
    auth:{requestMessage:async()=>({player:WALLET,wave:2,nonceId:'historical',messageBytes:new Uint8Array([1]),expiresAt:2_000}),exchange:async()=>({player:WALLET,wave:2,accessToken:'bearer',challengeId:'wave-2-old',runId:'prior-run',aiSeed:'seed-2',expiresAt:2_000})},verifier:{},
  }});
  await assert.rejects(runtime.activate({wave:1}),/authentication challenge is invalid/);
  assert.equal(signCalls,0);
});
