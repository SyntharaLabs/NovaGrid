import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createProductionAdapters,createWalletSigningProviderFacade,inspectDetachedSigned} from '../public/browser-production.mjs';

test('X1 Wallet receives isolated unsigned bytes with native receiver and no transaction mutation',async()=>{
  const originalSignature=new Uint8Array([9,8,7]);
  const transaction={
    signatures:[{publicKey:'payer',signature:originalSignature}],
    instructions:[{program:'reward'}],
    serialize(options){
      assert.deepEqual(options,{requireAllSignatures:false,verifySignatures:false});
      this.signatures[0].signature[0]=1;
      this.instructions.push({program:'mutation-probe'});
      return new Uint8Array([4,5,6,7]);
    },
  };
  let calls=0;
  const provider={
    async signTransaction(payload){
      calls++;
      assert.equal(this,provider);
      assert.ok(payload instanceof Uint8Array);
      assert.deepEqual([...payload],[4,5,6,7]);
      return new Uint8Array([11,12,13]);
    },
  };
  const facade=createWalletSigningProviderFacade({provider,kind:'x1'});
  const result=await facade.signTransaction(transaction);
  assert.equal(calls,1);
  assert.deepEqual([...result._signedBytes],[11,12,13]);
  assert.deepEqual([...originalSignature],[9,8,7]);
  assert.equal(transaction.instructions.length,1);
});

test('production adapters expose one stable X1 byte-signing facade',async()=>{
  let received=null;
  const nativeProvider={async signTransaction(value){received=value;return new Uint8Array([1])}};
  const state={connected:true,address:'oKaj53cTHEXWwraNim86KQMxaHmTCHxUoCkG7kC7vrJ',network:'x1:mainnet',kind:'x1'};
  const root={
    location:{origin:'https://novagrid-canary.vercel.app'},
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    __novaGridWalletIdentity:{getState:()=>state,getProvider:()=>nativeProvider},
  };
  const adapters=createProductionAdapters({root,web3:{},preparer:{},connection:{},fetchImpl:async()=>{throw new Error('not used')}});
  const first=adapters.wallet.getProvider(),second=adapters.wallet.getProvider();
  assert.equal(first,second);
  const transaction={signatures:[],instructions:[],serialize:()=>new Uint8Array([7,7])};
  await first.signTransaction(transaction);
  assert.ok(received instanceof Uint8Array);
  assert.notEqual(received,transaction);
  assert.deepEqual([...received],[7,7]);
});

test('production adapters reject wallet-kind reclassification for the same native provider',()=>{
  const nativeProvider={signTransaction(){}};
  const state={connected:true,address:'oKaj53cTHEXWwraNim86KQMxaHmTCHxUoCkG7kC7vrJ',network:'x1:mainnet',kind:'x1'};
  const root={location:{origin:'https://novagrid-canary.vercel.app'},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},__novaGridWalletIdentity:{getState:()=>state,getProvider:()=>nativeProvider}};
  const adapters=createProductionAdapters({root,web3:{},preparer:{},connection:{},fetchImpl:async()=>{throw new Error('not used')}});
  const facade=adapters.wallet.getProvider();
  state.kind='backpack';
  assert.throws(()=>adapters.wallet.getProvider(),/wallet kind changed/i);
  assert.equal(typeof facade.signTransaction,'function');
});

test('signed X1 byte envelope is parsed and cryptographically verified against the unchanged message',async()=>{
  const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const publicBytes=new Uint8Array(await crypto.subtle.exportKey('raw',keys.publicKey));
  const message=new Uint8Array([2,3,4]);
  const signature=new Uint8Array(await crypto.subtle.sign('Ed25519',keys.privateKey,message));
  const feePayer={equals:value=>value===feePayer,toBytes:()=>publicBytes};
  class Transaction {
    static from(bytes){assert.deepEqual([...bytes],[8,8,8]);return new Transaction()}
    serializeMessage(){return message}
    serialize(options){assert.equal(options?.verifySignatures,true);return new Uint8Array([8,8,8])}
    verifySignatures(requireAll){assert.equal(requireAll,false);return true}
    get signatures(){return [{publicKey:feePayer,signature}]}
  }
  const original={feePayer,serializeMessage:()=>message};
  const inspected=await inspectDetachedSigned({web3:{Transaction},signedResponse:{_signedBytes:new Uint8Array([8,8,8])},transaction:original});
  assert.equal(inspected.messageMatches,true);
  assert.equal(inspected.signedBytes.length,3);
  assert.match(inspected.signature,/^[1-9A-HJ-NP-Za-km-z]{64,88}$/);
});

