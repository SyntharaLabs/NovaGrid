import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const htmlUrl=new URL('../public/index.html',import.meta.url);

test('one primary wallet action connects or restores, authenticates once, and starts Wave 1',async()=>{
  const source=await readFile(htmlUrl,'utf8');
  assert.match(source,/id="btnNew" class="btn">Reset Board<\/button>/);
  assert.doesNotMatch(source,/id="btnStartRewardedRun"/);
  assert.doesNotMatch(source,/btnStartRewardedRun/);
  assert.doesNotMatch(source,/Start Rewarded Run/);
  assert.match(source,/btnWallet\.addEventListener\('click',handlePrimaryWalletAction\)/);
  assert.match(source,/async function handlePrimaryWalletAction\(\)\{[\s\S]*?walletAddress&&walletKind!=='demo'&&!rewardedWaveReady[\s\S]*?startRewardedRunExplicit\(\)[\s\S]*?openWallet\(\)/);
  const connectSource=source.slice(source.indexOf('async function connectWallet'),source.indexOf('async function disconnectWallet'));
  assert.match(connectSource,/walletAddress=address;walletRestoredPassively=false;rewardedWaveReady=false;aiBusy=true/);
  assert.match(connectSource,/closeWallet\(\);[\s\S]*?await startRewardedRunExplicit\(\)/);
  assert.match(connectSource,/const passiveIdentity=stickiness\?\.passiveWalletIdentity/);
  assert.match(source,/async function startRewardedRunExplicit\(\)[\s\S]*?beginRewardedRunAfterConnect\(\)/);
  assert.match(source,/walletLaunchFlowReady=import\('\.\/wallet-launch-flow\.mjs\?v=direct-claim-run-v20'\)/);
  assert.match(source,/else if\(phase==='blocked'\)\{[\s\S]*?msg\.textContent=detail\.message;[\s\S]*?\}/);
  assert.doesNotMatch(source,/else if\(phase==='blocked'\)[^}]*?msg\.textContent='Could not start\. Tap Try Again\.'/);
  assert.match(source,/let walletBusy=false,walletIdentityVersion=0,rewardedRunLauncher=null,rewardedRunControllerTask=null/);
  assert.match(source,/if\(rewardedRunControllerTask\)return rewardedRunControllerTask/);
  assert.match(source,/function startWave\(\)/);
  assert.doesNotMatch(source,/prepareRewardedWave/);
  assert.match(source,/createWaveChallenge/);
  assert.match(source,/function nextWave\(\)[\s\S]*?wave\+=1;[\s\S]*?startWave\(\);/);
  assert.match(source,/function retryWave\(\)[\s\S]*?startWave\(\);/);
  assert.match(source,/btnNew\.addEventListener\('click', resetCurrentBoard\)/);
  const loopSource=source.slice(source.indexOf('function loopRun'),source.indexOf('async function retryWave'));
  assert.doesNotMatch(loopSource,/beginRewardedRunAfterConnect|\.activate\(|signMessage/);
  assert.match(source,/attachRuntime\(runtime\)[\s\S]*?rewardedWaveReady=false;aiBusy=true;renderWallet\(\)/);
});
