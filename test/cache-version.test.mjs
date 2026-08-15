import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const root=new URL('../public/',import.meta.url);

test('production activation browser artifacts use one fresh cache key',()=>{
  const html=readFileSync(new URL('index.html',root),'utf8');
  const entry=readFileSync(new URL('production-entry.mjs',root),'utf8');
  assert.match(html,/production-entry\.mjs\?v=direct-claim-run-v20/);
  assert.match(html,/wallet-stickiness\.mjs\?v=direct-claim-run-v20/);
  assert.match(html,/wallet-launch-flow\.mjs\?v=direct-claim-run-v20/);
  assert.equal((entry.match(/\?v=direct-claim-run-v20/g)||[]).length,3);
  assert.doesNotMatch(`${html}\n${entry}`,/direct-claim-run-v16/);
  assert.doesNotMatch(`${html}\n${entry}`,/direct-claim-run-v9|direct-claim-run-v10|wallet-launch-v11/);
  assert.doesNotMatch(`${html}\n${entry}`,/direct-claim-run-v7/);
});
