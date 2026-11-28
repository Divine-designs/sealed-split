import { decodeEventLog, encodeAbiParameters, encodeFunctionData, getAddress, keccak256, zeroHash } from 'viem';
import { loadJob } from './job-client.mjs';
import { jobABI } from './job-abi.mjs';

const graceABI=[{type:'function',name:'EVALUATION_GRACE_PERIOD',inputs:[],outputs:[{type:'uint256'}],stateMutability:'view'}];
const clock=()=>BigInt(Math.floor(Date.now()/1000));
export const claimHash=claim=>keccak256(encodeAbiParameters(
  [{type:'uint256'},{type:'bytes32'},{type:'bytes32'}],
  [claim.cumulativeAmount,claim.deliverable,keccak256(claim.optParams)]));

// A receipt supplies the preimage; the current on-chain hash is authoritative.
async function claimFromReceipt(config,client,snapshot,hash,pending) {
  if(typeof hash!=='string'||!/^0x[0-9a-fA-F]{64}$/.test(hash))throw new Error('Paste the provider claim transaction hash to recover its public details.');
  const receipt=await client.getTransactionReceipt({hash});
  if(receipt.status!=='success'||receipt.blockNumber>snapshot.deployment.block.number)throw new Error('Claim transaction is not confirmed in this snapshot.');
  const block=await client.getBlock({blockNumber:receipt.blockNumber});
  if(block.hash!==receipt.blockHash)throw new Error('Claim transaction changed; refresh before continuing.');
  const matches=[];
  for(const log of receipt.logs??[]) {
    if(getAddress(log.address)!==config.escrow)continue;
    try {
      const e=decodeEventLog({abi:jobABI,data:log.data,topics:log.topics,strict:true});
      if(e.eventName!=='ClaimSubmitted'||e.args.jobId!==snapshot.jobId||getAddress(e.args.provider)!==getAddress(snapshot.job.provider))continue;
      const claim={cumulativeAmount:e.args.cumulativeAmount,deliverable:e.args.deliverable,optParams:e.args.optParams};
      if(claimHash(claim)===pending)matches.push(claim);
    }catch{/* Other receipt events are not a claim. */}
  }
  if(matches.length!==1)throw new Error('This transaction does not identify the current pending claim.');
  return matches[0];
}

// One reviewed transaction per call; never clear a claim and silently submit a refund.
export async function prepareExpiredRecovery(config,client,account,{jobId,expected,claim,claimTransaction},now=clock()) {
  const snapshot=await loadJob(config,client,jobId,now),j=snapshot.job,block=snapshot.deployment.block;
  account=getAddress(account);
  if(account!==getAddress(j.client))throw new Error('Only the buyer can use this refund recovery flow.');
  if(![0,1,2].includes(j.status))throw new Error('This job is already closed. Reload its final balances.');
  if(BigInt(j.expiredAt)>now||BigInt(j.expiredAt)>block.timestamp)throw new Error('The job has not expired on chain yet.');
  for(const field of ['status','budget','settledAmount','paymentToken','expiredAt']) {
    if(!expected||j[field]!==expected[field])throw new Error('Job changed. Reload and review the refund again.');
  }
  const pending=await client.readContract({address:config.escrow,abi:jobABI,functionName:'pendingClaimHash',args:[jobId],blockNumber:block.number});
  let functionName='claimRefund',args=[jobId],summary='Return the remaining '+(j.budget-j.settledAmount)+' token base units to buyer '+j.client;
  if(j.status===2) {
    const grace=await client.readContract({address:config.escrow,abi:graceABI,functionName:'EVALUATION_GRACE_PERIOD',blockNumber:block.number});
    if(block.timestamp<BigInt(j.expiredAt)+grace)throw new Error('The final-submission evaluation grace period is still active. Refresh after '+new Date(Number(BigInt(j.expiredAt)+grace)*1000).toISOString());
  } else if(pending!==zeroHash) {
    if(j.status!==1)throw new Error('Unexpected pending claim; use the existing evaluator process.');
    if(!claim||claimHash(claim)!==pending)claim=await claimFromReceipt(config,client,snapshot,claimTransaction,pending);
    functionName='rejectClaim';args=[jobId,claim.cumulativeAmount,claim.deliverable,zeroHash,claim.optParams];
    summary='Reject the pending provider claim of '+claim.cumulativeAmount+' token base units. This pays nobody. Then separately review the remaining refund to the buyer.';
  }
  if((await client.getBlock({blockNumber:block.number})).hash!==block.hash)throw new Error('Refund snapshot changed. Reload the job.');
  const data=encodeFunctionData({abi:jobABI,functionName,args});
  await client.call({account,to:config.escrow,data,value:0n,blockTag:'latest'});
  return Object.freeze({chainId:config.chainId,account,to:config.escrow,data,value:0n,summary});
}
