import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

test('explicit Start invalidates any delayed passive-restoration status writer',()=>{
  const restore=html.slice(html.indexOf('function restoreWalletIdentity'),html.indexOf('async function startRewardedRunExplicit'));
  const start=html.slice(html.indexOf('async function startRewardedRunExplicit'),html.indexOf('// Read-only identity seam'));
  const passive=html.slice(html.indexOf('function schedulePassiveSettlementRecovery'),html.indexOf('function rewardRuntimeExpectedHere'));
  assert.match(restore,/const recoveryEpoch=walletActionEpoch;[\s\S]*?setTimeout\(\(\)=>schedulePassiveSettlementRecovery\(recoveryEpoch\),0\)/);
  assert.match(start,/walletActionEpoch\+\+;[\s\S]*?beginRewardedRunAfterConnect\(\)/);
  assert.match(passive,/expectedEpoch!==walletActionEpoch/);
  assert.match(passive,/await productionRuntime\.recoverPending\(\);[\s\S]*?expectedEpoch!==walletActionEpoch/);
});

test('restoration copy directs the player to the one wallet approval control and makes no unverifiable popup claim',()=>{
  assert.doesNotMatch(html,/open the wallet menu to start a rewarded run/i);
  assert.doesNotMatch(html,/Wallet restored without a popup/i);
  assert.match(html,/Tap Approve & Start\./);
  assert.match(html,/Connect your wallet to play\./);
  assert.doesNotMatch(html,/Settlement recovery paused:/);
  assert.doesNotMatch(html,/Start Rewarded Run/);
});


test('a passive recovery resolving after explicit Start cannot overwrite the ready game state',async()=>{
  const passiveSource=html.slice(html.indexOf('function schedulePassiveSettlementRecovery'),html.indexOf('function rewardRuntimeExpectedHere'));
  const startSource=html.slice(html.indexOf('async function startRewardedRunExplicit'),html.indexOf('// Read-only identity seam'));
  const run=new Function(`
    let releasePassive;
    let walletActionEpoch=0,settlementRecoveryTask=null,walletAddress='wallet',walletKind='x1',rewardedWaveReady=false,wave=1;
    const msg={textContent:''};
    const productionRuntime={recoverPending:()=>new Promise(resolve=>{releasePassive=resolve;})};
    const applyRecoveredSettlement=async()=>false;
    const closeWallet=()=>{};
    const beginRewardedRunAfterConnect=async()=>{rewardedWaveReady=true;msg.textContent='Rewarded Wave 1 ready · play';return true;};
    ${passiveSource}
    ${startSource}
    return async()=>{
      const passive=schedulePassiveSettlementRecovery(walletActionEpoch);
      await startRewardedRunExplicit();
      releasePassive(null);
      await passive;
      return {message:msg.textContent,epoch:walletActionEpoch};
    };
  `)();
  assert.deepEqual(await run(),{message:'Rewarded Wave 1 ready · play',epoch:1});
});

test('returning to an active Wave 2 cannot replace play-ready copy with approval copy',()=>{
  const source=html.slice(html.indexOf('function onReturnToGame()'),html.indexOf("window.addEventListener('pageshow'"));
  const calls=[];
  const run=new Function('reconcileFinalizedClaimUi','schedulePassiveSettlementRecovery',`
    let walletAddress='wallet',walletKind='x1',productionRuntime={},rewardedWaveReady=true,wave=2;
    const msg={textContent:'Tap Approve & Start.'};
    const isPhone=()=>false;
    ${source}
    return ()=>({result:onReturnToGame(),message:msg.textContent});
  `)(()=>{calls.push('reconcile');return false},()=>{calls.push('recover')});
  assert.deepEqual(run(),{result:true,message:'Rewarded Wave 2 ready · play'});
  assert.deepEqual(calls,[]);
});
