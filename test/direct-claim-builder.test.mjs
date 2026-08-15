import test from 'node:test';
import assert from 'node:assert/strict';
import * as web3 from '@solana/web3.js';
import {buildDirectClaimTransaction,verifyFinalizedSettlementData} from '../public/browser-production.mjs';

const PLAYER='CpLcbMwPj8bBLXWKBu3koYpTTbPY8r8Sbzafi1Uk3eK7';
const REWARD='BtEdQBkQQMs1u1wFaMutrzVu54FyQrVWaRf2qpbxWqi4';
const STATE='5Har2Phjkr4geSchiQLcMMw7Y913srUwnfN8Ks3v41Sv';
const AGI='7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER';
const X1X='7z2PRr3SXJsVpvpqSnvMphjbwpWgigFXpXoozqjc3N46';
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SYSTEM='11111111111111111111111111111111';
const WRAPPER='EDbb88hG7UB8FvxcPqevjEA8yxQYGzjELLfBEDnVjNFd';
const INSTRUCTIONS='Sysvar1nstructions1111111111111111111111111';
const SESSION_DISC=Uint8Array.of(0x59,0x5f,0x33,0x2d,0x7f,0x2a,0xad,0xdf);
const RUN_DISC=Uint8Array.of(0x02,0x06,0x70,0x61,0x77,0x9f,0x00,0x8c);
function put64(data,offset,value){new DataView(data.buffer).setBigUint64(offset,BigInt(value),true)}
function runData({runId='11'.repeat(32),nextWave=2}={}){const d=new Uint8Array(214);d.set(RUN_DISC);d.set(new web3.PublicKey(STATE).toBytes(),8);d.set(new web3.PublicKey(PLAYER).toBytes(),40);d.set(Buffer.from(runId,'hex'),72);put64(d,204,nextWave);d[212]=1;d[213]=1;return d}
function sessionData({start=900,last=0,claimed=0}={}){const d=new Uint8Array(58);d.set(SESSION_DISC);d.set(new web3.PublicKey(PLAYER).toBytes(),8);put64(d,40,start);put64(d,48,last);d[56]=claimed;d[57]=1;return d}
function tokenData(amount){const d=new Uint8Array(165);put64(d,64,amount);return d}

