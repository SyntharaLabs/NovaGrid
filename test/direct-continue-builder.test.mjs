import test from 'node:test';
import assert from 'node:assert/strict';
import * as web3 from '@solana/web3.js';
import {buildDirectContinueTransaction,quoteDirectContinue,verifyFinalizedSettlementData,verifyFinalizedDirectContinueTransaction,CHAIN} from '../public/browser-production.mjs';

const PLAYER='CpLcbMwPj8bBLXWKBu3koYpTTbPY8r8Sbzafi1Uk3eK7';
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SYSTEM='11111111111111111111111111111111';
const MEMO='MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
function put64(data,offset,value){new DataView(data.buffer).setBigUint64(offset,BigInt(value),true)}
function tokenData({mint,owner,amount}){const d=new Uint8Array(165);d.set(new web3.PublicKey(mint).toBytes(),0);d.set(new web3.PublicKey(owner).toBytes(),32);put64(d,64,amount);d[108]=1;return d}
function mintData(supply){const d=new Uint8Array(82);put64(d,36,supply);d[44]=9;d[45]=1;return d}

test('direct Continue matches MoltWing atomic memo, wrap, XDEX swap, and AGI burn',async()=>{
 const wallet=new web3.PublicKey(PLAYER),tokenOwner=new web3.PublicKey(TOKEN),xdexOwner=new web3.PublicKey(CHAIN.xdexProgram);
 const authority=web3.PublicKey.findProgramAddressSync([Buffer.from(CHAIN.xdexAuthoritySeed)],xdexOwner)[0];
 const reserveIn=2_844_453_778_687n,reserveOut=43_641_547_458_796_085n,agiSupply=9_000_000_000_000_000n;
 const connection={
  async getBalance(){return 60_000_000},
  async getMultipleAccountsInfo(){return [
   {executable:true,owner:xdexOwner,data:new Uint8Array()},
   {owner:xdexOwner,data:new Uint8Array()},{owner:xdexOwner,data:new Uint8Array()},{owner:xdexOwner,data:new Uint8Array()},
   {owner:tokenOwner,data:mintData(1_000_000_000n)},{owner:tokenOwner,data:mintData(agiSupply)},
   {owner:tokenOwner,data:tokenData({mint:CHAIN.wxntMint,owner:authority,amount:reserveIn})},
   {owner:tokenOwner,data:tokenData({mint:CHAIN.agiMint,owner:authority,amount:reserveOut})},
   {owner:tokenOwner,data:tokenData({mint:CHAIN.wxntMint,owner:wallet,amount:0n})},
   {owner:tokenOwner,data:tokenData({mint:CHAIN.agiMint,owner:wallet,amount:25n})},
  ]},
  async getLatestBlockhash(){return {blockhash:SYSTEM,lastValidBlockHeight:2_000}},
 };
 const quote=quoteDirectContinue({reserveIn,reserveOut});
 const {transaction,verification}=await buildDirectContinueTransaction({web3,connection,player:PLAYER,wave:3,identity:'continue:challenge-3'});
 assert.equal(transaction.kind,'continue');
 assert.deepEqual(transaction.instructions.map(ix=>ix.programId.toString()),[MEMO,SYSTEM,TOKEN,CHAIN.xdexProgram,TOKEN]);
 assert.equal(Buffer.from(transaction.instructions[0].data).toString('utf8'),'NOVA_GRID:CONTINUE_WAVE:3\nBuy & burn 0.05 XNT of AGI\nX1 Blockchain');
 assert.equal(new DataView(transaction.instructions[1].data.buffer,transaction.instructions[1].data.byteOffset+4,8).getBigUint64(0,true),50_000_000n);
 assert.equal(transaction.instructions[2].data[0],17);
 assert.equal(Buffer.from(transaction.instructions[3].data.subarray(0,8)).toString('hex'),'8fbe5adac41e33de');
 assert.equal(new DataView(transaction.instructions[3].data.buffer,transaction.instructions[3].data.byteOffset+8,8).getBigUint64(0,true),50_000_000n);
 assert.equal(new DataView(transaction.instructions[3].data.buffer,transaction.instructions[3].data.byteOffset+16,8).getBigUint64(0,true),quote.minOut);
 assert.equal(transaction.instructions[4].data[0],8);
 assert.equal(new DataView(transaction.instructions[4].data.buffer,transaction.instructions[4].data.byteOffset+1,8).getBigUint64(0,true),quote.minOut);
 assert.equal(verification.kind,'continue-direct');assert.equal(verification.xntIn,'50000000');assert.equal(verification.agiBurn,String(quote.minOut));
 assert.equal(transaction.instructions.some(ix=>ix.programId.toString()===CHAIN.program),false);
});

