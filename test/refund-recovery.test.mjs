import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeFunctionData,encodeAbiParameters,encodeEventTopics,zeroHash} from 'viem';
import {prepareExpiredRecovery,claimHash} from '../src/refund-recovery.mjs';
import {normalizeDeployment} from '../src/deployment.mjs';
import {jobABI} from '../src/job-abi.mjs';
import {fixture,rpcFor,NOW,BLOCK,addr,digest} from './fixtures/session.mjs';
const s=fixture(),config=normalizeDeployment({version:1,chainId:'196',rpcUrl:'https://rpc.invalid',escrow:s.escrow,adapter:s.adapter,processor:s.processor,circuitId:'7'});
const claim={cumulativeAmount:600000n,deliverable:digest(901),optParams:'0x'};
async function setup({status=1,pending=zeroHash,expiredAt=NOW-1n}={}) {
  const base=rpcFor(s),j={...await base.readContract({functionName:'getJob',blockNumber:BLOCK}),status,expiredAt,description:'expired work'};
  const calls=[],rpc={...base,getBlock:async({blockNumber=BLOCK})=>base.getBlock({blockNumber}),getBytecode:async()=> '0x6000',
    readContract:async args=>{
      const values={paused:false,decimals:6,symbol:'TEST',getJob:j,pendingClaimHash:pending,EVALUATION_GRACE_PERIOD:3600n};
      return Object.hasOwn(values,args.functionName)?values[args.functionName]:base.readContract(args);
    },call:async tx=>{calls.push(tx);return {data:'0x'};}};
  return {rpc,j,calls,args:{jobId:1n,expected:{...j}}};
}
test('expired pending claim is rejected separately before a refund can be reviewed',async()=>{
  const {rpc,args,calls}=await setup({pending:claimHash(claim)});
  const first=await prepareExpiredRecovery(config,rpc,s.client,{...args,claim},NOW);
  const decoded=decodeFunctionData({abi:jobABI,data:first.data});
  assert.equal(decoded.functionName,'rejectClaim');assert.deepEqual(decoded.args,[1n,600000n,claim.deliverable,zeroHash,'0x']);
  assert.match(first.summary,/pays nobody/);assert.equal(calls.length,1);
  const cleared=await setup();const next=await prepareExpiredRecovery(config,cleared.rpc,s.client,cleared.args,NOW);
  assert.equal(decodeFunctionData({abi:jobABI,data:next.data}).functionName,'claimRefund');
  assert.equal(next.account,s.client);assert.equal(next.value,0n);
});
test('refund recovery checks buyer, expiry on chain, lifecycle, reviewed amounts and simulation',async()=>{
  const {rpc,args,j,calls}=await setup();
  await assert.rejects(prepareExpiredRecovery(config,rpc,s.provider,args,NOW),/buyer/);
  await assert.rejects(prepareExpiredRecovery(config,rpc,s.client,{...args,expected:{...j,budget:j.budget+1n}},NOW),/Job changed/);
  const active=await setup({expiredAt:NOW+1n});await assert.rejects(prepareExpiredRecovery(config,active.rpc,s.client,active.args,NOW),/not expired/);
  const closed=await setup({status:3});await assert.rejects(prepareExpiredRecovery(config,closed.rpc,s.client,closed.args,NOW),/closed/);
  assert.equal(calls.length,0);
  await assert.rejects(prepareExpiredRecovery(config,{...rpc,call:async()=>{throw new Error('simulation reverted');}},s.client,args,NOW),/simulation/);
});
test('final-submission refunds respect the actual evaluation grace period',async()=>{
  const early=await setup({status:2,pending:claimHash(claim)});
  await assert.rejects(prepareExpiredRecovery(config,early.rpc,s.client,early.args,NOW),/grace period/);
  const mature=await setup({status:2,expiredAt:NOW-3600n,pending:claimHash(claim)});
  const tx=await prepareExpiredRecovery(config,mature.rpc,s.client,mature.args,NOW);
  assert.equal(decodeFunctionData({abi:jobABI,data:tx.data}).functionName,'claimRefund');
});
test('after reload, confirmed claim receipt must match escrow, job, provider and current hash',async()=>{
  const {rpc,args}=await setup({pending:claimHash(claim)});
  const topics=encodeEventTopics({abi:jobABI,eventName:'ClaimSubmitted',args:{jobId:1n,provider:s.provider}});
  const data=encodeAbiParameters([{type:'uint256'},{type:'uint256'},{type:'bytes32'},{type:'bytes'}],[claim.cumulativeAmount,claim.cumulativeAmount,claim.deliverable,'0x']);
  const log={address:s.escrow,topics,data},block=await rpc.getBlock({blockNumber:BLOCK});
  const receipt={status:'success',blockNumber:BLOCK,blockHash:block.hash,logs:[log]};
  const withReceipt=r=>({...rpc,getTransactionReceipt:async()=>r});
  const options={...args,claimTransaction:digest(1000)};
  await assert.rejects(prepareExpiredRecovery(config,rpc,s.client,args,NOW),/transaction hash/);
  const tx=await prepareExpiredRecovery(config,withReceipt(receipt),s.client,options,NOW);
  assert.equal(decodeFunctionData({abi:jobABI,data:tx.data}).functionName,'rejectClaim');
  for(const bad of [{...receipt,status:'reverted'},{...receipt,blockHash:digest(777)},{...receipt,logs:[{...log,address:addr(99)}]},{...receipt,logs:[log,log]}])
    await assert.rejects(prepareExpiredRecovery(config,withReceipt(bad),s.client,options,NOW));
  await assert.rejects(prepareExpiredRecovery(config,rpc,s.client,{...args,claim:{...claim,cumulativeAmount:1n}},NOW),/transaction hash/);
});
