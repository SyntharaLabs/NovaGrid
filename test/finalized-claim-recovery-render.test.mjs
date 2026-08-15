import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

function sourceBetween(startText,endText){
  const start=html.indexOf(startText),end=html.indexOf(endText,start+1);
  assert.notEqual(start,-1,`${startText} must exist`);
  assert.notEqual(end,-1,`${endText} must follow ${startText}`);
  return html.slice(start,end);
}

test('finalized Claim recovery renders without relying on showWin local variables',()=>{
  const source=sourceBetween('function showRecoveredClaim','async function showRecoveredContinue');
  const run=new Function(`
    let wave=0,productionRunId='run',bestWave=0,streak=0;
    const elements=new Map(['winTitle','winWho','stMoves','stYou','stAI','stTime','stBest','stStreak','coach','trophy','winOverlay'].map(id=>[id,{textContent:'',classList:{add(){}}}]));
    const document={getElementById:id=>elements.get(id)};
    const btnContinue={hidden:false},btnEndRun={hidden:false};
    let finished=null;
    const finishVerifiedClaim=value=>{finished=value};
    ${source}
    return ()=>{const recovered={status:'finalized',signature:'sig',kind:'claim',wave:1,runId:'next'};showRecoveredClaim(recovered);return {wave,productionRunId,finished,title:elements.get('winTitle').textContent};};
  `)();
  assert.deepEqual(run(),{wave:1,productionRunId:'next',finished:{status:'finalized',signature:'sig',kind:'claim',wave:1,runId:'next'},title:'CLAIM RECOVERED!'});
});

test('malformed finalized Claim state never reaches reward rendering',()=>{
  const source=sourceBetween('function reconcileFinalizedClaimUi','function finishLocalContinue');
  for(const invalidWave of [null,0,101,'1']){
    let finished=0;
    const run=new Function('productionRuntime','finishVerifiedClaim','isValidRewardWave',`${source};return reconcileFinalizedClaimUi`)({
      snapshot:()=>({phase:'finalized',kind:'claim',signature:'old-sig',wave:invalidWave}),
    },()=>{finished++},value=>Number.isSafeInteger(value)&&value>=1&&value<=100);
    assert.equal(run(),false);
    assert.equal(finished,0);
  }
});

test('finalized Continue recovery renders without relying on showWin local variables',async()=>{
  const source=sourceBetween('async function showRecoveredContinue','async function applyRecoveredSettlement');
  const run=new Function(`
    let wave=0,productionRunId='run',bestWave=0,streak=0;
    const elements=new Map(['winTitle','winWho','stMoves','stYou','stAI','stTime','stBest','stStreak','coach','trophy','winOverlay'].map(id=>[id,{textContent:'',classList:{add(){}}}]));
    const document={getElementById:id=>elements.get(id)};
    const btnEndRun={hidden:false};
    const productionRuntime={createWaveChallenge:async()=>({challenge:{wave:2}})};
    let finished=null;
    const finishVerifiedContinue=(recovered,next)=>{finished={recovered,next}};
    ${source}
    return async()=>{const recovered={status:'finalized',signature:'sig',kind:'continue',wave:2,runId:'next'};await showRecoveredContinue(recovered);return {wave,productionRunId,finished,title:elements.get('winTitle').textContent};};
  `)();
  const recovered={status:'finalized',signature:'sig',kind:'continue',wave:2,runId:'next'};
  assert.deepEqual(await run(),{wave:2,productionRunId:'next',finished:{recovered,next:{challenge:{wave:2}}},title:'CONTINUE RECOVERED!'});
});
