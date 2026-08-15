import test from 'node:test';
import assert from 'node:assert/strict';
import {PRODUCTION_CONFIG} from '../public/browser-production.mjs';
import {runtimeCapabilityEnabled} from '../public/wallet-settlement-runtime.mjs';

const OFFICIAL='https://novagridx1.vercel.app';

test('production reward runtime activates only on the official HTTPS origin',()=>{
  assert.equal(PRODUCTION_CONFIG.enabled,true);
  assert.equal(PRODUCTION_CONFIG.killSwitch,false);
  assert.equal(PRODUCTION_CONFIG.productionOrigin,OFFICIAL);
  assert.equal(PRODUCTION_CONFIG.verifierOrigin,OFFICIAL);
  assert.equal(runtimeCapabilityEnabled({location:{protocol:'https:',origin:OFFICIAL}},PRODUCTION_CONFIG),true);
  assert.equal(runtimeCapabilityEnabled({location:{protocol:'https:',origin:'https://novagrid-canary.vercel.app'}},PRODUCTION_CONFIG),false);
  assert.equal(runtimeCapabilityEnabled({location:{protocol:'http:',origin:'http://novagridx1.vercel.app'}},PRODUCTION_CONFIG),false);
});
