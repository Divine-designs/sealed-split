import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyBuyerInvitation,createInvitationReview} from '../src/invitation-review.mjs';
import {normalizeDeployment} from '../src/deployment.mjs';
import {fixture,approvals,rpcFor,NOW,BLOCK,digest} from './fixtures/session.mjs';
const s=fixture();
async function setup() {
  const [approval]=await approvals(s);
  const signal={version:1,kind:'offer',session:s,approval,description:{type:'offer',sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 '+approval.dtlsFingerprint.slice(2).match(/../g).join(':')+'\r\n'}};
  const base=rpcFor(s),publicClient={...base,getBlock:async({blockNumber=BLOCK})=>base.getBlock({blockNumber})};
  const config=normalizeDeployment({version:1,chainId:'196',rpcUrl:'https://example.invalid',escrow:s.escrow,adapter:s.adapter,processor:s.processor,circuitId:'7'});
  return {signal,context:{config,provider:s.provider,jobId:s.jobId,publicClient,now:NOW,getNow:()=>NOW}};
}
test('buyer terms and certificate authenticate before review; modified terms/signature/SDP are rejected',async()=>{
  const {signal,context}=await setup();const checked=await verifyBuyerInvitation(signal,context);
  assert.ok(Object.isFrozen(checked));assert.ok(Object.isFrozen(checked.approval));
  for(const changed of [
    {...signal,session:{...s,options:[0n,250001n,600000n,1000000n]}},
    {...signal,approval:{...signal.approval,signature:'0x'+'11'.repeat(65)}},
    {...signal,description:{...signal.description,sdp:signal.description.sdp.replace('sha-256','sha-1')}},
    {...signal,approval:{...signal.approval,party:1}},
  ])await assert.rejects(()=>verifyBuyerInvitation(changed,context));
});
test('failed replacement and edits invalidate old reviews; stale asynchronous results cannot restore them',async()=>{
  const {signal,context}=await setup(),store=createInvitationReview();
  await store.review(signal,context);assert.ok(store.current);
  await assert.rejects(()=>store.review({...signal,kind:'answer'},context));assert.equal(store.current,undefined);
  let resolve;const slow=createInvitationReview(()=>new Promise(r=>resolve=r));const pending=slow.review(signal,context);
  slow.clear();resolve(signal);await assert.rejects(()=>pending,/changed during review/);assert.equal(slow.current,undefined);
});
test('review detects reorgs and expiry during verification',async()=>{
  const {signal,context}=await setup();
  await assert.rejects(()=>verifyBuyerInvitation(signal,{...context,getNow:()=>s.expiresAt}),/expired/);
  const rpc=context.publicClient;let blocks=0;
  await assert.rejects(()=>verifyBuyerInvitation(signal,{...context,publicClient:{...rpc,getBlock:async args=>({...await rpc.getBlock(args),hash:++blocks>=4?digest(800):digest(500)})}}),/snapshot changed/);
});
