import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createNovaGridSettlementRuntime} from '../public/wallet-settlement-runtime.mjs';

const stickiness=await import('../public/wallet-stickiness.mjs').catch(()=>null);
const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');

function memoryStorage(initial={}){
  const data=new Map(Object.entries(initial));
  return {
    getItem:key=>data.has(key)?data.get(key):null,
    setItem:(key,value)=>data.set(key,String(value)),
    removeItem:key=>data.delete(key),
    snapshot:()=>Object.fromEntries(data),
  };
}

test('remembered wallet state stores only a versioned provider preference, never account authority',()=>{
  assert.ok(stickiness,'wallet stickiness module is required');
  const storage=memoryStorage();
  stickiness.rememberWalletPreference(storage,'x1');
  assert.deepEqual(JSON.parse(storage.snapshot()[stickiness.WALLET_PREFERENCE_KEY]),{version:1,kind:'x1'});
  assert.equal(stickiness.readWalletPreference(storage),'x1');
  assert.throws(()=>stickiness.rememberWalletPreference(storage,'backpack'),/unsupported/i);
  assert.equal(stickiness.readWalletPreference(storage),'x1');
  assert.throws(()=>stickiness.rememberWalletPreference(storage,'demo'),/unsupported/i);
  assert.equal(JSON.stringify(storage.snapshot()).includes('address'),false);
  stickiness.forgetWalletPreference(storage);
  assert.equal(stickiness.readWalletPreference(storage),'');
});

test('passive identity restoration reads provider-owned connected state without calling connect',()=>{
  assert.ok(stickiness,'wallet stickiness module is required');
  const address='oKaj53cTHEXWwraNim86KQMxaHmTCHxUoCkG7kC7vrJ';
  let connectCalls=0;
  const provider={
    isX1Wallet:true,isConnected:true,network:'mainnet-beta',
    publicKey:{toBase58:()=>address},
    connect(){connectCalls++;throw new Error('must not connect during restore')},
  };
  assert.deepEqual(stickiness.passiveWalletIdentity({kind:'x1',provider}),{kind:'x1',provider,address,network:'x1:mainnet'});
  assert.equal(connectCalls,0);
  assert.equal(stickiness.passiveWalletIdentity({kind:'x1',provider:{...provider,isConnected:false}}),null);
  assert.equal(stickiness.passiveWalletIdentity({kind:'x1',provider:{...provider,chain:'x1:testnet'}}),null);
  assert.equal(connectCalls,0);
});

test('removed wallet kinds can never restore provider-owned state',()=>{
  const address='BgTRijKVHNq1dCmn95QNp4HpoBJvQxSSW1foJtNrY6T6';
  let connectCalls=0;
  const provider={isBackpack:true,connected:true,chain:'x1:mainnet',publicKey:{toBase58:()=>address},connect(){connectCalls++}};
  assert.equal(stickiness.passiveWalletIdentity({kind:'backpack',provider}),null);
  assert.equal(stickiness.passiveWalletIdentity({kind:'backpack',provider:{...provider,chain:'mainnet'}}),null);
  assert.equal(stickiness.passiveWalletIdentity({kind:'backpack',provider:{...provider,connected:false}}),null);
  assert.equal(connectCalls,0);
});

test('stale Backpack preference is ignored and cleared without touching the provider',async()=>{
  const address='BgTRijKVHNq1dCmn95QNp4HpoBJvQxSSW1foJtNrY6T6';
  const provider={isBackpack:true,connected:true,network:'mainnet-beta',publicKey:{toBase58:()=>address},connect(){throw new Error('restore must never connect')}};
  assert.equal(stickiness.passiveWalletIdentity({kind:'backpack',provider}),null);
  assert.equal(stickiness.passiveWalletIdentity({kind:'backpack',provider}),null);

  const storage=memoryStorage({[stickiness.WALLET_PREFERENCE_KEY]:JSON.stringify({version:1,kind:'backpack'})});let applied=0;
  const restored=await stickiness.restoreRememberedWallet({
    storage,getProvider:()=>provider,
    apply:identity=>{applied++;return identity},timeoutMs:0,
  });
  assert.equal(restored,null);assert.equal(applied,0);
  assert.equal(stickiness.readWalletPreference(storage),'');
});

