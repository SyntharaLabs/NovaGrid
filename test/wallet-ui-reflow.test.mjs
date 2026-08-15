import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

test('wallet identity and rewarded-run authorization render as separate UI states',()=>{
  assert.match(html,/id="walletState"[^>]*role="status"[^>]*aria-live="polite"/);
  const render=html.slice(html.indexOf('function renderWallet'),html.indexOf('function clearWallet'));
  assert.match(render,/walletState\.textContent=!connected\?'Wallet: Not connected':`Wallet: \$\{shortAddress\(walletAddress\)\}`/);
  assert.match(render,/btnWallet\.textContent=!connected\?'Connect & Play':walletKind!=='demo'&&!rewardedWaveReady\?'Approve & Start':'Wallet Options'/);
  assert.doesNotMatch(render,/Approve Wallet & Play/);
});

test('mobile wallet header reflows status above the single action without horizontal overflow',()=>{
  assert.match(html,/\.wallet-control\{[^}]*display:flex[^}]*align-items:center/);
  assert.match(html,/@media\(max-width:560px\)[\s\S]*?\.wallet-control\{[^}]*width:100%[^}]*justify-content:center/);
  assert.match(html,/\.wallet-state\{[^}]*max-width:/);
});
