import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {decodeLowerLaneSession} from '../public/browser-production.mjs';

const discriminator=createHash('sha256').update('account:PlayerSession').digest().subarray(0,8);
const player=Uint8Array.from({length:32},(_,index)=>index+1);
function account({claimed=0,startSlot=100n,lastClaimSlot=90n,ownerPlayer=player}={}){
  const data=new Uint8Array(58);
  data.set(discriminator,0);data.set(ownerPlayer,8);
  new DataView(data.buffer).setBigUint64(40,startSlot,true);
  new DataView(data.buffer).setBigUint64(48,lastClaimSlot,true);
  data[56]=claimed;data[57]=255;
  return data;
}

test('active unclaimed lower-lane session is reusable',()=>{
  assert.deepEqual(decodeLowerLaneSession(account(),player),{startSlot:100n,lastClaimSlot:90n,claimed:false,bump:255});
});

test('claimed lower-lane session is decoded so activation can reset it',()=>{
  assert.deepEqual(decodeLowerLaneSession(account({claimed:1}),player),{startSlot:100n,lastClaimSlot:90n,claimed:true,bump:255});
});

test('malformed, foreign, or inactive sessions fail closed',()=>{
  assert.throws(()=>decodeLowerLaneSession(new Uint8Array(57),player),/layout/);
  const wrongDiscriminator=account();wrongDiscriminator[0]^=1;
  assert.throws(()=>decodeLowerLaneSession(wrongDiscriminator,player),/discriminator/);
  assert.throws(()=>decodeLowerLaneSession(account({ownerPlayer:new Uint8Array(32)}),player),/player/);
  assert.throws(()=>decodeLowerLaneSession(account({claimed:2}),player),/claimed/);
});
