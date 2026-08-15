import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const sourceUrl=new URL('../public/browser-production.mjs',import.meta.url);

test('reward actions hand off directly to the wallet without an app confirmation interstitial',async()=>{
  const source=await readFile(sourceUrl,'utf8');
  assert.doesNotMatch(source,/root\.confirm\s*\(/);
  assert.match(source,/review\s*:\s*async\s*\(\)\s*=>\s*true/);
});
