import { decodeEventLog, encodeFunctionData, erc20Abi, getAddress, parseUnits, zeroAddress, zeroHash } from 'viem';
import { coreABI, adapterABI } from './session-abi.mjs';
import { jobABI, recoveryABI } from './job-abi.mjs';
import { CIRCUIT_DIGEST, PROGRAM_DIGEST, BACKEND_DIGEST, RULE_ID, freshNonce, normalizeSession } from './session.mjs';
import { assertCircuitSnapshot } from './circuit-chain.mjs';
import { assertJobSnapshot } from './session-chain.mjs';
import { buildSettlementReview } from './settlement.mjs';
const clock=()=>BigInt(Math.floor(Date.now()/1000));
const nonzero=value=>{const a=getAddress(value);if(a===zeroAddress) throw new Error('Address is required');return a;};
export function uintInput(value) {
  if(typeof value!=='string' || !/^(0|[1-9][0-9]*)$/.test(value) || BigInt(value)>=(1n<<256n)) throw new Error('Enter a whole unsigned number');
  return BigInt(value);
}
export function tokenAmount(text,decimals) {
  if(!Number.isInteger(decimals) || decimals<0 || decimals>36 || typeof text!=='string' || !/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(text) || (text.split('.')[1]?.length??0)>decimals) throw new Error('Invalid token amount or too many decimal places');
  const n=parseUnits(text,decimals);
  if(n>=(1n<<256n)) throw new Error('Amount too large');return n;
}
export async function deploymentSnapshot(config,client,now=clock()) {
  if(BigInt(await client.getChainId())!==config.chainId) throw new Error('RPC chain does not match configuration');
  const block=await client.getBlock({blockTag:'latest'});
  if(typeof block.number!=='bigint' || typeof block.timestamp!=='bigint' || !block.hash || block.timestamp+120n<now || block.timestamp>now+30n) throw new Error('RPC snapshot is stale');
  const codes=await Promise.all([config.escrow,config.adapter,config.processor].map(address=>
    client.getBytecode({address,blockNumber:block.number})));
  for(const code of codes) {
    if(typeof code!=='string' || !/^0x(?:[0-9a-fA-F]{2})+$/.test(code)) throw new Error('A configured contract is not deployed');
  }
  const read=(address,abi,functionName,args=[])=>client.readContract({address,abi,functionName,args,blockNumber:block.number});
  const [core,fallbackAuthority,feeRecipient,platformFeeBP,evaluatorFeeBP,platformTreasury,paused]=await Promise.all([
    read(config.adapter,adapterABI,'core'),read(config.adapter,adapterABI,'fallbackAuthority'),read(config.adapter,adapterABI,'feeRecipient'),
    read(config.escrow,coreABI,'platformFeeBP'),read(config.escrow,coreABI,'evaluatorFeeBP'),read(config.escrow,coreABI,'platformTreasury'),read(config.escrow,jobABI,'paused')]);
  if(getAddress(core)!==config.escrow || paused!==false || platformFeeBP+evaluatorFeeBP>10000n) throw new Error('Deployment is incompatible or paused');
  const values={fallbackAuthority:nonzero(fallbackAuthority),feeRecipient:nonzero(feeRecipient),platformTreasury:nonzero(platformTreasury),platformFeeBP,evaluatorFeeBP};
  await assertCircuitSnapshot({...config,circuitDigest:CIRCUIT_DIGEST,programDigest:PROGRAM_DIGEST},client,block.number);
  if((await client.getBlock({blockNumber:block.number})).hash!==block.hash) throw new Error('Deployment snapshot changed');
  return Object.freeze({...values,block});
}
export async function tokenMetadata(client,token,blockNumber) {
  token=nonzero(token);
  const decimals=await client.readContract({address:token,abi:erc20Abi,functionName:'decimals',blockNumber});
  if(!Number.isInteger(decimals) || decimals<0 || decimals>36) throw new Error('Unsupported token decimals');
  let symbol='TOKEN';
  try {
    const raw=await client.readContract({address:token,abi:erc20Abi,functionName:'symbol',blockNumber});
    // USD₮0 uses the tugrik sign. Transliterate that specific character rather
    // than accepting arbitrary Unicode, directional controls or lookalikes.
    const display=typeof raw==='string'?raw.replaceAll('\u20ae','T'):'';
    if(/^[A-Za-z0-9._-]{1,20}$/.test(display))symbol=display;
  } catch { /* Symbol is a label, never token identity. Always show the address. */ }
  return Object.freeze({address:token,decimals,symbol});
}
export async function loadJob(config,client,jobId,now=clock()) {
  if(typeof jobId!=='bigint' || jobId<=0n) throw new Error('Job ID is required');
  const deployment=await deploymentSnapshot(config,client,now), blockNumber=deployment.block.number;
  const j=await client.readContract({address:config.escrow,abi:coreABI,functionName:'getJob',args:[jobId],blockNumber});
  if(getAddress(j.evaluator)!==config.adapter || getAddress(j.hook)!==zeroAddress || j.client===zeroAddress || j.provider===zeroAddress) throw new Error('Job is not configured for this settlement adapter');
  if([j.client,j.provider].map(address => getAddress(address)).includes(deployment.fallbackAuthority)) throw new Error('Fallback evaluator must be independent of both parties');
  const token=j.paymentToken===zeroAddress?null:await tokenMetadata(client,j.paymentToken,blockNumber);
  if((await client.getBlock({blockNumber})).hash!==deployment.block.hash) throw new Error('Job snapshot changed');
  return Object.freeze({config,jobId,deployment,job:Object.freeze({...j}),token});
}
export async function createJobSession(config,client,jobId,options,now=clock()) {
  const snapshot=await loadJob(config,client,jobId,now), {job:j,deployment:d}=snapshot;
  const nonce=await client.readContract({address:config.adapter,abi:adapterABI,functionName:'nonces',args:[jobId],blockNumber:d.block.number});
  const s=normalizeSession({chainId:config.chainId,adapter:config.adapter,escrow:config.escrow,jobId,
    client:j.client,provider:j.provider,token:j.paymentToken,payoutReceiver:j.payoutReceiver===zeroAddress?j.provider:j.payoutReceiver,
    budget:j.budget,priorSettled:j.settledAmount,adapterNonce:nonce,jobExpiresAt:BigInt(j.expiredAt),
    platformFeeBP:d.platformFeeBP,evaluatorFeeBP:d.evaluatorFeeBP,platformTreasury:d.platformTreasury,
    feeRecipient:d.feeRecipient,fallbackAuthority:d.fallbackAuthority,processor:config.processor,circuitId:config.circuitId,
    circuitDigest:CIRCUIT_DIGEST,backendDigest:BACKEND_DIGEST,ruleId:RULE_ID,programDigest:PROGRAM_DIGEST,
    sessionNonce:freshNonce(),issuedAt:now,expiresAt:BigInt(j.expiredAt)<now+1800n?BigInt(j.expiredAt):now+1800n,options},now);
  await assertJobSnapshot(s,client,{blockNumber:d.block.number,now});return s;
}
async function simulate(config,client,account,address,abi,functionName,args,summary) {
  account=nonzero(account);
  if(BigInt(await client.getChainId())!==config.chainId) throw new Error('RPC chain changed');
  // Capture calldata before async simulation. Never trust a returned RPC request.
  const data=encodeFunctionData({abi,functionName,args});
  await client.call({account,to:address,data,value:0n,blockTag:'latest'});
  return Object.freeze({chainId:config.chainId,account,to:address,data,value:0n,summary});
}
export async function prepareCreateJob(config,client,account,{provider,expiresAt,description},now=clock()) {
  const d=await deploymentSnapshot(config,client,now);provider=nonzero(provider);account=nonzero(account);
  if(provider===account || provider===config.adapter || [provider,account].includes(d.fallbackAuthority)) throw new Error('Choose distinct buyer, provider and independent evaluator');
  if(typeof expiresAt!=='bigint' || expiresAt<=now+300n || expiresAt>=(1n<<48n) || typeof description!=='string' || !description.trim() || description.length>1000) throw new Error('Supply a description and a future job expiry');
  return simulate(config,client,account,config.escrow,jobABI,'createJob',[provider,config.adapter,Number(expiresAt),description,zeroAddress,0n],'Open job with provider '+provider);
}
function activeRole(snapshot,account,role,status,now) {
  if(getAddress(account)!==getAddress(snapshot.job[role])) throw new Error('This action belongs to the '+role);
  if(snapshot.job.status!==status || BigInt(snapshot.job.expiredAt)<=now) throw new Error('Job state or expiry does not allow this action');
}
export async function prepareBudget(config,client,account,{jobId,token,amount},now=clock()) {
  const s=await loadJob(config,client,jobId,now);activeRole(s,account,'provider',0,now);token=nonzero(token);
  if(typeof amount!=='bigint' || amount<=0n || amount>=(1n<<256n)) throw new Error('Budget must be positive');
  if(!await client.readContract({address:config.escrow,abi:jobABI,functionName:'allowedPaymentTokens',args:[token],blockNumber:s.deployment.block.number})) throw new Error('Escrow does not allow this token');
  return simulate(config,client,account,config.escrow,jobABI,'setBudget',[jobId,token,amount,'0x'],'Set budget to '+amount+' base units of '+token);
}
export async function prepareFunding(config,client,account,{jobId,token,budget},now=clock()) {
  const s=await loadJob(config,client,jobId,now);activeRole(s,account,'client',0,now);
  if(getAddress(token)!==getAddress(s.job.paymentToken) || budget!==s.job.budget || budget<=0n) throw new Error('Budget changed: refresh and review it again');
  const read=fn=>client.readContract({address:token,abi:erc20Abi,functionName:fn,args:fn==='balanceOf'?[account]:[account,config.escrow],blockNumber:s.deployment.block.number});
  const [balance,allowance]=await Promise.all([read('balanceOf'),read('allowance')]);
  if(balance<budget) throw new Error('Token balance is below the job budget');
  if(allowance<budget) {
    const amount=allowance===0n?budget:0n; // Supports tokens requiring zero-first approval.
    return simulate(config,client,account,getAddress(token),erc20Abi,'approve',[config.escrow,amount],amount===0n?'Reset token approval to zero':'Approve only the job budget');
  }
  return simulate(config,client,account,config.escrow,jobABI,'fund',[jobId,getAddress(token),budget,'0x'],'Fund this exact job budget');
}
export async function prepareProviderClaim(context,client,account,now=clock()) {
  const review=buildSettlementReview(context,now), s=review.session;
  if(getAddress(account)!==s.provider) throw new Error('Only the provider can submit a claim');
  if(!review.claimRequest) throw new Error('Refund-only settlement needs no claim');
  const block=await client.getBlock({blockTag:'latest'});await assertJobSnapshot(s,client,{blockNumber:block.number,now});
  const pending=await client.readContract({address:s.escrow,abi:jobABI,functionName:'pendingClaimHash',args:[s.jobId],blockNumber:block.number});
  if(pending!==zeroHash) throw new Error(pending===review.pendingClaimHash?'The matching claim is already recorded':'A different claim is pending; resolve it before proceeding');
  return simulate(s,client,account,s.escrow,jobABI,'submitClaim',[s.jobId,review.typed.message.cumulativeGross,review.typed.message.deliverable,'0x'],'Record the agreed cumulative payout claim');
}
export async function prepareRevocation(config,client,account,jobId,now=clock()) {
  const s=await loadJob(config,client,jobId,now);
  if(![s.job.client,s.job.provider].map(address => getAddress(address)).includes(getAddress(account))) throw new Error('Only a job participant can revoke');
  return simulate(config,client,account,config.adapter,recoveryABI,'invalidate',[jobId],'Revoke all outstanding approvals for this job');
}
export function jobCreatedFromReceipt(receipt,config,account,provider) {
  if(receipt.status!=='success') throw new Error('Job creation transaction reverted');
  const matches=[];
  for(const log of receipt.logs??[]) {
    if(getAddress(log.address)!==config.escrow) continue;
    try {
      const e=decodeEventLog({abi:jobABI,data:log.data,topics:log.topics,strict:true});
      if(e.eventName==='JobCreated' && getAddress(e.args.client)===getAddress(account) && getAddress(e.args.provider)===getAddress(provider) && getAddress(e.args.evaluator)===config.adapter && e.args.hook===zeroAddress) matches.push(e.args.jobId);
    } catch { /* Other event. */ }
  }
  if(matches.length!==1) throw new Error('Receipt has no unique matching job; inspect the transaction');return matches[0];
}
