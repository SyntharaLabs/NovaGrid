import test from 'node:test';
import assert from 'node:assert/strict';
import {createNovaGridSettlementRuntime} from '../public/wallet-settlement-runtime.mjs';
import {recoveryAdapter} from '../public/browser-production.mjs';

const ORIGIN='https://novagrid-canary.vercel.app';
const WALLET='G8v6h13zYfXgRFYdPomm5j147AdWs9ePjcS1EQbnxqUL';
const SIGNATURE='5'.repeat(64);

function fixture({finalizedFails=true,recoveryFinalizedSucceeds=false,status='finalized',onState}={}){
  let pending=null;
  const counts={sign:0,send:0,finalized:0,status:0,verify:0,clear:0};
  const provider={
    async signMessage(){return new Uint8Array(64).fill(1)},
    async signTransaction(){counts.sign++;return {_signedBytes:new Uint8Array([7])}},
  };
  const issuance={status:'issued',kind:'claim',wave:1,identity:'claim-mobile-1',fingerprint:'digest-mobile-1'};
  const runtime=createNovaGridSettlementRuntime({
    root:{location:{protocol:'https:',origin:ORIGIN},navigator:{locks:{request:async(_n,fn)=>fn()}}},
    config:{enabled:true,killSwitch:false,productionOrigin:ORIGIN,verifierOrigin:ORIGIN},
    adapters:{
      now:()=>1_000,onState,
      wallet:{getState:()=>({connected:true,address:WALLET,network:'X1 Mainnet'}),getProvider:()=>provider},
      session:{readCanonical:async()=>({address:'session'})},
      auth:{requestMessage:async()=>({player:WALLET,wave:1,nonceId:'n',messageBytes:new Uint8Array([1]),expiresAt:2_000}),exchange:async()=>({player:WALLET,wave:1,accessToken:'a',challengeId:'c',aiSeed:'s',expiresAt:2_000})},
      verifier:{issueClaim:async()=>issuance},
      preparer:{prepareDirectClaimTransaction:async()=>({kind:'claim'})},
      chain:{
        simulate:async()=>({ok:true}),
        inspectSigned:async()=>({messageMatches:true,signature:SIGNATURE,signedBytes:new Uint8Array([7]),verification:{kind:'claim-direct',wave:1}}),
        async sendOnce(){counts.send++;return SIGNATURE},
        async finalized(){counts.finalized++;if(finalizedFails&&!(recoveryFinalizedSucceeds&&counts.finalized>1))throw new TypeError('Load failed');return {status:'finalized',signature:SIGNATURE}},
        async status(){counts.status++;return {status,signature:SIGNATURE}},
        async verifyFinalized(){counts.verify++;return {status:'verified'}},
      },
      recovery:{read:()=>pending,write:value=>{pending=value},clear:()=>{counts.clear++;pending=null}},
      review:async()=>true,
    },
  });
  return {runtime,counts,getPending:()=>pending};
}

test('post-submit confirmation load failure remains unresolved and never permits a second submission',async()=>{
  const {runtime,counts,getPending}=fixture();
  await runtime.activate({wave:1});
  await runtime.verifyClaim({wave:1,transcript:'[]'});
  await assert.rejects(runtime.claim(),/verification pending.*Load failed/i);
  assert.equal(runtime.snapshot().phase,'unresolved');
  assert.equal(runtime.snapshot().signature,SIGNATURE);
  assert.equal(getPending().phase,'submitted');
  assert.deepEqual(counts,{sign:1,send:1,finalized:1,status:0,verify:0,clear:0});
});

test('confirmed read-only recovery keeps polling the preserved signature through finalization without rebroadcast',async()=>{
  const phases=[];
  const {runtime,counts,getPending}=fixture({status:'confirmed',recoveryFinalizedSucceeds:true,onState:state=>phases.push(state.phase)});
  await runtime.activate({wave:1});
  await runtime.verifyClaim({wave:1,transcript:'[]'});
  await assert.rejects(runtime.claim(),/verification pending/i);
  const recovered=await runtime.recoverPending();
  assert.deepEqual(recovered,{status:'finalized',signature:SIGNATURE,kind:'claim',wave:1,runId:''});
  assert.equal(getPending().phase,'finalized');
  assert.ok(phases.includes('confirmed'));
  assert.equal(phases.at(-1),'finalized');
  assert.deepEqual(counts,{sign:1,send:1,finalized:2,status:1,verify:0,clear:0});
});

test('status recovery verifies the preserved finalized Claim without signing or rebroadcasting',async()=>{
  const {runtime,counts,getPending}=fixture();
  await runtime.activate({wave:1});
  await runtime.verifyClaim({wave:1,transcript:'[]'});
  await assert.rejects(runtime.claim(),/verification pending/i);
  const recovered=await runtime.recoverPending();
  assert.deepEqual(recovered,{status:'finalized',signature:SIGNATURE,kind:'claim',wave:1,runId:''});
  assert.equal(runtime.snapshot().phase,'finalized');
  assert.equal(runtime.snapshot().kind,'claim');
  assert.equal(runtime.snapshot().wave,1);
  assert.equal(getPending().phase,'finalized');
  assert.equal(runtime.ackFinalized(SIGNATURE),true);
  assert.equal(getPending(),null);
  assert.deepEqual(counts,{sign:1,send:1,finalized:1,status:1,verify:1,clear:1});
});

