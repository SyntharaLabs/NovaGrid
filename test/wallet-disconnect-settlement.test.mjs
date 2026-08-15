import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

function extractFunction(name,nextName){
  const start=html.indexOf(`function ${name}`);
  const plainEnd=html.indexOf(`function ${nextName}`,start+1);
  const asyncEnd=html.indexOf(`async function ${nextName}`,start+1);
  const end=[plainEnd,asyncEnd].filter(value=>value>=0).sort((a,b)=>a-b)[0]??-1;
  assert.notEqual(start,-1,`${name} must exist`);
  assert.notEqual(end,-1,`${nextName} must follow ${name}`);
  return html.slice(start,end);
}

test('a provider disconnect during a submitted Claim preserves wallet identity and starts read-only recovery',async()=>{
  const source=extractFunction('handleWalletProviderDisconnect','connectWallet');
  const run=new Function(`
    let walletProvider={id:'provider'},walletAddress='CpLcbMwPj8bBLXWKBu3koYpTTbPY8r8Sbzafi1Uk3eK7';
    let invalidations=0,clears=0,recoveries=0;
    const productionRuntime={snapshot:()=>({phase:'submitted',kind:'claim',signature:'sig'})};
    const invalidateRewardedWalletIdentity=()=>{invalidations++};
    const clearWallet=()=>{walletAddress='';clears++};
    const schedulePassiveSettlementRecovery=()=>{recoveries++;return Promise.resolve()};
    const walletMessage={textContent:''},msg={textContent:''};
    ${source}
    return async()=>{
      handleWalletProviderDisconnect(walletProvider);
      await Promise.resolve();
      return {walletAddress,invalidations,clears,recoveries,message:msg.textContent};
    };
  `)();
  const result=await run();
  assert.equal(result.walletAddress,'CpLcbMwPj8bBLXWKBu3koYpTTbPY8r8Sbzafi1Uk3eK7');
  assert.equal(result.invalidations,0);
  assert.equal(result.clears,0);
  assert.equal(result.recoveries,1);
  assert.match(result.message,/transaction/i);
  assert.match(result.message,/status/i);
});

test('a real provider disconnect with no submitted transaction clears wallet identity',()=>{
  const source=extractFunction('handleWalletProviderDisconnect','connectWallet');
  const run=new Function(`
    let walletProvider={id:'provider'},walletAddress='wallet';
    let invalidations=0,clears=0,recoveries=0;
    const productionRuntime={snapshot:()=>({phase:'challenge-ready',kind:null,signature:null})};
    const invalidateRewardedWalletIdentity=()=>{invalidations++};
    const clearWallet=()=>{walletAddress='';clears++};
    const schedulePassiveSettlementRecovery=()=>{recoveries++};
    const walletMessage={textContent:''},msg={textContent:''};
    ${source}
    return ()=>{handleWalletProviderDisconnect(walletProvider);return {walletAddress,invalidations,clears,recoveries};};
  `)();
  assert.deepEqual(run(),{walletAddress:'',invalidations:1,clears:1,recoveries:0});
});