test('direct Wave 1 Claim targets the canonical shared lower lane with exact economics',async()=>{
 const owner=new web3.PublicKey(REWARD),tokenOwner=new web3.PublicKey(TOKEN);
 const connection={
  async getMultipleAccountsInfo(){return [{owner,data:sessionData()},{owner:tokenOwner,data:tokenData(1_000_000_000_000n)},{owner:tokenOwner,data:tokenData(0n)}]},
  async getSlot(){return 1_000},
  async getLatestBlockhash(){return {blockhash:'11111111111111111111111111111111',lastValidBlockHeight:2_000}},
 };
 const {transaction,verification}=await buildDirectClaimTransaction({web3,connection,player:PLAYER,wave:1,identity:'verified-wave-1'});
 assert.equal(transaction.kind,'claim');
 assert.equal(transaction.instructions.length,2);
 const ix=transaction.instructions[0];
 assert.equal(ix.programId.toString(),REWARD);
 const wallet=new web3.PublicKey(PLAYER),state=new web3.PublicKey(STATE),session=web3.PublicKey.findProgramAddressSync([Buffer.from('session'),state.toBuffer(),wallet.toBuffer()],new web3.PublicKey(REWARD))[0];
 const agi=web3.PublicKey.findProgramAddressSync([wallet.toBuffer(),new web3.PublicKey(TOKEN).toBuffer(),new web3.PublicKey(AGI).toBuffer()],new web3.PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'))[0];
 const x1x=web3.PublicKey.findProgramAddressSync([wallet.toBuffer(),new web3.PublicKey(TOKEN).toBuffer(),new web3.PublicKey(X1X).toBuffer()],new web3.PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'))[0];
 assert.deepEqual(ix.keys.map(k=>[k.pubkey.toString(),k.isSigner,k.isWritable]),[
  [STATE,false,true],[session.toString(),false,true],[PLAYER,true,true],[AGI,false,true],[agi.toString(),false,true],[X1X,false,true],[x1x.toString(),false,true],[TOKEN,false,false],[SYSTEM,false,false]
 ]);
 assert.deepEqual([...ix.data],[0x61,0x00,0x47,0x9e,0x81,0x0f,0x18,0x88,1,0,0,0,0,0,0,0]);
 const memo=transaction.instructions[1];
 assert.equal(memo.programId.toString(),'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
 assert.equal(Buffer.from(memo.data).toString('utf8'),'NOVA_GRID:CLAIM_WAVE:1');
 assert.equal(verification.agiBurn,'10000000000');
 assert.equal(verification.x1xMintAmount,'100000000000');
 assert.equal(verification.kind,'claim-direct');
});

test('enabled wrapper sync is atomic after direct Claim and before memo',async()=>{
 const owner=new web3.PublicKey(REWARD),tokenOwner=new web3.PublicKey(TOKEN),runId='11'.repeat(32);
 const connection={
  async getMultipleAccountsInfo(){return [{owner,data:sessionData()},{owner:tokenOwner,data:tokenData(1_000_000_000_000n)},{owner:tokenOwner,data:tokenData(0n)}]},
  async getSlot(){return 1_000},
  async getLatestBlockhash(){return {blockhash:SYSTEM,lastValidBlockHeight:2_000}},
 };
 const {transaction,verification}=await buildDirectClaimTransaction({web3,connection,player:PLAYER,wave:1,identity:'verified-wave-1',runId,wrapperSyncEnabled:true});
 assert.equal(transaction.instructions.length,3);
 assert.deepEqual(transaction.instructions.map(ix=>ix.programId.toString()),[REWARD,WRAPPER,'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr']);
 const wallet=new web3.PublicKey(PLAYER),state=new web3.PublicKey(STATE),wrapper=new web3.PublicKey(WRAPPER),runBytes=Buffer.from(runId,'hex');
 const config=web3.PublicKey.findProgramAddressSync([Buffer.from('novagrid_config'),state.toBuffer()],wrapper)[0];
 const run=web3.PublicKey.findProgramAddressSync([Buffer.from('novagrid_run'),state.toBuffer(),wallet.toBuffer(),runBytes],wrapper)[0];
 const session=web3.PublicKey.findProgramAddressSync([Buffer.from('session'),state.toBuffer(),wallet.toBuffer()],new web3.PublicKey(REWARD))[0];
 const agi=web3.PublicKey.findProgramAddressSync([wallet.toBuffer(),new web3.PublicKey(TOKEN).toBuffer(),new web3.PublicKey(AGI).toBuffer()],new web3.PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'))[0];
 const x1x=web3.PublicKey.findProgramAddressSync([wallet.toBuffer(),new web3.PublicKey(TOKEN).toBuffer(),new web3.PublicKey(X1X).toBuffer()],new web3.PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'))[0];
 const sync=transaction.instructions[1];
 assert.deepEqual(sync.keys.map(k=>[k.pubkey.toString(),k.isSigner,k.isWritable]),[
  [config.toString(),false,false],[run.toString(),false,true],[STATE,false,false],[session.toString(),false,false],[PLAYER,true,true],
  [AGI,false,false],[agi.toString(),false,false],[X1X,false,false],[x1x.toString(),false,false],[INSTRUCTIONS,false,false],[SYSTEM,false,false],
 ]);
 assert.equal(Buffer.from(sync.data.subarray(0,8)).toString('hex'),'d19cb49fe02d07e0');
 assert.deepEqual(Buffer.from(sync.data.subarray(8,40)),runBytes);
 assert.equal(new DataView(sync.data.buffer,sync.data.byteOffset+40,8).getBigUint64(0,true),1n);
 assert.equal(verification.wrapperRun,run.toString());assert.equal(verification.runId,runId);assert.equal(verification.expectedNextWave,'2');
});

test('finalized synchronized Claim requires exact wrapper progression',()=>{
 const runId='11'.repeat(32),verification={kind:'claim-direct',identity:'verified-wave-1',player:PLAYER,beforeSessionLastClaim:'0',beforeFirst:'1000000000000',beforeSecond:'0',agiBurn:'10000000000',x1xMintAmount:'100000000000',wrapperRun:'run',runId,expectedNextWave:'2'};
 const rewardOwner=new web3.PublicKey(REWARD),tokenOwner=new web3.PublicKey(TOKEN),wrapperOwner=new web3.PublicKey(WRAPPER);
 const accounts=[{owner:rewardOwner,data:sessionData({last:1001})},{owner:tokenOwner,data:tokenData(990000000000n)},{owner:tokenOwner,data:tokenData(100000000000n)},{owner:wrapperOwner,data:runData({runId,nextWave:2})}];
 assert.deepEqual(verifyFinalizedSettlementData({web3,verification,accounts}),{status:'verified',kind:'claim-direct',identity:'verified-wave-1'});
 const stale=[...accounts.slice(0,3),{owner:wrapperOwner,data:runData({runId,nextWave:1})}];
 assert.throws(()=>verifyFinalizedSettlementData({web3,verification,accounts:stale}),/wrapper run did not advance/);
});

test('finalized direct Claim requires session advancement and exact token deltas',()=>{
 const verification={kind:'claim-direct',identity:'verified-wave-1',player:PLAYER,beforeSessionLastClaim:'0',beforeFirst:'1000000000000',beforeSecond:'0',agiBurn:'10000000000',x1xMintAmount:'100000000000'};
 const rewardOwner=new web3.PublicKey(REWARD),tokenOwner=new web3.PublicKey(TOKEN);
 const accounts=[{owner:rewardOwner,data:sessionData({last:1001})},{owner:tokenOwner,data:tokenData(990000000000n)},{owner:tokenOwner,data:tokenData(100000000000n)}];
 assert.deepEqual(verifyFinalizedSettlementData({web3,verification,accounts}),{status:'verified',kind:'claim-direct',identity:'verified-wave-1'});
 const wrong=[accounts[0],accounts[1],{owner:tokenOwner,data:tokenData(99999999999n)}];
 assert.throws(()=>verifyFinalizedSettlementData({web3,verification,accounts:wrong}),/token deltas mismatch/);
});
