import test from 'node:test';
import assert from 'node:assert/strict';
import {createNovaGridSettlementRuntime} from '../public/wallet-settlement-runtime.mjs';

const ORIGIN='https://novagrid-canary.vercel.app';
const WALLET='oKaj53cTHEXWwraNim86KQMxaHmTCHxUoCkG7kC7vrJ';
const SIGNATURE='3'.repeat(64);

function fixture({invalid=false}={}){
  const counts={sign:0,inspect:0,writes:0,sends:0,finalized:0,clears:0},phases=[];
  let pending=null;
  const provider={
    async signMessage(){return new Uint8Array(64).fill(1)},
    async signTransaction(){counts.sign++;return {_signedBytes:new Uint8Array([7,8,9])}},
  };
  const issuance=Object.freeze({status:'issued',kind:'claim',wave:1,identity:'claim-runtime-1',fingerprint:'voucher-runtime-1'});
  const root={location:{protocol:'https:',origin:ORIGIN},navigator:{locks:{request:async(_name,operation)=>operation()}}};
  const runtime=createNovaGridSettlementRuntime({root,config:{enabled:true,killSwitch:false,productionOrigin:ORIGIN,verifierOrigin:ORIGIN},adapters:{
    now:()=>1_000,
    wallet:{getState:()=>({connected:true,address:WALLET,network:'X1 Mainnet'}),getProvider:()=>provider},
    session:{readCanonical:async()=>({address:'session'})},
    auth:{
      requestMessage:async({player,wave})=>({player,wave,nonceId:'nonce-runtime',messageBytes:new Uint8Array([1]),expiresAt:2_000}),
      exchange:async()=>({player:WALLET,wave:1,accessToken:'access-runtime',challengeId:'challenge-runtime',aiSeed:'seed-runtime',expiresAt:2_000}),
    },
    verifier:{issueClaim:async()=>issuance,rereadVoucher:async()=>issuance},
    trusted:{reread:async()=>({version:8})},
    preparer:{prepareClaimTransaction:async()=>({kind:'claim'})},
    chain:{
      simulate:async()=>({ok:true,error:null,logs:[],unitsConsumed:1}),
      async inspectSigned(){counts.inspect++;if(invalid)throw new Error('Wallet fee-payer signature verification failed');return {messageMatches:true,signature:SIGNATURE,signedBytes:new Uint8Array([7,8,9]),verification:{kind:'claim'}}},
      async sendOnce(){counts.sends++;return SIGNATURE},
      async finalized(signature,{onProgress}={}){counts.finalized++;onProgress?.('confirmed');return {status:'finalized',signature}},
    },
    recovery:{write(value){counts.writes++;pending=value},read(){return pending},clear(){counts.clears++;pending=null}},
    review:async()=>true,
    onState:state=>phases.push(state.phase),
  }});
  return {runtime,counts,phases,getPending:()=>pending};
}

async function ready(runtime){
  await runtime.activate({wave:1});
  await runtime.verifyClaim({wave:1,transcript:'[]'});
}

test('invalid signed transaction causes zero persistence and zero submission',async()=>{
  const {runtime,counts}=fixture({invalid:true});
  await ready(runtime);
  await assert.rejects(runtime.claim(),/signature verification failed/i);
  assert.deepEqual(counts,{sign:1,inspect:1,writes:0,sends:0,finalized:0,clears:0});
});

test('valid canonical signed transaction is persisted and submitted exactly once',async()=>{
  const {runtime,counts,phases,getPending}=fixture();
  await ready(runtime);
  const result=await runtime.claim();
  assert.deepEqual(result,{status:'finalized',signature:SIGNATURE});
  assert.equal(getPending().phase,'finalized');
  assert.deepEqual(phases.slice(-3),['submitted','confirmed','finalized']);
  assert.deepEqual(counts,{sign:1,inspect:1,writes:3,sends:1,finalized:1,clears:0});
  assert.equal(runtime.ackFinalized(SIGNATURE),true);
  assert.equal(getPending(),null);
  assert.deepEqual(counts,{sign:1,inspect:1,writes:3,sends:1,finalized:1,clears:1});
});
