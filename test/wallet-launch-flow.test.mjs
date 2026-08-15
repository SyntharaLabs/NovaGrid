import test from 'node:test';
import assert from 'node:assert/strict';
import {createRewardedRunLauncher} from '../public/wallet-launch-flow.mjs';

const WALLET='CpLcbMwPj8bBLXWKBu3koYpTTbPY8r8Sbzafi1Uk3eK7';
const CHALLENGE=Object.freeze({wave:1,challengeId:'challenge-1',runId:'11'.repeat(32),aiSeed:'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE='});

function deferred(){let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}

function fixture(){
  let identityVersion=1,boardSerial=0,activateCalls=0,armed=0;
  const phases=[];
  const activation=deferred();
  const runtime={
    async recoverPending(){return null},
    async activate(){activateCalls++;return activation.promise},
  };
  const launcher=createRewardedRunLauncher({
    getRuntime:()=>runtime,
    getWallet:()=>({connected:true,address:WALLET,kind:'x1'}),
    getIdentityVersion:()=>identityVersion,
    resetRun:()=>{boardSerial++;return {wave:1}},
    applyRecovered:async()=>false,
    armChallenge:challenge=>{armed++;assert.equal(challenge,CHALLENGE)},
    onPhase:phase=>phases.push(phase),
  });
  return {launcher,activation,phases,get:()=>({identityVersion,boardSerial,activateCalls,armed}),changeIdentity:()=>{identityVersion++},resetBoard:()=>{boardSerial++}};
}

test('successful authentication survives rendering and board resets and always arms the challenge',async()=>{
  const f=fixture();
  const pending=f.launcher.start();
  await Promise.resolve();
  f.resetBoard();
  f.activation.resolve({challenge:CHALLENGE});
  assert.deepEqual(await pending,{ok:true,outcome:'ready',message:'Rewarded Wave 1 ready · play',challenge:CHALLENGE});
  assert.deepEqual(f.get(),{identityVersion:1,boardSerial:2,activateCalls:1,armed:1});
  assert.deepEqual(f.phases,['preparing','authenticating','ready']);
});

test('duplicate Start taps share one in-flight authentication and one challenge arm',async()=>{
  const f=fixture();
  const first=f.launcher.start(),second=f.launcher.start();
  assert.equal(first,second);
  f.activation.resolve({challenge:CHALLENGE});
  assert.equal((await first).ok,true);
  assert.deepEqual(f.get(),{identityVersion:1,boardSerial:1,activateCalls:1,armed:1});
});

test('real wallet identity changes fail closed even when authentication later succeeds',async()=>{
  const f=fixture();
  const pending=f.launcher.start();
  await Promise.resolve();
  f.changeIdentity();
  f.activation.resolve({challenge:CHALLENGE});
  const result=await pending;
  assert.deepEqual(result,{ok:false,outcome:'retryable',message:'Wallet identity changed · start a new rewarded run',challenge:null});
  assert.equal(f.get().armed,0);
  assert.equal(f.phases.at(-1),'blocked');
});

test('runtime failures become visible retryable outcomes instead of rejected or silent paths',async()=>{
  const launcher=createRewardedRunLauncher({
    getRuntime:()=>({recoverPending:async()=>null,activate:async()=>{throw new Error('challenge exchange unavailable')}}),
    getWallet:()=>({connected:true,address:WALLET,kind:'x1'}),
    getIdentityVersion:()=>1,
    resetRun:()=>({wave:1}),
    applyRecovered:async()=>false,
    armChallenge:()=>assert.fail('must not arm'),
  });
  assert.deepEqual(await launcher.start(),{ok:false,outcome:'retryable',message:'Rewarded play blocked: challenge exchange unavailable',challenge:null});
});
