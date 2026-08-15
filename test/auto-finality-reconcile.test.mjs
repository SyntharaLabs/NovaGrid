import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

function block(start, end) {
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);
  assert.notEqual(from, -1, `missing ${start}`);
  assert.notEqual(to, -1, `missing ${end}`);
  return html.slice(from, to);
}

test('rewarded board input is disabled until its authoritative challenge is armed', () => {
  const input = block('function canPlayerDrop', 'function showLaneChoice');
  assert.match(input, /\(!productionRuntime\|\|rewardedWaveReady\)/);
});

test('a preserved submitted Claim schedules bounded automatic status reconciliation', () => {
  assert.match(html, /let settlementAutoRecoveryTimer=null/);
  const scheduler = block('function scheduleSettlementAutoRecovery', 'async function rewardedRunController');
  assert.match(scheduler, /schedulePassiveSettlementRecovery\(\)/);
  assert.match(scheduler, /\['submitted','confirmed','unresolved'\]\.includes\(snapshot\.phase\)/);
  assert.match(scheduler, /document\.visibilityState==='hidden'/);
});

test('settlement events arm auto-recovery while pending and cancel it after finality', () => {
  const bridge = block('settlementState(state)', 'const diagnostic=window.__NOVA_GRID_LAST_SIMULATION__');
  assert.match(bridge, /\['submitted','confirmed','unresolved'\]\.includes\(state\.phase\)[\s\S]*scheduleSettlementAutoRecovery\(\)/);
  assert.match(bridge, /state\?\.phase==='finalized'[\s\S]*clearSettlementAutoRecovery\(\)/);
});

test('automatic recovery executes read-only status reconciliation and stops after finality', async () => {
  const source = block('function clearSettlementAutoRecovery', 'async function rewardedRunController');
  const create = new Function(`
    let phase='unresolved',timerCallback=null,recoveryCalls=0;
    let settlementAutoRecoveryTimer=null;
    const productionRuntime={snapshot:()=>({phase,signature:'known-signature'})};
    const walletAddress='wallet';
    const walletKind='x1';
    const document={visibilityState:'visible'};
    const setTimeout=(callback)=>{timerCallback=callback;return 7};
    const clearTimeout=()=>{};
    const schedulePassiveSettlementRecovery=async()=>{recoveryCalls++;phase='finalized';};
    ${source}
    return {
      schedule:scheduleSettlementAutoRecovery,
      callback:()=>timerCallback,
      recoveryCalls:()=>recoveryCalls,
      timer:()=>settlementAutoRecoveryTimer,
    };
  `);
  const runtime = create();
  assert.equal(runtime.schedule(), 7);
  assert.equal(typeof runtime.callback(), 'function');
  await runtime.callback()();
  assert.equal(runtime.recoveryCalls(), 1);
  assert.equal(runtime.timer(), null, 'finalized recovery must not schedule another timer');
});

test('stale board readiness never outranks a preserved settlement on desktop Chrome', () => {
  const recovery = block('function schedulePassiveSettlementRecovery', 'function rewardRuntimeExpectedHere');
  const recover = recovery.indexOf('productionRuntime.recoverPending()');
  const ready = recovery.indexOf('rewardedWaveReady');
  assert.ok(recover >= 0 && ready > recover, 'status recovery must run before board-ready handling');

  const returning = block('function onReturnToGame', "window.addEventListener('pageshow'");
  const finalized = returning.indexOf('reconcileFinalizedClaimUi()');
  const returnReady = returning.indexOf('rewardedWaveReady');
  assert.ok(finalized >= 0 && returnReady > finalized, 'finalized receipt must outrank desktop board readiness');
});
