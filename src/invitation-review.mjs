import {getAddress} from 'viem';
import {normalizeSession,verifyEndpoint,assertPeerDescription} from './session.mjs';
import {assertJobSnapshot} from './session-chain.mjs';
import {assertDeploymentSession} from './deployment.mjs';
import {parseSignal,stringifySignal} from '../browser/peer-wire.mjs';
const clock=()=>BigInt(Math.floor(Date.now()/1000));

// Read-only verification. No local signature, certificate or attempt is created.
export async function verifyBuyerInvitation(raw,{config,provider,jobId,publicClient,now=clock(),getNow=clock}) {
  const source=parseSignal(stringifySignal(raw)); // Copy and strictly validate before await.
  if(source.kind!=='offer' || source.approval?.party!==0)throw new Error('Expected a signed buyer invitation');
  const session=normalizeSession(source.session,now);
  if(config)assertDeploymentSession(config,session);
  if(session.provider!==getAddress(provider) || session.jobId!==jobId)throw new Error('Invitation is for another provider or job');
  const signal=Object.freeze({version:1,kind:'offer',session,approval:Object.freeze({...source.approval}),description:Object.freeze({...source.description})});
  const head=await publicClient.getBlock({blockTag:'latest'});
  const snapshot=await assertJobSnapshot(session,publicClient,{blockNumber:head.number,now});
  const endpoint=await verifyEndpoint(session,signal.approval,publicClient,{blockNumber:head.number,now});
  assertPeerDescription(signal.description,endpoint);
  if((await publicClient.getBlock({blockNumber:head.number})).hash!==snapshot.blockHash)throw new Error('Invitation snapshot changed');
  if(getNow()>=session.expiresAt)throw new Error('Invitation expired during review');
  return signal;
}

// A failed/new/edited review always retires the prior one. Late async results
// cannot restore a review after an edit, wallet change, or another review.
export function createInvitationReview(verify=verifyBuyerInvitation) {
  let revision=0,current;
  return Object.freeze({
    get current(){return current;},
    clear(){revision++;current=undefined;},
    async review(raw,context){
      const token=++revision;current=undefined;
      const checked=await verify(raw,context);
      if(token!==revision)throw new Error('Invitation changed during review');
      current=checked;return checked;
    },
  });
}
