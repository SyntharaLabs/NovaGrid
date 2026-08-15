import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  createNovaGridSettlementRuntime,
  formatSimulationFailure,
} from '../public/wallet-settlement-runtime.mjs';

const ORIGIN = 'https://novagrid-canary.vercel.app';
const WALLET = 'oKaj53cTHEXWwraNim86KQMxaHmTCHxUoCkG7kC7vrJ';

function fixture() {
  let reviewCalls = 0;
  let transactionSignatureCalls = 0;
  const provider = {
    async signMessage() { return new Uint8Array(64); },
    async signTransaction() {
      transactionSignatureCalls += 1;
      throw new Error('must not sign after failed simulation');
    },
  };
  const root = {
    location: {protocol: 'https:', origin: ORIGIN},
    navigator: {locks: {request: async (_name, operation) => operation()}},
  };
  const issuance = Object.freeze({
    status: 'issued', kind: 'claim', wave: 1,
    identity: 'claim-1', fingerprint: 'voucher-1',
  });
  const runtime = createNovaGridSettlementRuntime({
    root,
    config: {
      enabled: true,
      killSwitch: false,
      productionOrigin: ORIGIN,
      verifierOrigin: ORIGIN,
    },
    adapters: {
      now: () => 1_000,
      wallet: {
        getState: () => ({connected: true, address: WALLET, network: 'X1 Mainnet'}),
        getProvider: () => provider,
      },
      session: {readCanonical: async () => ({address: 'session'})},
      auth: {
        requestMessage: async ({player, wave}) => ({
          player, wave, nonceId: 'nonce-1', messageBytes: new Uint8Array([1]), expiresAt: 2_000,
        }),
        exchange: async () => ({
          player: WALLET, wave: 1, accessToken: 'access-1', challengeId: 'challenge-1',
          aiSeed: 'seed-1', expiresAt: 2_000,
        }),
      },
      verifier: {
        issueClaim: async () => issuance,
        rereadVoucher: async () => issuance,
      },
      trusted: {reread: async () => ({version: 8})},
      preparer: {prepareClaimTransaction: async () => ({kind: 'claim'})},
      chain: {
        simulate: async () => ({
          ok: false,
          error: {InstructionError: [1, {Custom: 6007}]},
          logs: [
            'Program EDbb invoke [1]',
            'Program log: ClaimNovaGridWave',
            'Program log: reward CPI rejected account 7',
          ],
          unitsConsumed: 41882,
        }),
      },
      review: async () => { reviewCalls += 1; return true; },
    },
  });
  return {runtime, counts: () => ({reviewCalls, transactionSignatureCalls})};
}

test('formats the exact public simulation diagnostics', () => {
  const failure = formatSimulationFailure({
    ok: false,
    error: {InstructionError: [1, {Custom: 6007}]},
    logs: ['Program log: ClaimNovaGridWave', 'Program log: reward CPI rejected account 7'],
    unitsConsumed: 41882,
  });
  assert.equal(failure.error, '{"InstructionError":[1,{"Custom":6007}]}');
  assert.equal(failure.unitsConsumed, 41882);
  assert.deepEqual(failure.logs, [
    'Program log: ClaimNovaGridWave',
    'Program log: reward CPI rejected account 7',
  ]);
  assert.match(failure.message, /InstructionError/);
  assert.match(failure.message, /reward CPI rejected account 7/);
});

test('failed simulation exposes diagnostics and stops before review or signing', async () => {
  const {runtime, counts} = fixture();
  await runtime.activate({wave: 1});
  await runtime.verifyClaim({wave: 1, transcript: '[]'});
  await assert.rejects(runtime.claim(), error => {
    assert.equal(error.name, 'NovaGridSimulationError');
    assert.deepEqual(error.simulation.error, {InstructionError: [1, {Custom: 6007}]});
    assert.equal(error.simulation.unitsConsumed, 41882);
    assert.match(error.message, /reward CPI rejected account 7/);
    return true;
  });
  assert.deepEqual(counts(), {reviewCalls: 0, transactionSignatureCalls: 0});
});

test('physical canary exposes a one-click public simulation diagnostic copy', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="copySimulationDiagnostics"/);
  assert.match(html, /__NOVA_GRID_LAST_SIMULATION__/);
  assert.match(html, /navigator\.clipboard\.writeText/);
  assert.match(html, /Copy technical details/);
});
