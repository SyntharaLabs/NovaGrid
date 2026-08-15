import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

test('any Claim with a transaction signature offers status recovery instead of Retry Claim',()=>{
  assert.match(html,/if\(snapshot\?\.signature\)/);
  assert.match(html,/actionButton\.textContent=`Check \$\{kind==='claim'\?'Claim':'Continue'\} Status`/);
  assert.match(html,/if\(pendingSettlementRecoveryKind\)\{recoverProductionSettlement\(pendingSettlementRecoveryKind\);return;\}/);
  assert.match(html,/await productionRuntime\.recoverPending\(\)/);
  assert.match(html,/walletLaunchFlowReady=import\('\.\/wallet-launch-flow\.mjs\?v=direct-claim-run-v20'\)/);
  assert.match(html,/applyRecovered:applyRecoveredSettlement/);
  assert.match(html,/function schedulePassiveSettlementRecovery\(expectedEpoch=walletActionEpoch\)[\s\S]*?productionRuntime\.recoverPending\(\)/);
  assert.match(html,/function onReturnToGame\(\)\{[\s\S]*?!walletAddress[\s\S]*?Connect your wallet to play\.[\s\S]*?reconcileFinalizedClaimUi\(\)[\s\S]*?schedulePassiveSettlementRecovery\(\)/);
  assert.ok(html.includes("window.addEventListener('pageshow',onReturnToGame);"));
  assert.match(html,/no second Claim was submitted/);
  assert.match(html,/A transaction signature exists\. Automatic verification is continuing; do not approve another transaction/);
  assert.match(html,/no second transaction will be submitted/);
});

test('Claim receipt exposes submitted progress and only finalized verified success',()=>{
  assert.match(html,/id="claimReceipt"[^>]*aria-live="polite"[^>]*hidden/);
  assert.match(html,/id="claimReceiptStatus"/);
  assert.match(html,/id="claimReceiptDetails"/);
  assert.match(html,/id="claimReceiptLink"/);
  assert.match(html,/function x1BenchTransactionUrl\(signature\)[\s\S]*?\^\[1-9A-HJ-NP-Za-km-z\]\{80,90\}\$/);
  assert.match(html,/https:\/\/x1bench\.vercel\.app\/\?network=mainnet#/);
  assert.match(html,/case 'submitted':[\s\S]*?status:`\$\{action\} submitted · waiting for X1…`[\s\S]*?Signature saved/);
  assert.match(html,/case 'confirmed':[\s\S]*?status:`\$\{action\} confirmed on X1 · verifying rewards…`/);
  assert.match(html,/case 'finalized':[\s\S]*?status:`\$\{action\} finalized and verified`/);
  assert.match(html,/function finishVerifiedClaim\(finalized\)[\s\S]*?Claim successful[\s\S]*?Wave \$\{wave\}[\s\S]*?\$\{reward\.agi\} AGI burned[\s\S]*?\$\{reward\.x1x\} X1X minted/);
  assert.match(html,/const finalized=await productionRuntime\.claim\(\);finishVerifiedClaim\(finalized\)/);
  assert.doesNotMatch(html,/await productionRuntime\.claim\(\);finishLocalClaim\(\)/);
});

test('Claim and Continue hide every X1Bench link until verified UI completion',async()=>{
  assert.match(html,/\.claim-receipt\.waiting strong::before[\s\S]*?content:'⏳'[\s\S]*?animation:hourglass/);
  assert.match(html,/@keyframes hourglass/);
  assert.match(html,/case 'awaiting-review':case 'signing-detached':[\s\S]*?variant:'waiting'/);
  const phaseBlock=(phase,next)=>html.slice(html.indexOf(`case '${phase}'`),html.indexOf(`case '${next}'`));
  for(const [phase,next] of [['signed','submitted'],['submitted','confirmed'],['confirmed','finalized']]){
    const block=phaseBlock(phase,next);
    assert.doesNotMatch(block,/X1Bench/);
    assert.doesNotMatch(block,/signature:state\.signature/);
    assert.match(block,/variant:'waiting'/);
  }
  const failure=html.slice(html.indexOf('function renderSettlementFailure'),html.indexOf('function renderSettlementState'));
  assert.doesNotMatch(failure,/X1Bench|signature:/);
  const recoveryAnchor=html.indexOf('pendingSettlementRecoveryKind=kind;actionButton.disabled=false');
  const recoveryStart=html.lastIndexOf('if(snapshot?.signature){',recoveryAnchor);
  const recovery=html.slice(recoveryStart,html.indexOf('return;',recoveryAnchor));
  assert.doesNotMatch(recovery,/X1Bench|signature:/);
  assert.doesNotMatch(html,/Track pending transaction on X1Bench/);
  assert.match(html,/if\(signature&&variant==='verified'\)\{claimReceiptLink\.target=isPhone\(\)\?'_self':'_blank';claimReceiptLink\.href=x1BenchTransactionUrl\(signature\)/);
  assert.match(html,/case 'finalized':[\s\S]*?signature:state\.signature[\s\S]*?View verified transaction on X1Bench[\s\S]*?variant:'verified'/);
  const runtime=await readFile(new URL('../public/wallet-settlement-runtime.mjs',import.meta.url),'utf8');
  assert.match(runtime,/PUBLIC_PHASES=new Set\([\s\S]*?'signed'/);
  assert.match(runtime,/recovery\?\.write\?\.\(pending\);\s*publish\('signed',\{signature:inspected\.signature\}\);[\s\S]*?sendOnce/);
});

test('a preserved signature is never presented as blocked or as requiring another approval',()=>{
  assert.match(html,/if\(state\?\.error&&\!\(state\.phase==='unresolved'&&state\.signature\)\)/);
  assert.match(html,/Transaction still confirming on X1 · no action needed\./);
});

test('acknowledged Continue history clears before Wave 2 resumes and cannot contaminate the next Claim',()=>{
  const acknowledge=html.slice(html.indexOf('function acknowledgeFinalizedSettlement'),html.indexOf('function onNext'));
  assert.match(acknowledge,/ackFinalized[\s\S]*?finalizedSettlementSignature=null;clearClaimReceipt\(\);return true/);
  assert.match(html,/if\(winAction==='resume'\)\{if\(acknowledgeFinalizedSettlement\(\)\)resumeVerifiedContinue\(\);return;\}/);
});

test('new Claim clears stale receipt and failure cannot use success wording',()=>{
  assert.match(html,/function clearClaimReceipt\(\)[\s\S]*?claimReceipt\.hidden=true[\s\S]*?claimReceiptLink\.removeAttribute\('href'\)/);
  assert.match(html,/const actionButton=kind==='continue'\?btnContinue:btnNext;\s*pendingSettlementRecoveryKind=null;\s*clearClaimReceipt\(\)/);
  assert.match(html,/function renderSettlementFailure\(state\)[\s\S]*?action=state\?\.kind==='continue'\?'Continue':'Claim'[\s\S]*?`\$\{action\} not completed`/);
  assert.doesNotMatch(html,/linkLabel='View transaction on X1Bench'/);
});

test('a catch after finalized Claim restores success and never offers Retry Claim',()=>{
  assert.match(html,/catch\(error\)\{\s*const snapshot=productionRuntime\?\.snapshot\?\.\(\);\s*if\(snapshot\?\.phase==='finalized'&&snapshot\.signature\)\{[\s\S]*?finishVerifiedClaim\(\{status:'finalized',signature:snapshot\.signature,wave:snapshot\.wave\}\);[\s\S]*?return;/);
  assert.match(html,/if\(snapshot\?\.phase==='finalized'&&snapshot\.signature\)[\s\S]*?if\(snapshot\?\.signature\)/);
});


test('returning from X1Bench reconciles a finalized Claim in place and exposes the next wave without resubmission',()=>{
  assert.ok(html.includes("if(snapshot?.phase!=='finalized'||snapshot.kind!=='claim'||!snapshot.signature||!isValidRewardWave(snapshot.wave))return false;"));
  assert.ok(html.includes("finishVerifiedClaim({status:'finalized',signature:snapshot.signature,wave:snapshot.wave});"));
  assert.match(html,/window\.addEventListener\('pageshow',onReturnToGame\)/);
  assert.match(html,/window\.addEventListener\('focus',onReturnToGame\)/);
  assert.match(html,/visibilityState==='visible'\)onReturnToGame\(\)/);
  assert.ok(html.includes("if(state?.phase==='finalized'&&state.kind==='claim'&&state.signature&&isValidRewardWave(state.wave))finishVerifiedClaim({status:'finalized',signature:state.signature,wave:state.wave});"));
  const finish=html.slice(html.indexOf('function finishVerifiedClaim'),html.indexOf('function finishLocalContinue'));
  assert.match(finish,/const alreadyApplied=finalizedSettlementSignature===signature/);
  assert.match(finish,/if\(!alreadyApplied\)\{[\s\S]*?simulatedAgiBurned\+=reward\.agi[\s\S]*?simulatedX1xMinted\+=reward\.x1x/);
  assert.match(finish,/btnNext\.disabled=false[\s\S]*?highlightNextAction\(btnNext\)/);
});
