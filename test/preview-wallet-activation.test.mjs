import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

function sourceIndex(name){
  const regular=html.indexOf(`function ${name}(`);
  const asynchronous=html.indexOf(`async function ${name}(`);
  return [regular,asynchronous].filter(index=>index>=0).sort((a,b)=>a-b)[0]??-1;
}
function extract(name,next){
  const start=sourceIndex(name);
  const end=sourceIndex(next);
  assert.notEqual(start,-1,`${name} source missing`);
  assert.ok(end>start,`${next} boundary missing`);
  return html.slice(start,end);
}

test('reward runtime expectation is exact-origin and Preview remains simulation-only',()=>{
  const source=extract('rewardRuntimeExpectedHere','beginRewardedRunAfterConnect');
  const expected=Function(`${source}; return rewardRuntimeExpectedHere;`)();
  assert.equal(expected({origin:'https://novagridx1.vercel.app',configuredOrigin:'https://novagridx1.vercel.app'}),true);
  assert.equal(expected({origin:'https://novagrid-canary.vercel.app',configuredOrigin:'https://novagrid-canary.vercel.app'}),true);
  assert.equal(expected({origin:'https://novagrid-i2euietyu-edwin-botoxs-projects.vercel.app',configuredOrigin:'https://novagridx1.vercel.app'}),false);
  assert.equal(expected({origin:'https://lookalike.example',configuredOrigin:'https://novagridx1.vercel.app'}),false);
});

test('wallet connection on a Preview exits runtime preparation without signing or claiming Production authority',()=>{
  const source=extract('beginRewardedRunAfterConnect','resetCurrentBoard');
  assert.match(source,/rewardRuntimeExpectedHere\(\)/);
  assert.match(source,/Preview simulation only · no signing or token movement/);
  assert.doesNotMatch(html,/pendingRewardActivation/);
  assert.match(source,/rewardedWaveReady=true/);
  assert.match(source,/aiBusy=false/);
  assert.match(source,/outcome:'simulation'/);
  assert.doesNotMatch(source,/signMessage|signTransaction|\.activate\(/);
});
