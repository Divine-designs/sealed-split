import { encodeAbiParameters, encodeFunctionData, getAddress, hashTypedData, keccak256, stringToHex, zeroHash } from 'viem';
import { normalizeSession, sessionHash } from './session.mjs';
import { assertJobSnapshot } from './session-chain.mjs';
import { verifyTypedSigner } from './signature-policy.mjs';
import { settlementABI, claimABI } from './payment-abi.mjs';
const nowSeconds = () => BigInt(Math.floor(Date.now() / 1000));
const fields = [
  ['escrow','address'], ['jobId','uint256'], ['client','address'], ['provider','address'],
  ['token','address'], ['payoutReceiver','address'], ['budget','uint256'], ['priorSettled','uint256'],
  ['cumulativeGross','uint256'], ['platformFeeBP','uint256'], ['evaluatorFeeBP','uint256'],
  ['platformTreasury','address'], ['deadline','uint256'], ['nonce','uint256'],
  ['sessionHash','bytes32'], ['termsHash','bytes32'], ['deliverable','bytes32'],
].map(([name,type]) => Object.freeze({name,type}));
const types = Object.freeze({ Settlement: Object.freeze(fields) });
const choiceType = keccak256(stringToHex('SettlementChoice(bytes32 sessionHash,uint256 optionIndex,uint256 cumulativeGross)'));
export const EMPTY_OPTIONS_HASH = keccak256('0x');

// Pure review construction. This does not sign, submit a claim or move money.
export function buildSettlementReview({ session, output, deliverable, deadline }, now = nowSeconds()) {
  const s = normalizeSession(session, now);
  if (!Array.isArray(output) || output.length !== 5 || output.some(v => v !== 0 && v !== 1) ||
      output[0] !== 1 || output.slice(1).reduce((sum,v) => sum+v,0) !== 1) throw new Error('A valid matching result is required');
  if (typeof deliverable !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(deliverable) || deliverable.toLowerCase() === zeroHash) throw new Error('Work evidence hash required');
  if (typeof deadline !== 'bigint' || deadline <= now || deadline > s.expiresAt) throw new Error('Invalid payment deadline');
  const optionIndex = output.slice(1).indexOf(1), cumulativeGross = s.options[optionIndex];
  const id = sessionHash(s, now), delta = cumulativeGross - s.priorSettled;
  const platformFee = delta * s.platformFeeBP / 10000n, evaluatorFee = delta * s.evaluatorFeeBP / 10000n;
  const termsHash = keccak256(encodeAbiParameters([{type:'bytes32'},{type:'bytes32'},{type:'uint256'},{type:'uint256'}],
    [choiceType, id, BigInt(optionIndex), cumulativeGross]));
  const message = Object.freeze({ escrow:s.escrow, jobId:s.jobId, client:s.client, provider:s.provider,
    token:s.token, payoutReceiver:s.payoutReceiver, budget:s.budget, priorSettled:s.priorSettled,
    cumulativeGross, platformFeeBP:s.platformFeeBP, evaluatorFeeBP:s.evaluatorFeeBP,
    platformTreasury:s.platformTreasury, deadline, nonce:s.adapterNonce, sessionHash:id, termsHash,
    deliverable:deliverable.toLowerCase() });
  const typed = Object.freeze({ domain:Object.freeze({ name:'Private TapeOut Settlement', version:'1', chainId:s.chainId,
    verifyingContract:s.adapter }), primaryType:'Settlement', types, message });
  const pendingClaimHash = delta === 0n ? null : keccak256(encodeAbiParameters(
    [{type:'uint256'},{type:'bytes32'},{type:'bytes32'}],[cumulativeGross,message.deliverable,EMPTY_OPTIONS_HASH]));
  return Object.freeze({ session:s, optionIndex, typed, digest:hashTypedData(typed), pendingClaimHash,
    amounts:Object.freeze({ alreadyReleasedGross:s.priorSettled, remainingEscrow:s.budget-s.priorSettled,
      additionalGross:delta, providerNet:delta-platformFee-evaluatorFee, clientRefund:s.budget-cumulativeGross,
      platformFee, evaluatorFee }),
    // Only the provider may submit this prerequisite; an external caller cannot.
    claimRequest:delta === 0n ? null : Object.freeze({ chainId:s.chainId, account:s.provider, to:s.escrow, value:0n,
      data:encodeFunctionData({abi:claimABI,functionName:'submitClaim',args:[s.jobId,cumulativeGross,message.deliverable,'0x']}) }),
  });
}

