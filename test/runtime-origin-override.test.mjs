import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const match=html.match(/<script>\s*\/\/ Canary-only reward runtime[\s\S]*?<\/script>/);
assert.ok(match,'Canary runtime bootstrap script must exist');
const source=match[0].replace(/^<script>|<\/script>$/g,'');

function runAt(origin){
  const window={location:{origin}};
  vm.runInNewContext(source,{window,Object});
  return window.__NOVA_GRID_RUNTIME__;
}

test('Canary override is applied only on the Canary origin',()=>{
  assert.equal(runAt('https://novagridx1.vercel.app'),undefined);
  const canary=runAt('https://novagrid-canary.vercel.app');
  assert.equal(canary.enabled,true);
  assert.equal(canary.killSwitch,false);
  assert.equal(canary.productionOrigin,'https://novagrid-canary.vercel.app');
});
