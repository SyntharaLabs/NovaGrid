import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('settlement errors are shown in the main reward status',async()=>{
  const source=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  assert.match(source,/state\?\.error[\s\S]{0,240}msg\.textContent/);
  assert.match(source,/Reward action blocked:/);
});