test('remembered provider restoration is bounded, clears stale state, and is inert when embedded',async()=>{
  assert.ok(stickiness,'wallet stickiness module is required');
  const address='oKaj53cTHEXWwraNim86KQMxaHmTCHxUoCkG7kC7vrJ';
  const calls={get:0,apply:0,connect:0,signMessage:0,signTransaction:0};
  const provider={isX1Wallet:true,isConnected:true,network:'mainnet',publicKey:{toBase58:()=>address},connect(){calls.connect++},signMessage(){calls.signMessage++},signTransaction(){calls.signTransaction++}};
  const storage=memoryStorage();stickiness.rememberWalletPreference(storage,'x1');
  const restored=await stickiness.restoreRememberedWallet({
    storage,timeoutMs:20,pollMs:1,delay:async()=>{},
    getProvider:()=>{calls.get++;return calls.get===3?provider:null},
    apply:identity=>{calls.apply++;return identity},
  });
  assert.equal(restored?.address,address);assert.equal(calls.apply,1);
  assert.deepEqual({connect:calls.connect,signMessage:calls.signMessage,signTransaction:calls.signTransaction},{connect:0,signMessage:0,signTransaction:0});

  const stale=memoryStorage();stickiness.rememberWalletPreference(stale,'x1');
  assert.equal(await stickiness.restoreRememberedWallet({storage:stale,timeoutMs:0,getProvider:()=>null,apply:()=>{throw new Error('must not apply')}}),null);
  assert.equal(stickiness.readWalletPreference(stale),'');

  const embedded=memoryStorage();stickiness.rememberWalletPreference(embedded,'x1');let embeddedGets=0;
  assert.equal(await stickiness.restoreRememberedWallet({storage:embedded,embedded:true,getProvider:()=>{embeddedGets++;return provider},apply:()=>{throw new Error('must not apply')}}),null);
  assert.equal(embeddedGets,0);assert.equal(stickiness.readWalletPreference(embedded),'x1');
});

test('account lifecycle invalidation prevents a prior authenticated run from being reused',async()=>{
  const origin='https://novagridx1.vercel.app';
  const first='oKaj53cTHEXWwraNim86KQMxaHmTCHxUoCkG7kC7vrJ';
  const second='BgTRijKVHNq1dCmn95QNp4HpoBJvQxSSW1foJtNrY6T6';
  let address=first,signMessageCalls=0;
  const provider={async signMessage(){signMessageCalls++;return new Uint8Array(64).fill(1)}};
  const runtime=createNovaGridSettlementRuntime({
    root:{location:{protocol:'https:',origin},navigator:{locks:{request:async(_name,fn)=>fn()}}},
    config:{enabled:true,killSwitch:false,productionOrigin:origin,verifierOrigin:origin},
    adapters:{
      now:()=>1_000,
      wallet:{getState:()=>({connected:true,address,network:'x1:mainnet'}),getProvider:()=>provider},
      session:{readCanonical:async()=>({address:'session'})},
      auth:{
        requestMessage:async({player,wave})=>({player,wave,nonceId:`nonce-${player}`,messageBytes:new Uint8Array([1]),expiresAt:2_000}),
        exchange:async({player})=>({player,wave:1,accessToken:`token-${player}`,challengeId:`challenge-${player}`,runId:'11'.repeat(32),aiSeed:'seed',expiresAt:2_000}),
      },
    },
  });
  await runtime.activate({wave:1});
  assert.equal(runtime.snapshot().wallet,first);assert.equal(signMessageCalls,1);
  runtime.invalidateWalletIdentity();
  assert.deepEqual(runtime.snapshot(),{phase:'idle',wallet:'',wave:null,kind:null,disclosure:null,error:null,signature:null,challenge:null});
  address=second;
  await runtime.activate({wave:1});
  assert.equal(runtime.snapshot().wallet,second);assert.equal(signMessageCalls,2);
});