test('arbitrary 64-byte fee-payer signature is rejected before persistence or submission',async()=>{
  const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const publicBytes=new Uint8Array(await crypto.subtle.exportKey('raw',keys.publicKey));
  const message=new Uint8Array([2,3,4]);
  const feePayer={equals:value=>value===feePayer,toBytes:()=>publicBytes};
  class Transaction {
    static from(){return new Transaction()}
    serializeMessage(){return message}
    serialize(){return new Uint8Array([8])}
    verifySignatures(requireAll){assert.equal(requireAll,false);return false}
    get signatures(){return [{publicKey:feePayer,signature:new Uint8Array(64).fill(5)}]}
  }
  await assert.rejects(async()=>inspectDetachedSigned({web3:{Transaction},signedResponse:{_signedBytes:new Uint8Array([8])},transaction:{feePayer,serializeMessage:()=>message}}),/signature verification failed/i);
});

test('removed wallet kinds are rejected before any signing call',()=>{
  let calls=0;
  const provider={async signTransaction(){calls++}};
  assert.throws(()=>createWalletSigningProviderFacade({provider,kind:'backpack'}),/unavailable/i);
  assert.equal(calls,0);
});

test('X1 Wallet leaves unsupported nested object envelopes untouched',async()=>{
  const transaction={signatures:[],instructions:[],serialize:()=>new Uint8Array([4,5])};
  const foreign=vm.runInNewContext('({calls:0,serialize(){this.calls++;return new Uint8Array([6,7,8])}})'),response={signedTransaction:foreign};
  const provider={async signTransaction(value){assert.ok(value instanceof Uint8Array);return response}};
  const facade=createWalletSigningProviderFacade({root:{solanaWeb3:{Transaction:class Transaction{}}},provider,kind:'x1'});
  const result=await facade.signTransaction(transaction);
  assert.equal(result,response);
  assert.equal(result.signedTransaction,foreign);
  assert.equal(foreign.calls,0);
});

function signedFixture({message=Uint8Array.of(2,3,4)}={}){
  const bytes=Uint8Array.of(8,8,8),signature=new Uint8Array(64).fill(7);
  const feePayer={equals:value=>value===feePayer,toBytes:()=>new Uint8Array(32).fill(9)};
  class Transaction{
    constructor(actualMessage=message){this.actualMessage=actualMessage;this.feePayer=feePayer}
    static from(value){assert.deepEqual([...value],[...bytes]);return new Transaction()}
    serializeMessage(){return this.actualMessage}
    serialize(options){assert.equal(typeof options?.verifySignatures,'boolean');return bytes}
    verifySignatures(requireAll){assert.equal(requireAll,false);return true}
    get signatures(){return [{publicKey:feePayer,signature}]}
  }
  return {Transaction,transaction:new Transaction(),message,bytes};
}

test('named signed-transaction object envelope is accepted after exact pre-sign message verification',async()=>{
  const fixture=signedFixture();
  const inspected=await inspectDetachedSigned({web3:{Transaction:fixture.Transaction},signedResponse:{signedTransaction:fixture.transaction},transaction:fixture.transaction,expectedMessage:fixture.message});
  assert.equal(inspected.messageMatches,true);
  assert.deepEqual([...inspected.signedBytes],[...fixture.bytes]);
});

test('in-place signing with no return value is accepted after exact pre-sign message verification',async()=>{
  const fixture=signedFixture();
  const inspected=await inspectDetachedSigned({web3:{Transaction:fixture.Transaction},signedResponse:undefined,transaction:fixture.transaction,expectedMessage:fixture.message});
  assert.equal(inspected.messageMatches,true);
  assert.deepEqual([...inspected.signedBytes],[...fixture.bytes]);
});

test('in-place signing cannot hide a changed transaction message',async()=>{
  const expected=Uint8Array.of(2,3,4),fixture=signedFixture({message:Uint8Array.of(9,9,9)});
  assert.throws(()=>inspectDetachedSigned({web3:{Transaction:fixture.Transaction},signedResponse:undefined,transaction:fixture.transaction,expectedMessage:expected}),/changed the transaction message/i);
});

test('message authentication preserves native provider receiver and exact bytes',async()=>{
  const message=new Uint8Array([1,2,3]);let received=null,calls=0;
  const provider={async signMessage(value){calls++;assert.equal(this,provider);received=value;return new Uint8Array(64)}};
  const facade=createWalletSigningProviderFacade({provider,kind:'x1'});
  await facade.signMessage(message);
  assert.equal(calls,1);
  assert.equal(received,message);
});

test('X1 rejection makes one byte-signing call and never falls back to object signing',async()=>{
  const transaction={signatures:[],instructions:[],serialize:()=>new Uint8Array([6])};let calls=0,received=null;
  const provider={async signTransaction(value){calls++;received=value;throw new Error('User rejected')}};
  const facade=createWalletSigningProviderFacade({provider,kind:'x1'});
  await assert.rejects(facade.signTransaction(transaction),/User rejected/);
  assert.equal(calls,1);
  assert.ok(received instanceof Uint8Array);
  assert.notEqual(received,transaction);
});
