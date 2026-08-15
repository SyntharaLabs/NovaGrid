import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWalletSigningProviderFacade} from '../public/browser-production.mjs';
import * as stickiness from '../public/wallet-stickiness.mjs';

const publicUrl=new URL('../public/',import.meta.url);
const index=readFileSync(new URL('index.html',publicUrl),'utf8');
const browserProduction=readFileSync(new URL('browser-production.mjs',publicUrl),'utf8');
const walletStickiness=readFileSync(new URL('wallet-stickiness.mjs',publicUrl),'utf8');

function storage(initial={}){
  const values=new Map(Object.entries(initial));
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
}

test('Nova Grid exposes X1 Wallet and Local Demo only',()=>{
  assert.match(index,/id="btnX1Wallet"/);
  assert.match(index,/id="btnDemoWallet"/);
  assert.doesNotMatch(index,/Backpack|backpack/);
});

test('production wallet modules contain no Backpack provider or signer branch',()=>{
  assert.doesNotMatch(browserProduction,/Backpack|backpack/);
  assert.doesNotMatch(walletStickiness,/Backpack|backpack/);
  assert.throws(()=>createWalletSigningProviderFacade({provider:{},kind:'backpack'}),/unavailable/i);
});

test('remembered Backpack preferences are ignored and only X1 can be persisted',()=>{
  const prior=storage({[stickiness.WALLET_PREFERENCE_KEY]:JSON.stringify({version:1,kind:'backpack'})});
  assert.equal(stickiness.readWalletPreference(prior),'');
  assert.throws(()=>stickiness.rememberWalletPreference(prior,'backpack'),/unsupported/i);
  stickiness.rememberWalletPreference(prior,'x1');
  assert.equal(stickiness.readWalletPreference(prior),'x1');
});
