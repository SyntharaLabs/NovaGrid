import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

test('exactly one contextually available button receives the next-action emphasis',()=>{
  assert.match(html,/\.btn\.next-action\{/);
  assert.match(html,/@keyframes nextActionPulse/);
  assert.match(html,/@media\(prefers-reduced-motion:reduce\)[\s\S]*?\.btn\.next-action\{animation:none!important\}/);
  assert.match(html,/function highlightNextAction\(button\)\{[\s\S]*?querySelectorAll\('\.btn\.next-action'\)[\s\S]*?classList\.remove\('next-action'\)[\s\S]*?removeAttribute\('aria-current'\)[\s\S]*?classList\.add\('next-action'\)[\s\S]*?setAttribute\('aria-current','step'\)/);
});

test('wallet state and result state highlight only the action currently required',()=>{
  const renderWallet=html.slice(html.indexOf('function renderWallet'),html.indexOf('function clearWallet'));
  assert.match(renderWallet,/highlightNextAction\(!connected\|\|\(walletKind!=='demo'&&!rewardedWaveReady\)\?btnWallet:null\)/);
  const showWin=html.slice(html.indexOf('function showWin'),html.indexOf('function requireLocalWallet'));
  assert.match(showWin,/highlightNextAction\(btnContinue\.hidden\?btnNext:btnContinue\)/);
  assert.match(html,/function finishVerifiedClaim[\s\S]*?highlightNextAction\(btnNext\)/);
  assert.match(html,/function finishVerifiedContinue[\s\S]*?highlightNextAction\(btnNext\)/);
});