// Read-only gate before requesting a payment signature. Claim must already exist
// for a positive release; no fake/dummy payment signature is used as a probe.
export async function checkSettlementReadiness(context, client, { now=nowSeconds(), blockNumber, clock=nowSeconds }={}) {
  const review = buildSettlementReview(context,now), s=review.session;
  if (typeof blockNumber !== 'bigint' || blockNumber < 0n) throw new Error('Pinned payment block required');
  const snapshot = await assertJobSnapshot(s,client,{blockNumber,now});
  const read = (address,abi,functionName,args=[]) => client.readContract({address,abi,functionName,args,blockNumber});
  const [paused, digest, claim] = await Promise.all([
    read(s.escrow,claimABI,'paused'),read(s.adapter,settlementABI,'settlementDigest',[review.typed.message]),
    read(s.escrow,claimABI,'pendingClaimHash',[s.jobId]),
  ]);
  if (paused !== false) throw new Error('Escrow is paused or unavailable');
  if (digest !== review.digest) throw new Error('Contract and client signing digests differ');
  if (review.pendingClaimHash && claim !== review.pendingClaimHash) throw new Error(claim === zeroHash ? 'Provider claim required before payment approval' : 'Different pending provider claim');
  const after=await client.getBlock({blockNumber});
  if (after.hash !== snapshot.blockHash) throw new Error('Payment snapshot changed');
  if (after.timestamp>=review.typed.message.deadline || clock()>=review.typed.message.deadline) throw new Error('Payment expired during verification');
  return Object.freeze({review,blockHash:snapshot.blockHash});
}

export function paymentApprovalPacket(review,party,signature) {
  if (![0,1].includes(party) || typeof signature !== 'string' || !/^0x(?:[0-9a-fA-F]{2})+$/.test(signature) || signature.length>32770) throw new Error('Invalid payment approval');
  return Object.freeze({ version:1,kind:'payment-approval',party,sessionHash:review.typed.message.sessionHash,digest:review.digest,signature });
}
export async function verifyPaymentApproval(context,packet,client,{now=nowSeconds(),blockNumber}={}) {
  const review=buildSettlementReview(context,now);
  return verifyReviewApproval(review,packet,client,blockNumber);
}
async function verifyReviewApproval(review,source,client,blockNumber) {
  const packet=source && Object.freeze({...source});
  if (!packet || Object.keys(packet).sort().join(',') !== 'digest,kind,party,sessionHash,signature,version' ||
      packet.version!==1 || packet.kind!=='payment-approval' || ![0,1].includes(packet.party) ||
      packet.digest!==review.digest || packet.sessionHash!==review.typed.message.sessionHash) throw new Error('Approval belongs to different payment terms');
  const signer=packet.party===0?review.session.client:review.session.provider;
  if (!await verifyTypedSigner({typed:review.typed,signer,signature:packet.signature,publicClient:client,blockNumber})) throw new Error('Payment signature rejected');
  return packet.signature;
}

// Returns an unsigned transaction after read-only simulation. There is deliberately
// no sendTransaction/writeContract in this module: the wallet's user approves that.
export async function prepareSettlementTransaction(context,packets,client,{now=nowSeconds(),blockNumber,relayer,clock=nowSeconds}={}) {
  if (!Array.isArray(packets) || packets.length!==2 || packets[0]?.party!==0 || packets[1]?.party!==1) throw new Error('Both ordered payment approvals required');
  const capturedPackets=packets.map(packet=>Object.freeze({...packet}));
  const {review,blockHash}=await checkSettlementReadiness(context,client,{now,blockNumber,clock});
  const signatures=await Promise.all(capturedPackets.map(packet=>verifyReviewApproval(review,packet,client,blockNumber)));
  const args=[review.typed.message,...signatures];
  const sender=getAddress(relayer);
  await client.simulateContract({address:review.session.adapter,abi:settlementABI,functionName:'settle',args,account:sender,blockNumber});
  if ((await client.getBlock({blockNumber})).hash!==blockHash) throw new Error('Payment snapshot changed');
  if (clock()>=review.typed.message.deadline) throw new Error('Payment expired during verification');
  return Object.freeze({chainId:review.session.chainId,account:sender,to:review.session.adapter,value:0n,
    data:encodeFunctionData({abi:settlementABI,functionName:'settle',args}),digest:review.digest});
}
