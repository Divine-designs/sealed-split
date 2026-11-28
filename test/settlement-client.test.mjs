import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, zeroHash } from 'viem';
import { buildSettlementReview, checkSettlementReadiness, paymentApprovalPacket, verifyPaymentApproval, prepareSettlementTransaction } from '../src/settlement.mjs';
import { settlementABI } from '../src/payment-abi.mjs';
import { accounts, fixture, rpcFor, NOW, BLOCK, addr, digest, approvals } from './fixtures/session.mjs';
const context=()=>({session:fixture(),output:[1,0,0,1,0],deliverable:digest(900),deadline:NOW+300n});
const opts={now:NOW,blockNumber:BLOCK,relayer:addr(20),clock:()=>NOW};
async function packets(c) {
  const review=buildSettlementReview(c,NOW);
  return Promise.all(accounts.map(async(a,i)=>paymentApprovalPacket(review,i,await a.signTypedData(review.typed))));
}
function paymentRPC(c,overrides={}) {
  const review=buildSettlementReview(c,NOW);
  return {...rpcFor(c.session,{paused:false,settlementDigest:review.digest,pendingClaimHash:review.pendingClaimHash??zeroHash,...overrides}),
    simulateContract:async()=>({request:{}})};
}

test('payout review conserves remaining escrow with prior payments and integer fee rounding',()=>{
  for(const prior of [0n,200000n,250000n]) {
    const c=context();c.session.priorSettled=prior;c.session.options=[prior,300001n,600007n,1000000n];
    c.session.platformFeeBP=137n;c.session.evaluatorFeeBP=29n;
    const {amounts:a}=buildSettlementReview(c,NOW);
    assert.equal(a.alreadyReleasedGross,prior);
    assert.equal(a.additionalGross,600007n-prior);
    assert.equal(a.providerNet+a.clientRefund+a.platformFee+a.evaluatorFee,a.remainingEscrow);
    assert.equal(a.clientRefund,399993n);
  }
});

test('no-match, malformed output, expired approval and absent work evidence cannot become a payment',()=>{
  for(const output of [[0,0,0,0,0],[1,1,1,0,0],[1,0,0,0,0],[1,1,0,0,2]]) assert.throws(()=>buildSettlementReview({...context(),output},NOW));
  assert.throws(()=>buildSettlementReview({...context(),deadline:NOW},NOW),/deadline/);
  assert.throws(()=>buildSettlementReview({...context(),deadline:NOW+601n},NOW),/deadline/);
  assert.throws(()=>buildSettlementReview({...context(),deliverable:zeroHash},NOW),/evidence/);
});

test('two fresh payment signatures prepare exact adapter calldata; session approvals cannot substitute',async()=>{
  const c=context(), signed=await packets(c), rpc=paymentRPC(c);
  const tx=await prepareSettlementTransaction(c,signed,rpc,opts);
  assert.equal(tx.to,c.session.adapter);assert.equal(tx.value,0n);
  const decoded=decodeFunctionData({abi:settlementABI,data:tx.data});
  assert.equal(decoded.functionName,'settle');assert.equal(decoded.args[0].cumulativeGross,600000n);
  assert.equal(decoded.args[1],signed[0].signature);assert.equal(decoded.args[2],signed[1].signature);
  const sessionSignatures=await approvals(c.session), review=buildSettlementReview(c,NOW);
  await assert.rejects(()=>verifyPaymentApproval(c,paymentApprovalPacket(review,0,sessionSignatures[0].signature),rpc,opts),/rejected/);
  await assert.rejects(()=>prepareSettlementTransaction(c,[signed[0]],rpc,opts),/Both ordered/);
});

test('changed output, amount, recipient, fee, nonce, job, deadline or work hash invalidates consent',async()=>{
  const c=context(),[signed]=await packets(c);
  const contexts=[{...c,output:[1,0,1,0,0]},{...c,deadline:NOW+299n},{...c,deliverable:digest(901)},
    ...[{budget:1000001n},{payoutReceiver:addr(90)},{platformFeeBP:101n},{adapterNonce:1n},{jobId:2n}].map(v=>({...c,session:{...c.session,...v}}))];
  for(const changed of contexts) await assert.rejects(()=>verifyPaymentApproval(changed,signed,paymentRPC(changed),opts),/different payment/);
});

test('positive payment requires matching pending provider claim and matching contract digest',async()=>{
  const c=context();
  await assert.rejects(()=>checkSettlementReadiness(c,paymentRPC(c,{pendingClaimHash:zeroHash}),opts),/Provider claim required/);
  await assert.rejects(()=>checkSettlementReadiness(c,paymentRPC(c,{pendingClaimHash:digest(999)}),opts),/Different pending/);
  await assert.rejects(()=>checkSettlementReadiness(c,paymentRPC(c,{settlementDigest:digest(999)}),opts),/digests differ/);
  await assert.rejects(()=>checkSettlementReadiness(c,paymentRPC(c,{paused:true}),opts),/paused/);
  const review=buildSettlementReview(c,NOW);assert.equal(review.claimRequest.account,c.session.provider);
  assert.equal(review.claimRequest.to.toLowerCase(),c.session.escrow.toLowerCase());
});

test('zero additional release can refund remaining funds without a pending claim',async()=>{
  const c=context();c.output=[1,1,0,0,0];
  const {review}=await checkSettlementReadiness(c,paymentRPC(c),opts);
  assert.equal(review.claimRequest,null);assert.equal(review.amounts.providerNet,0n);assert.equal(review.amounts.clientRefund,1000000n);
});

test('simulation failure and expiration during verification block transaction preparation',async()=>{
  const c=context(), signed=await packets(c);
  await assert.rejects(()=>prepareSettlementTransaction(c,signed,{...paymentRPC(c),simulateContract:async()=>{throw new Error('recipient rejected');}},opts),/recipient rejected/);
  await assert.rejects(()=>prepareSettlementTransaction(c,signed,paymentRPC(c),{...opts,clock:()=>c.deadline}),/expired/);
});


test('async RPC cannot mutate the terms or signature bytes captured for a payment',async()=>{
  const c=context(), signed=(await packets(c)).map(p=>({...p})), original=signed.map(p=>p.signature), rpc=paymentRPC(c);
  const read=rpc.readContract;
  rpc.readContract=async args=>{
    const result=await read(args);
    c.output=[1,1,0,0,0];c.deliverable=digest(999);signed[0].signature='0x11';signed[1].signature='0x22';
    return result;
  };
  const tx=await prepareSettlementTransaction(c,signed,rpc,opts);
  const decoded=decodeFunctionData({abi:settlementABI,data:tx.data});
  assert.equal(decoded.args[0].cumulativeGross,600000n);
  assert.deepEqual(decoded.args.slice(1),original);
  const d=context(), packet={...(await packets(d))[0]}, signature=packet.signature, client=paymentRPC(d);
  client.getBytecode=async()=>{packet.signature='0x11';return '0x';};
  assert.equal(await verifyPaymentApproval(d,packet,client,opts),signature);
});


test('payment approval readiness rejects its own deadline and a changed block',async()=>{
  const c=context();
  await assert.rejects(()=>checkSettlementReadiness(c,paymentRPC(c),{...opts,clock:()=>c.deadline}),/expired/);
  const rpc=paymentRPC(c), base=rpc.getBlock;let reads=0;
  rpc.getBlock=async args=>({...await base(args),hash:++reads>=3?digest(999):digest(500)});
  await assert.rejects(()=>checkSettlementReadiness(c,rpc,opts),/snapshot changed/);
});
