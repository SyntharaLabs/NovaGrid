import test from 'node:test';
import assert from 'node:assert/strict';
import {createNovaGridSettlementRuntime} from '../public/wallet-settlement-runtime.mjs';
import {createWalletSigningProviderFacade} from '../public/browser-production.mjs';

const ORIGIN='https://novagridx1.vercel.app';
const PLAYER='oKaj53cTHEXWwraNim86KQMxaHmTCHxUoCkG7kC7vrJ';
const MESSAGE=new Uint8Array([78,111,118,97]);

function runtimeFor(signatureResult){
  let exchangedSignature=null;
  const nativeProvider={isX1Wallet:true,signMessage:async()=>signatureResult};
  const provider=createWalletSigningProviderFacade({root:globalThis,provider:nativeProvider,kind:'x1'});
  const runtime=createNovaGridSettlementRuntime({
    root:{location:{protocol:'https:',origin:ORIGIN},navigator:{locks:{request:async(_name,fn)=>fn()}}},
    config:{enabled:true,killSwitch:false,productionOrigin:ORIGIN,verifierOrigin:ORIGIN},
    adapters:{
      session:{readCanonical:async()=>({active:true})},
      wallet:{getState:()=>({connected:true,address:PLAYER,network:'x1:mainnet'}),getProvider:()=>provider},
      auth:{
        requestMessage:async()=>({player:PLAYER,wave:1,nonceId:'nonce',messageBytes:MESSAGE,expiresAt:Date.now()+60_000}),
        exchange:async({signature})=>{exchangedSignature=signature;return {player:PLAYER,wave:1,accessToken:'token',challengeId:'challenge',runId:'11'.repeat(32),aiSeed:'seed',expiresAt:Date.now()+60_000}},
      },
    },
  });
  return {runtime,getSignature:()=>exchangedSignature};
}

test('Backpack wallet kind is rejected before authentication',()=>{
  assert.throws(()=>createWalletSigningProviderFacade({provider:{signMessage(){}},kind:'backpack'}),/unavailable/i);
});

test('X1 message authentication preserves the exact 64-byte signature',async()=>{
  const signature=new Uint8Array(64).fill(7);
  const f=runtimeFor(signature);
  await f.runtime.activate({wave:1});
  assert.deepEqual([...f.getSignature()],Array(64).fill(7));
  assert.equal(f.runtime.snapshot().phase,'challenge-ready');
});

test('non-binary and wrong-length signatures fail closed',async()=>{
  for(const signature of [{length:64},new Uint8Array(63)]){
    const f=runtimeFor(signature);
    await assert.rejects(()=>f.runtime.activate({wave:1}),/invalid message signature/);
  }
});
