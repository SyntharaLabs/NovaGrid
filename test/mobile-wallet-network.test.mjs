import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

function extract(name,next){
  const start=html.indexOf(`function ${name}(`);
  const end=html.indexOf(`\nfunction ${next}(`,start);
  assert.notEqual(start,-1,`${name} source missing`);
  assert.notEqual(end,-1,`${next} boundary missing`);
  return html.slice(start,end);
}

test('successful explicit-X1 mobile connection canonicalizes omitted and generic Mainnet labels',()=>{
  const source=extract('normalizeWalletNetwork','renderWallet');
  const normalize=Function(`${source}; return normalizeWalletNetwork;`)();
  assert.equal(normalize({kind:'x1',result:{},provider:{},requestedChain:'x1:mainnet'}),'x1:mainnet');
  assert.equal(normalize({kind:'x1',result:{chain:'mainnet'},provider:{},requestedChain:'x1:mainnet'}),'x1:mainnet');
  assert.equal(normalize({kind:'x1',result:{},provider:{network:'mainnet-beta'},requestedChain:'x1:mainnet'}),'x1:mainnet');
});

test('X1 network normalization preserves conflicts and requires an invocation-scoped request',()=>{
  const source=extract('normalizeWalletNetwork','renderWallet');
  const normalize=Function(`${source}; return normalizeWalletNetwork;`)();
  assert.throws(()=>normalize({kind:'x1',result:{chain:'x1:testnet'},provider:{},requestedChain:'x1:mainnet'}),/reported x1:testnet/i);
  assert.throws(()=>normalize({kind:'x1',result:{network:'mainnet',chain:'solana:mainnet'},provider:{},requestedChain:'x1:mainnet'}),/reported solana:mainnet/i);
  assert.throws(()=>normalize({kind:'x1',result:{network:'mainnet'},provider:{},requestedChain:''}),/not explicitly requested/i);
  assert.throws(()=>normalize({kind:'backpack',result:{},provider:{},requestedChain:''}),/unsupported wallet/i);
});

test('connection sends only the explicit X1 Mainnet contract',()=>{
  assert.match(html,/const requestedChain='x1:mainnet';/);
  assert.match(html,/await provider\.connect\(\{chain:requestedChain\}\)/);
  assert.doesNotMatch(html,/provider\.connect\(\{\}\)/);
  assert.doesNotMatch(html,/Backpack|backpack/);
});

test('mobile wallet help is X1-only and never requests silent chain mutation',()=>{
  assert.match(html,/opened inside X1 Wallet/i);
  assert.doesNotMatch(html,/wallet_addEthereumChain|wallet_switchEthereumChain/);
  assert.match(html,/safe-area-inset-bottom/);
});
