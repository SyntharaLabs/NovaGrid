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

test('mobile verified X1Bench links use same-tab history while desktop remains a new tab', () => {
  const receipt = block('function showClaimReceipt', 'function renderSettlementFailure');
  assert.match(receipt, /claimReceiptLink\.target=isPhone\(\)\?'_self':'_blank'/);
  assert.match(receipt, /claimReceiptLink\.href=x1BenchTransactionUrl\(signature\)/);
  assert.match(receipt, /signature&&variant==='verified'/);
});

test('returning with a finalized Claim reopens the completed-wave overlay before board-ready handling', () => {
  const reconcile = block('function reconcileFinalizedClaimUi', 'function finishLocalContinue');
  assert.match(reconcile, /const recovered=\{status:'finalized',signature:snapshot\.signature,wave:snapshot\.wave\}/);
  assert.match(reconcile, /if\(isPhone\(\)\)showRecoveredClaim\(recovered\);else finishVerifiedClaim\(recovered\)/);

  const returning = block('function onReturnToGame', "window.addEventListener('pageshow'");
  const finalized = returning.indexOf('reconcileFinalizedClaimUi()');
  const ready = returning.indexOf('rewardedWaveReady');
  assert.ok(finalized >= 0 && ready >= 0 && finalized < ready, 'finalized receipt must outrank gameplay board readiness');
});

test('passive recovery applies a finalized receipt before any ready-board early exit', () => {
  const recovery = block('function schedulePassiveSettlementRecovery', 'function rewardRuntimeExpectedHere');
  assert.doesNotMatch(recovery, /^function[^]*?if\(rewardedWaveReady\)[^]*?return null;[^]*?productionRuntime\.recoverPending\(\)/);
  const recovered = recovery.indexOf('productionRuntime.recoverPending()');
  const applied = recovery.indexOf('applyRecoveredSettlement(recovered)');
  const ready = recovery.indexOf('rewardedWaveReady', recovered);
  assert.ok(recovered >= 0 && applied > recovered && (ready < 0 || applied < ready), 'recovered finalized state must be applied before ready-board handling');
});

test('mobile return restoration remains read-only and never acknowledges the receipt', () => {
  const returning = block('function onReturnToGame', "window.addEventListener('pageshow'");
  const recovery = block('function schedulePassiveSettlementRecovery', 'function rewardRuntimeExpectedHere');
  for (const source of [returning, recovery]) {
    assert.doesNotMatch(source, /ackFinalized|signTransaction|signMessage|sendOnce|submit|claim\(\)|continueWave/);
  }
});