test('finalized direct Continue proves exact XNT input and AGI supply burn',()=>{
 const tokenOwner=new web3.PublicKey(TOKEN),authority=web3.PublicKey.findProgramAddressSync([Buffer.from(CHAIN.xdexAuthoritySeed)],new web3.PublicKey(CHAIN.xdexProgram))[0];
 const verification={kind:'continue-direct',identity:'continue:challenge-3',xntVault:CHAIN.xntVault,agiVault:CHAIN.agiVault,agiMint:CHAIN.agiMint,beforeXntVault:'1000000000',beforeAgiVault:'8000000000000',beforeAgiSupply:'9000000000000',xntIn:'50000000',agiBurn:'700000000000'};
 const accounts=[
  {owner:tokenOwner,data:tokenData({mint:CHAIN.wxntMint,owner:authority,amount:1_050_000_000n})},
  {owner:tokenOwner,data:tokenData({mint:CHAIN.agiMint,owner:authority,amount:7_200_000_000_000n})},
  {owner:tokenOwner,data:mintData(8_300_000_000_000n)},
 ];
 assert.deepEqual(verifyFinalizedSettlementData({web3,verification,accounts}),{status:'verified',kind:'continue-direct',identity:'continue:challenge-3'});
 const wrongBurn=[accounts[0],accounts[1],{owner:tokenOwner,data:mintData(8_300_000_000_001n)}];
 assert.throws(()=>verifyFinalizedSettlementData({web3,verification,accounts:wrongBurn}),/AGI burn mismatch/);
});

test('finalized direct Continue uses transaction-local token deltas so concurrent pool swaps cannot corrupt verification',()=>{
 const userAgi='FPPiHjaXMuYbkCfKHGCq6CfsvMgqQ8C5e7w4whmwXSqM';
 const verification={kind:'continue-direct',identity:'continue:challenge-3',xntVault:CHAIN.xntVault,agiVault:CHAIN.agiVault,userAgi,xntIn:'50000000',agiBurn:'700'};
 const keys=[CHAIN.xntVault,CHAIN.agiVault,userAgi].map(value=>new web3.PublicKey(value));
 const record={meta:{err:null,preTokenBalances:[
  {accountIndex:0,mint:CHAIN.wxntMint,uiTokenAmount:{amount:'1000'}},{accountIndex:1,mint:CHAIN.agiMint,uiTokenAmount:{amount:'8000'}},{accountIndex:2,mint:CHAIN.agiMint,uiTokenAmount:{amount:'25'}},
 ],postTokenBalances:[
  {accountIndex:0,mint:CHAIN.wxntMint,uiTokenAmount:{amount:'50001000'}},{accountIndex:1,mint:CHAIN.agiMint,uiTokenAmount:{amount:'7200'}},{accountIndex:2,mint:CHAIN.agiMint,uiTokenAmount:{amount:'125'}},
 ]},transaction:{message:{accountKeys:keys}}};
 assert.deepEqual(verifyFinalizedDirectContinueTransaction({web3,verification,record}),{status:'verified',kind:'continue-direct',identity:'continue:challenge-3'});
 const concurrentPoolSnapshot={...record,meta:{...record.meta,postTokenBalances:record.meta.postTokenBalances.map((entry,index)=>index===0?{...entry,uiTokenAmount:{amount:'90000000'}}:entry)}};
 assert.throws(()=>verifyFinalizedDirectContinueTransaction({web3,verification,record:concurrentPoolSnapshot}),/XNT input mismatch/);
});