test('standalone page wires sticky identity to an explicit Start action with no embedded restoration',()=>{
  assert.doesNotMatch(html,/id="btnStartRewardedRun"/);
  assert.match(html,/import\('\.\/wallet-stickiness\.mjs\?v=direct-claim-run-v20'\)/);
  assert.match(html,/rememberWalletPreference\(localStorage,kind\)/);
  assert.match(html,/forgetWalletPreference\(localStorage\)/);
  assert.match(html,/restoreRememberedWallet\(\{[\s\S]*?embedded:document\.documentElement\.classList\.contains\('moltlab-embedded'\)[\s\S]*?getProvider:getWalletProvider[\s\S]*?apply:restoreWalletIdentity/s);
  assert.match(html,/btnWallet\.addEventListener\('click',handlePrimaryWalletAction\)/);
  assert.match(html,/function restoreWalletIdentity\(identity\)[\s\S]*?bindWalletLifecycle\(identity\.provider\)[\s\S]*?return true/s);
  assert.doesNotMatch(html.match(/function restoreWalletIdentity\(identity\)[\s\S]*?\n\}/)?.[0]||'',/\.connect\(|signMessage|signTransaction|beginRewardedRunAfterConnect/);
  assert.match(html,/provider\.on\('accountChanged',key=>\{[\s\S]*?const address=resolveWalletAccountAddress\(key,provider\)/s);
  assert.match(html,/function walletPublicKey\(result,provider\)\{[\s\S]*?result\.address[\s\S]*?result\.account[\s\S]*?result\.detail/s);
  assert.match(html,/if\(address&&address===walletAddress\)\{renderWallet\(\);return;\}[\s\S]*?invalidateRewardedWalletIdentity\(\)/s);
  assert.match(html,/provider\.on\('disconnect',[\s\S]*?invalidateRewardedWalletIdentity\(\)/s);
});

test('a passively restored wallet refreshes its provider on the first explicit tap instead of authorizing through stale transport',async()=>{
  const start=html.indexOf('async function handlePrimaryWalletAction()');
  const end=html.indexOf('function openWallet()',start);
  assert.ok(start>=0&&end>start);
  const source=html.slice(start,end);
  const calls=[];
  const run=new Function('connectWallet','startRewardedRunExplicit','openWallet',`
    let walletAddress='CpLcbMwPj8bBLXWKBu3koYpTTbPY8r8Sbzafi1Uk3eK7';
    let walletKind='x1';
    let rewardedWaveReady=false;
    let walletRestoredPassively=true;
    ${source}
    return handlePrimaryWalletAction();
  `);
  await run(
    async(kind,options)=>{calls.push(['connect',kind,options]);return true},
    async()=>{calls.push(['authorize']);return true},
    ()=>{calls.push(['choose']);return true},
  );
  assert.deepEqual(calls,[['connect','x1',{forceInteractive:true}]]);
});

test('Nova Grid never calls provider.disconnect; Disconnect Wallet clears only the dapp identity',()=>{
  assert.doesNotMatch(html,/\.disconnect\s*\(/);
  const disconnectSource=html.slice(html.indexOf('async function disconnectWallet'),html.indexOf('function invalidateRewardedWalletIdentity'));
  assert.match(disconnectSource,/forgetWalletPreference\(localStorage\)/);
  assert.match(disconnectSource,/invalidateRewardedWalletIdentity\(\)/);
  assert.match(disconnectSource,/clearWallet\(\)/);
});

test('X1 object-shaped account events normalize every supported nested address form',()=>{
  const source=html.slice(html.indexOf('function walletPublicKey'),html.indexOf('function normalizeWalletNetwork'));
  const walletPublicKey=Function(`${source};return walletPublicKey`)();
  const key={toBase58:()=> 'RestoredAddress111111111111111111111111111'};
  for(const event of [
    {publicKey:key},{address:'AddressField1111111111111111111111111111'},
    {account:{publicKey:key}},{account:{address:'NestedAddress11111111111111111111111111'}},
    {detail:{publicKey:key}},{detail:{address:'DetailAddress11111111111111111111111111'}},
    {detail:{account:{publicKey:key}}},
  ])assert.notEqual(walletPublicKey(event,null),'');
  assert.equal(walletPublicKey({},{}),'');
});


test('provider authority resolves same-address wrappers and real account changes fail closed',()=>{
  const start=html.indexOf('function walletPublicKey(result,provider)');
  const end=html.indexOf('function normalizeWalletNetwork',start);
  assert.ok(start>=0&&end>start);
  const helpers=new Function(`${html.slice(start,end)};return {walletPublicKey,resolveWalletAccountAddress}`)();
  const current='CpLcbMwPj8bBLXWKBu3koYpTTbPY8r8Sbzafi1Uk3eK7';
  const next='oKaj53cTHEXWwraNim86KQMxaHmTCHxUoCkG7kC7vrJ';
  const misleading={publicKey:{toString:()=> 'not-the-current-wallet'}};
  assert.equal(helpers.resolveWalletAccountAddress(misleading,{publicKey:{toBase58:()=>current}}),current);
  const staleOldWrapper={publicKey:{toBase58:()=>current}};
  assert.equal(helpers.resolveWalletAccountAddress(staleOldWrapper,{publicKey:{toBase58:()=>next}}),next);
  assert.notEqual(helpers.resolveWalletAccountAddress(staleOldWrapper,{publicKey:{toBase58:()=>next}}),current);
});
