import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

test('paid Continue is a dedicated Wave 2+ loss action in the result UI',()=>{
  assert.match(html,/id="btnContinue" class="btn" hidden>Continue · 0\.05 XNT<\/button>/);
  assert.match(html,/btnContinue\.hidden=!\(productionRuntime&&lost&&action\.kind==='continue'\)/);
  assert.match(html,/btnNext\.hidden=productionRuntime&&lost&&action\.kind==='continue'/);
  assert.match(html,/btnContinue\.addEventListener\('click',\(\)=>finishProductionSettlement\('continue'\)\)/);
  assert.match(html,/const actionButton=kind==='continue'\?btnContinue:btnNext/);
  assert.match(html,/productionRuntime\.freeRetry\(\{wave,transcript:JSON\.stringify\(playerColumns\)\}\)/);
  assert.match(html,/btnEndRun\.hidden=productionRuntime\|\|!lost/);
});

test('paid Continue renders preparing, wallet review, submitted, and exact finalized same-wave receipt',()=>{
  assert.match(html,/function renderSettlementState\(state\)/);
  assert.match(html,/state\?\.kind!=='claim'&&state\?\.kind!=='continue'/);
  assert.match(html,/const isContinue=state\.kind==='continue',action=isContinue\?'Continue':'Claim'/);
  assert.match(html,/status:`Preparing \$\{action\}…`/);
  assert.match(html,/walletName='X1 Wallet'/);
  assert.match(html,/status:`Review \$\{action\} in \$\{walletName\}…`/);
  assert.match(html,/status:`\$\{action\} submitted · waiting for X1…`/);
  assert.match(html,/status:`\$\{action\} confirmed on X1 · verifying rewards…`/);
  assert.match(html,/status:`\$\{action\} finalized and verified`/);
  assert.match(html,/0\.05 XNT spent · pinned XDEX swap and AGI burn verified · Wave \$\{state\.wave\} resumed/);
  assert.match(html,/renderSettlementState\(state\)/);
  assert.match(html,/const finalized=await productionRuntime\.continueWave\(wave\);const next=await productionRuntime\.createWaveChallenge\(\{wave,abandon:true\}\);finishVerifiedContinue\(finalized,next\)/);
  assert.doesNotMatch(html,/productionRuntime\.verifyContinue/);
  assert.match(html,/if\(winAction==='resume'\)\{if\(acknowledgeFinalizedSettlement\(\)\)resumeVerifiedContinue\(\);return;\}/);
});
