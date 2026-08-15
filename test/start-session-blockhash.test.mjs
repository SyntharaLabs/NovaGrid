import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('StartSession Transaction constructor uses the Web3 blockhash option',async()=>{
  const source=await readFile(new URL('../public/browser-production.mjs',import.meta.url),'utf8');
  assert.match(source,/new web3\.Transaction\(\{feePayer:wallet,blockhash,lastValidBlockHeight\}\)/);
  assert.doesNotMatch(source,/new web3\.Transaction\(\{feePayer:wallet,recentBlockhash:blockhash,lastValidBlockHeight\}\)/);
});
