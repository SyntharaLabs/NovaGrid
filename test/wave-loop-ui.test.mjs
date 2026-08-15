import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

test('finalized Wave 100 Claim loops to a fresh Wave 1 run and never offers Wave 101',()=>{
  assert.match(html,/const MAX_REWARD_WAVE=100/);
  assert.match(html,/winAction=wave===MAX_REWARD_WAVE\?'loop':'next'/);
  assert.match(html,/btnNext\.textContent=winAction==='loop'\?'Start New Run · Wave 1':`Start Wave \$\{wave\+1\}`/);
  assert.match(html,/function loopRun\(\)\{[\s\S]*?wave=1;[\s\S]*?simulatedAgiBurned=0n;simulatedX1xMinted=0n;[\s\S]*?startWave\(\);[\s\S]*?\}/);
  assert.match(html,/if\(winAction==='next'\)\{if\(acknowledgeFinalizedSettlement\(\)\)nextWave\(\);\}[\s\S]*?else if\(winAction==='loop'\)\{if\(acknowledgeFinalizedSettlement\(\)\)loopRun\(\);\}/);
  assert.doesNotMatch(html,/Start Wave 101/);
});
