import test from 'node:test';
import assert from 'node:assert/strict';
import {createNovaGridSettlementRuntime} from '../public/wallet-settlement-runtime.mjs';

const ORIGIN='https://novagrid-canary.vercel.app';
const WALLET='CpLcbMwPj8bBLXWKBu3koYpTTbPY8r8Sbzafi1Uk3eK7';
const SIGNATURE='4'.repeat(64);

test('Wave Claims stay direct and pass authenticated run identity while wrapper sync is enabled',async()=>{
 const calls={auth:0,issue:0,reread:0,trusted:0,wrapper:0,direct:0,send:0};
 const waves=[];
 const provider={async signMessage(){return new Uint8Array(64).fill(1)},async signTransaction(){return {_signedBytes:new Uint8Array([1])}}};
 const runtime=createNovaGridSettlementRuntime({
  root:{location:{protocol:'https:',origin:ORIGIN},navigator:{locks:{request:async(_n,fn)=>fn()}}},
  config:{enabled:true,killSwitch:false,productionOrigin:ORIGIN,verifierOrigin:ORIGIN,wrapperSyncEnabled:true},
  adapters:{
   now:()=>1_000,
   wallet:{getState:()=>({connected:true,address:WALLET,network:'X1 Mainnet'}),getProvider:()=>provider},
   session:{readCanonical:async()=>({address:'session'})},
   auth:{requestMessage:async()=>{calls.auth++;return {player:WALLET,wave:1,nonceId:'n',messageBytes:new Uint8Array([1]),expiresAt:2_000}},exchange:async()=>({player:WALLET,wave:1,accessToken:'a',challengeId:'c',runId:'11'.repeat(32),aiSeed:'s',expiresAt:2_000})},
   verifier:{async issueClaim({wave}){calls.issue++;return {status:'issued',kind:'claim',identity:`claim-${wave}`,fingerprint:`digest-${wave}`,wave,expiresAt:2_000}},async rereadVoucher(value){calls.reread++;return value}},
   trusted:{async reread(){calls.trusted++;return {}}},
   preparer:{async prepareClaimTransaction(){calls.wrapper++;return {kind:'claim'}},async prepareDirectClaimTransaction({player,wave,identity,runId,wrapperSyncEnabled}){calls.direct++;waves.push(wave);assert.equal(player,WALLET);assert.match(identity,/^claim-/);assert.equal(runId,'11'.repeat(32));assert.equal(wrapperSyncEnabled,true);return {kind:'claim'} }},
   chain:{simulate:async()=>({ok:true}),inspectSigned:async()=>({messageMatches:true,signature:SIGNATURE,signedBytes:new Uint8Array([1]),verification:{kind:'claim-direct'}}),async sendOnce(){calls.send++;return SIGNATURE},finalized:async()=>({status:'finalized',signature:SIGNATURE})},
   recovery:{write(){},clear(){}},review:async()=>true,
  },
 });
 await runtime.activate({wave:1});
 await runtime.verifyClaim({wave:1,transcript:'[]'});
 await runtime.claim();
 await runtime.verifyClaim({wave:2,transcript:'[3,2,3]'});
 await runtime.claim();
 assert.deepEqual(waves,[1,2]);
 assert.deepEqual(calls,{auth:1,issue:2,reread:0,trusted:0,wrapper:0,direct:2,send:2});
});

test('paid Continue uses the proven direct MoltWing transaction with no verifier voucher or wrapper CPI',async()=>{
 const calls={issueContinue:0,reread:0,trusted:0,wrapper:0,direct:0,send:0};
 const provider={async signMessage(){return new Uint8Array(64).fill(1)},async signTransaction(){return {_signedBytes:new Uint8Array([1])}}};
 const runtime=createNovaGridSettlementRuntime({
  root:{location:{protocol:'https:',origin:ORIGIN},navigator:{locks:{request:async(_n,fn)=>fn()}}},
  config:{enabled:true,killSwitch:false,productionOrigin:ORIGIN,verifierOrigin:ORIGIN},
  adapters:{
   now:()=>1_000,wallet:{getState:()=>({connected:true,address:WALLET,network:'X1 Mainnet'}),getProvider:()=>provider},session:{readCanonical:async()=>({address:'session'})},
   auth:{requestMessage:async()=>({player:WALLET,wave:3,nonceId:'n',messageBytes:new Uint8Array([1]),expiresAt:2_000}),exchange:async()=>({player:WALLET,wave:3,accessToken:'a',challengeId:'challenge-3',runId:'11'.repeat(32),aiSeed:'s',expiresAt:2_000})},
   verifier:{async issueContinue(){calls.issueContinue++;throw new Error('must not issue Continue voucher')},async rereadVoucher(){calls.reread++},async createWaveChallenge(){return {wave:3,challengeId:'challenge-3b',aiSeed:'t'}}},
   trusted:{async reread(){calls.trusted++}},
   preparer:{async prepareContinueTransaction(){calls.wrapper++;return {kind:'continue'}},async prepareDirectContinueTransaction({player,wave,identity}){calls.direct++;assert.equal(player,WALLET);assert.equal(wave,3);assert.equal(identity,'continue:challenge-3');return {kind:'continue'}}},
   chain:{simulate:async()=>({ok:true}),inspectSigned:async()=>({messageMatches:true,signature:SIGNATURE,signedBytes:new Uint8Array([1]),verification:{kind:'continue-direct'}}),async sendOnce(){calls.send++;return SIGNATURE},finalized:async()=>({status:'finalized',signature:SIGNATURE})},
   recovery:{write(){},clear(){}},review:async()=>true,
  },
 });
 await runtime.activate({wave:3});
 const result=await runtime.continueWave(3);
 assert.equal(result.status,'finalized');
 assert.deepEqual(calls,{issueContinue:0,reread:0,trusted:0,wrapper:0,direct:1,send:1});
});