test('a UI observer failure after finalization cannot erase the recoverable receipt',async()=>{
  const {runtime,counts,getPending}=fixture({finalizedFails:false,onState:state=>{if(state.phase==='finalized')throw new TypeError('Promise was rejected because the browsing context is going away')}});
  await runtime.activate({wave:1});
  await runtime.verifyClaim({wave:1,transcript:'[]'});
  assert.deepEqual(await runtime.claim(),{status:'finalized',signature:SIGNATURE});
  assert.equal(runtime.snapshot().phase,'finalized');
  assert.equal(getPending().phase,'finalized');
  assert.deepEqual(counts,{sign:1,send:1,finalized:1,status:0,verify:0,clear:0});
});

test('finalized receipt survives navigation until the success UI explicitly acknowledges it',async()=>{
  const {runtime,counts,getPending}=fixture({finalizedFails:false});
  await runtime.activate({wave:1});
  await runtime.verifyClaim({wave:1,transcript:'[]'});
  const finalized=await runtime.claim();
  assert.deepEqual(finalized,{status:'finalized',signature:SIGNATURE});
  assert.equal(getPending().phase,'finalized');
  const recovered=await runtime.recoverPending();
  assert.deepEqual(recovered,{status:'finalized',signature:SIGNATURE,kind:'claim',wave:1,runId:''});
  assert.equal(counts.status,0,'a persisted finalized receipt must not require another status lookup');
  assert.equal(runtime.ackFinalized(SIGNATURE),true);
  assert.equal(getPending(),null);
  assert.equal(counts.clear,1);
});

function staleRecordFixture(record){
  let pending=record;
  const quarantined=[];
  const calls={connect:0,sign:0,send:0,status:0};
  const provider={};
  const runtime=createNovaGridSettlementRuntime({
    root:{location:{protocol:'https:',origin:ORIGIN},navigator:{locks:{request:async(_name,fn)=>fn()}}},
    config:{enabled:true,killSwitch:false,productionOrigin:ORIGIN,verifierOrigin:ORIGIN},
    adapters:{
      wallet:{getState:()=>({connected:true,address:WALLET,network:'X1 Mainnet'}),getProvider:()=>provider},
      chain:{status:async()=>{calls.status++;throw new Error('must not query a foreign or malformed receipt')}},
      recovery:{
        read:()=>pending,
        quarantine:(value,reason)=>{quarantined.push({value,reason});pending=null},
        clear:()=>{throw new Error('stale records must be quarantined, not silently deleted')},
      },
      onState:()=>{},
    },
  });
  return {runtime,calls,quarantined,getPending:()=>pending};
}

test('a valid pending signature for another wallet is quarantined and cannot block explicit Backpack selection',async()=>{
  const foreign={version:1,phase:'submitted',kind:'claim',address:'H'.repeat(44),signature:'4'.repeat(64),identity:'old-claim',verification:{wave:4}};
  const {runtime,calls,quarantined,getPending}=staleRecordFixture(foreign);
  assert.equal(await runtime.recoverPending(),null);
  assert.equal(getPending(),null);
  assert.deepEqual(quarantined,[{value:foreign,reason:'wallet-mismatch'}]);
  assert.deepEqual(calls,{connect:0,sign:0,send:0,status:0});
});

test('a malformed active record is quarantined without signing, submission, or chain lookup',async()=>{
  const malformed={version:1,phase:'submitted',kind:'claim',address:WALLET,signature:''};
  const {runtime,calls,quarantined,getPending}=staleRecordFixture(malformed);
  assert.equal(await runtime.recoverPending(),null);
  assert.equal(getPending(),null);
  assert.deepEqual(quarantined,[{value:malformed,reason:'invalid-record'}]);
  assert.deepEqual(calls,{connect:0,sign:0,send:0,status:0});
});

test('browser recovery quarantine preserves the exact stale record and removes only the active lock',()=>{
  const values=new Map();
  const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
  const adapter=recoveryAdapter(storage);
  const stale={version:1,phase:'submitted',kind:'claim',address:'H'.repeat(44),signature:'4'.repeat(64),identity:'old-claim',verification:{wave:4},signedBytes:new Uint8Array([1,2,3])};
  adapter.write(stale);
  adapter.quarantine(adapter.read(),'wallet-mismatch');
  assert.equal(values.has('nova-grid-pending-settlement-v1'),false);
  const preserved=JSON.parse(values.get('nova-grid-pending-settlement-quarantine-v1'));
  assert.equal(preserved.length,1);
  assert.equal(preserved[0].reason,'wallet-mismatch');
  assert.deepEqual(preserved[0].record,{...stale,signedBytes:'AQID'});
});
