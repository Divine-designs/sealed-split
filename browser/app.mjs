import { createPublicClient, formatUnits, getAddress, hexToBytes, http, keccak256, stringToHex } from 'viem';
import { normalizeDeployment } from '../src/deployment.mjs';
import { deploymentSnapshot, loadJob, createJobSession, tokenAmount, uintInput, tokenMetadata,
  prepareCreateJob, prepareBudget, prepareFunding, prepareProviderClaim, prepareRevocation, jobCreatedFromReceipt } from '../src/job-client.mjs';
import { createInvitationReview } from '../src/invitation-review.mjs';
import { buildSettlementReview, checkSettlementReadiness, paymentApprovalPacket, verifyPaymentApproval, prepareSettlementTransaction } from '../src/settlement.mjs';
import { toBristol } from '../src/bristol.mjs';
import { readConnectionSettings } from './connection-config.mjs';
import { createPrivatePeer } from './private-peer.mjs';
import { BrowserAttemptStore, jobAttemptScope } from './attempt-store.mjs';
import { actionError, progressText } from './user-feedback.mjs';
import { parseSignal, stringifySignal } from './peer-wire.mjs';
import { createWalletGateway } from './wallet.mjs';
import { loadSiteDeployment } from './site-config.mjs';
import { parseInviteLink, checkInviteService, openInviteChannel } from './invite-channel.mjs';
import { prepareExpiredRecovery } from '../src/refund-recovery.mjs';
import { watchWallets, wallets, walletById, rememberWallet, rememberedWallet } from './wallet-pick.mjs';
import netlistText from '../artifacts/claude-posted-price-4.tapnet.hex';
const $=id=>document.getElementById(id), now=()=>BigInt(Math.floor(Date.now()/1000));
const compiled=toBristol({nIn:12,nOut:5,netlist:hexToBytes(netlistText.trim())});
let config,client,wallet,loaded,session,incoming,peer,store,output,payment,ownApproval,otherApproval,plan,busy=false;
let reviewedAttempts, progressTimer;
let inviteChannel, inviteAbort, sharedInvite;
let deadlineTimer, rememberedClaim;
const history=[];
const invitationReview=createInvitationReview();
const publicText=value=>stringifySignal(value);
const status=text=>{$('status').textContent=text;};
const account=()=>{if(!wallet?.active) throw new Error('Connect your wallet first');return wallet.account;};
const role=()=>account()===session?.client?0:account()===session?.provider?1:-1;
const money=amount=>formatUnits(amount,loaded.token.decimals)+' '+loaded.token.symbol;
const pageUrl=()=>{if(!globalThis.location?.href)throw new Error('Open the app through its preview server');return globalThis.location.href;};
if(globalThis.location?.hash) {
  try {sharedInvite=parseInviteLink(pageUrl());$('invitation-note').hidden=!sharedInvite;$('load-shared').hidden=!sharedInvite;}
  catch(error){status(error.message);}
}
function clearInviteTransport() {
  inviteChannel=undefined;inviteAbort?.abort();inviteAbort=undefined;
  $('share-link').value='';$('share-panel').hidden=true;$('invite-status').textContent='';
  $('send-approval').hidden=true;$('approval-delivery').textContent='With an invite link, signed approvals are exchanged automatically. Payment still needs a separate transaction.';
}
function stopSession() {
  clearInviteTransport();$('share-invitation').disabled=true;
  clearTimeout(progressTimer);resetAttemptReview();$('compute-progress').textContent='';
  invitationReview.clear();
  peer?.close();peer=undefined;void store?.close().catch(()=>{});store=undefined;
  session=incoming=output=payment=ownApproval=otherApproval=undefined;
  $('choices').disabled=true;$('choice-list').replaceChildren();$('payment').hidden=true;
  $('signal-out').value='';$('session-details').textContent='No session prepared.';$('result').textContent='No private result yet.';
  $('payment-out').value='';$('payment-in').value='';$('consent').checked=false;
  $('offer').disabled=true;$('accept').disabled=true;$('settle').disabled=true;
  $('work-reference').disabled=false;$('review-payment').disabled=false;$('claim').disabled=true;
  $('consent').disabled=true;$('sign-payment').disabled=true;$('verify-payment').disabled=true;
  plan=undefined;$('tx-review').hidden=true;
}
function invalidateWallet() {
  clearTimeout(deadlineTimer);
  stopSession();$('connected').disabled=true;
  status('Wallet account or network changed. Reconnect and reload the job before continuing. Submitted transactions may still complete.');
}
function setBusy(value) {busy=value;$('confirm-tx').disabled=value;document.body.setAttribute('aria-busy',String(value));}
async function action(fn) {
  if(busy) return;setBusy(true);
  try{await fn();}catch(error){
    status(actionError(error));
  }finally{setBusy(false);}
}
function showJob() {
  const j=loaded.job, mine=account(), names=['Open — awaiting funding','Funded','Final delivery submitted','Completed','Rejected / closed','Expired'];
  $('job-details').textContent=publicText({jobId:loaded.jobId,state:names[j.status]??'Unknown',buyer:j.client,provider:j.provider,
    recipient:j.payoutReceiver,budget:loaded.token?money(j.budget):'Not set',alreadyPaidGross:loaded.token?money(j.settledAmount):'0',
    token:j.paymentToken,expires:new Date(Number(j.expiredAt)*1000).toISOString(),platformFeeBP:loaded.deployment.platformFeeBP,
    evaluatorFeeBP:loaded.deployment.evaluatorFeeBP,description:j.description});
  $('job-summary').replaceChildren();
  for(const [label,value] of [['Your role',mine===getAddress(j.client)?'Buyer':'Provider'],['Status',names[j.status]??'Unknown'],
    ['In escrow',loaded.token?money([1,2].includes(j.status)?j.budget-j.settledAmount:0n):'Awaiting budget'],
    ['Payment token',loaded.token?loaded.token.symbol+' · '+loaded.token.address:'Not set'],['Work',j.description]]) {
    const row=document.createElement('div'),title=document.createElement('strong'),body=document.createElement('p');
    title.textContent=label;body.textContent=value;row.append(title,body);$('job-summary').append(row);
  }
  $('budget-panel').hidden=mine!==getAddress(j.provider) || j.status!==0;
  $('fund-panel').hidden=mine!==getAddress(j.client) || j.status!==0 || !loaded.token || j.budget===0n;
  $('fallback-panel').hidden=false;
  $('fallback-info').textContent='Independent fallback evaluator: '+loaded.deployment.fallbackAuthority+'. If no agreement is reached, its existing all-or-nothing decision process remains available. This app does not contact the evaluator.';
  $('negotiation').hidden=j.status!==1 || !loaded.token || j.budget-j.settledAmount<4n;
  $('job-stage-note').textContent=j.status===0?'Agree and fund the budget before inviting the other participant.':j.status===1?
    'This funded job can use private settlement before final on-chain submission.':
    'This job is no longer in the funded stage. Private partial settlement is unavailable; use its existing completion or fallback process.';
  $('buyer-menu').hidden=mine!==getAddress(j.client);$('review-invitation').hidden=mine!==getAddress(j.provider);
  if(loaded.token) {
    const p=j.settledAmount,r=j.budget-p;
    [p,p+r/4n,p+r*3n/5n,j.budget].forEach((v,i)=>{$('option-'+i).value=formatUnits(v,loaded.token.decimals);});
    $('token').value=j.paymentToken;$('budget').value=formatUnits(j.budget,loaded.token.decimals);
  }
  updateDeadlines();
}
function updateDeadlines() {
  clearTimeout(deadlineTimer);
  if(!loaded||!wallet?.active)return;
  const j=loaded.job,open=[0,1,2].includes(j.status),remaining=BigInt(j.expiredAt)-now(),expired=remaining<=0n;
  $('job-expiry').textContent=!open?'This job is closed.':expired?
    'Job deadline passed. Refresh the chain state and review recovery below.':
    'Job deadline: '+new Date(Number(j.expiredAt)*1000).toISOString()+' · '+Math.ceil(Number(remaining)/60)+' minute(s) remaining.';
  $('recovery-panel').hidden=!(open&&expired);
  $('recover-refund').hidden=account()!==getAddress(j.client);
  if(open&&expired){
    $('negotiation').hidden=true;$('budget-panel').hidden=true;$('fund-panel').hidden=true;
    $('job-stage-note').textContent='The job deadline has passed. New negotiations and payment approvals are unavailable. Refund recovery is checked against current chain state.';
  }
  if(session){
    const left=session.expiresAt-now();
    $('session-expiry').textContent=left>0n?'Session and payment approvals expire in '+Math.ceil(Number(left)/60)+' minute(s).':
      'This session and its payment approvals have expired. Check transaction history for any payment already submitted.';
    if(left<=0n){
      $('choices').disabled=true;
      for(const id of ['offer','share-invitation','accept','claim','sign-payment','verify-payment','settle','review-payment'])$(id).disabled=true;
    }
  }else $('session-expiry').textContent='';
  deadlineTimer=setTimeout(updateDeadlines,1000);
}
async function refreshJob(id=loaded?.jobId) {
  if(!id) throw new Error('Enter a job ID');
  status('Checking current job, fees, payment token and circuit against the network…');
  const fresh=await loadJob(config,client,id);await wallet.assertCurrent();
  if(![fresh.job.client,fresh.job.provider].map(address => getAddress(address)).includes(account())) throw new Error('Connected wallet is not a party to this job');
  loaded=fresh;$('job-id').value=id.toString();showJob();return fresh;
}
async function queueTransaction(build,done) {
  status('Checking current chain state and simulating the next transaction. No wallet confirmation requested yet…');
  const tx=await build();await wallet.assertCurrent();
  plan={build,done,tx};$('transaction-details').textContent=publicText({action:tx.summary??'Settle the exact signed payout',network:tx.chainId,from:tx.account,to:tx.to,nativeValue:tx.value,calldata:tx.data});
  $('tx-review').hidden=false;status('Review the transaction, then confirm in your wallet.');$('tx-review').scrollIntoView({block:'nearest',behavior:'smooth'});
}
$('confirm-tx').onclick=()=>action(async()=>{
  if(!plan) throw new Error('No transaction prepared');
  status('Rechecking the reviewed transaction against current chain state…');
  const selected=plan, fresh=await selected.build();
  if(['chainId','account','to','value','data'].some(k=>fresh[k]!==selected.tx[k])) {plan=undefined;$('tx-review').hidden=true;throw new Error('Transaction terms changed. Review the next step again.');}
  const activeWallet=wallet, rpc=client;
  status('Transaction checks passed. Waiting for your wallet confirmation…');
  const hash=await activeWallet.sendPrepared(fresh);
  history.push({hash,status:'submitted — confirmation pending'});const entry=history.at(-1);
  $('transactions').textContent=publicText(history);plan=undefined;$('tx-review').hidden=true;status('Transaction submitted. Waiting for confirmation.');
  let receipt;
  try {receipt=await rpc.waitForTransactionReceipt({hash,confirmations:1,timeout:120000});}
  catch {entry.status='confirmation unknown — inspect the hash before retrying';$('transactions').textContent=publicText(history);throw new Error('Receipt could not be confirmed. Keep the transaction hash and check its status before retrying.');}
  entry.status=receipt.status==='success'?'confirmed':'reverted';entry.blockNumber=receipt.blockNumber;$('transactions').textContent=publicText(history);
  if(receipt.status!=='success') throw new Error('Transaction reverted. Refresh the job before retrying.');
  if(activeWallet!==wallet || !wallet.active) {status('Transaction confirmed. Reconnect your wallet before the next action.');return;}
  await selected.done?.(receipt);status('Transaction confirmed. Review the updated job before the next step.');
});
$('cancel-tx').onclick=()=>{if(busy)return;plan=undefined;$('tx-review').hidden=true;status('Prepared transaction cancelled.');};
async function activateDeployment(candidate) {
  if(wallet?.active) throw new Error('Reload the page before switching deployments');
  status('Checking network, deployed contracts, fees and the TapeOut circuit…');
  const rpc=createPublicClient({transport:http(candidate.rpcUrl,{timeout:15000,retryCount:0})});
  const state=await deploymentSnapshot(candidate,rpc);
  config=candidate;client=rpc;$('deployment-details').textContent=publicText({...config,...state});$('connect').disabled=false;
  $('setup-summary').textContent=(candidate.chainId===31337n?'Local test network':'X Layer')+' checked. Contracts and circuit match this site’s configuration.';
  status('Contracts and circuit checked against the configured RPC. Connect a participant wallet.');
}
$('load-site').onclick=()=>action(async()=>{
  if(wallet?.active)throw new Error('Reload the page before switching deployments');
  status('Loading this site’s network configuration…');
  await activateDeployment(await loadSiteDeployment(pageUrl()));
}).then(restoreWallet);
// Someone who already connected on this site is not asked again. This only proceeds when the wallet
// they used before reports, without any prompt, that it is unlocked, still authorised for this site
// and on the right network. Otherwise nothing happens and the Connect button waits for a click.
async function restoreWallet() {
  const id=rememberedWallet();if(!id||!config||wallet?.active)return;
  listWallets();const choice=wallets(window).find(w=>w.id===id);if(!choice)return;
  try {
    const [accounts,chain]=await Promise.all([choice.provider.request({method:'eth_accounts'}),choice.provider.request({method:'eth_chainId'})]);
    if(!accounts?.length||BigInt(chain)!==config.chainId)return;
    $('wallet-choice').value=id;await $('connect').onclick();
  } catch { /* stay disconnected */ }
}
$('load-deployment').onclick=()=>action(async()=>{
  const text=$('deployment').value;if(text.length>10000) throw new Error('Configuration is too large');
  await activateDeployment(normalizeDeployment(JSON.parse(text)));
});
$('connect').onclick=()=>action(async()=>{
  if(!config) throw new Error('Check a deployment first');
  wallet?.close();stopSession();loaded=undefined;
  clearTimeout(deadlineTimer);$('recovery-panel').hidden=true;$('job-expiry').textContent='';
  listWallets();const choice=walletById($('wallet-choice').value,window);
  if(!choice) throw new Error('No wallet was found in this browser. Install OKX Wallet or MetaMask, then reload this page.');
  wallet=createWalletGateway(choice.provider,config,invalidateWallet);
  const addr=await wallet.connect();rememberWallet(choice.id);$('connection').textContent='Wallet: '+addr+'\nChain ID: '+config.chainId+'\nUsing: '+choice.name;
  $('connected').disabled=false;$('negotiation').hidden=true;$('budget-panel').hidden=true;$('fund-panel').hidden=true;
  status('Wallet connected. Load an existing job or open one as the buyer.');
  if(sharedInvite)await loadSharedInvitation();
});
// Several wallets in one browser: list them so the person can say which one to use.
function listWallets() {
  const list=wallets(window), box=$('wallet-choice'), keep=box.value;
  box.replaceChildren(...list.map(w=>{const option=document.createElement('option');option.value=w.id;option.textContent=w.name;return option;}));
  if(list.some(w=>w.id===keep))box.value=keep;else if(list[0])box.value=list[0].id;
  $('wallet-choice-row').hidden=list.length<1;$('wallet-none').hidden=list.length>0;
}
watchWallets(window);setTimeout(listWallets,300);
$('load-job').onclick=()=>action(async()=>{stopSession();await refreshJob(uintInput($('job-id').value.trim()));status('Job refreshed from chain.');});
$('create-job').onclick=()=>action(async()=>{
  const provider=getAddress($('new-provider').value.trim()), hours=uintInput($('expiry-hours').value);
  if(hours<1n || hours>720n) throw new Error('Choose between 1 and 720 hours');
  const terms={provider,description:$('description').value.trim(),expiresAt:now()+hours*3600n}, owner=account();
  await queueTransaction(()=>prepareCreateJob(config,client,owner,terms),async receipt=>{stopSession();await refreshJob(jobCreatedFromReceipt(receipt,config,owner,provider));});
});
$('set-budget').onclick=()=>action(async()=>{
  const owner=account(), token=getAddress($('token').value.trim()), head=await client.getBlock({blockTag:'latest'}), meta=await tokenMetadata(client,token,head.number);
  const args={jobId:loaded.jobId,token,amount:tokenAmount($('budget').value.trim(),meta.decimals)};
  await queueTransaction(()=>prepareBudget(config,client,owner,args),()=>refreshJob());
});
$('fund').onclick=()=>action(async()=>{
  const owner=account(),args={jobId:loaded.jobId,token:loaded.job.paymentToken,budget:loaded.job.budget};
  await queueTransaction(()=>prepareFunding(config,client,owner,args),()=>refreshJob());
});
$('revoke').onclick=()=>action(async()=>{
  const owner=account(),id=loaded.jobId;
  await queueTransaction(()=>prepareRevocation(config,client,owner,id),async()=>{stopSession();await refreshJob(id);});
});
$('recover-refund').onclick=()=>action(async()=>{
  const owner=account(),id=loaded.jobId,expected=loaded.job;
  const claim=rememberedClaim?.jobId===id?rememberedClaim.claim:undefined;
  const claimTransaction=$('claim-transaction').value.trim();
  await queueTransaction(()=>prepareExpiredRecovery(config,client,owner,{jobId:id,expected,claim,claimTransaction}),async()=>{
    stopSession();await refreshJob(id);
  });
});
function showSession() {
  $('session-details').textContent=publicText({buyer:session.client,provider:session.provider,job:session.jobId,
    cumulativeProviderOptions:session.options.map(money),expires:new Date(Number(session.expiresAt)*1000).toISOString(),
    providerRecipient:session.payoutReceiver,platformFeeBP:session.platformFeeBP,evaluatorFeeBP:session.evaluatorFeeBP});
  $('choice-list').replaceChildren();
  session.options.forEach((gross,i)=>{
    const delta=gross-session.priorSettled, net=delta-delta*session.platformFeeBP/10000n-delta*session.evaluatorFeeBP/10000n;
    const label=document.createElement('label');label.className='choice';const input=document.createElement('input');input.type='checkbox';input.value=String(i);
    label.append(input,document.createTextNode('Provider receives '+money(net)+' more; buyer receives '+money(session.budget-gross)+'.'));$('choice-list').append(label);
  });
  updateDeadlines();
}
async function loadSharedInvitation() {
  if(peer)throw new Error('Disconnect before reviewing another invitation');
  if(!config || !wallet?.active || !sharedInvite)throw new Error('Check the site network and connect the invited provider wallet first');
  clearInvitationReview();clearInviteTransport();inviteAbort=new AbortController();
  const activeWallet=wallet, controller=inviteAbort;
  const channel=await openInviteChannel({pageUrl:pageUrl(),invite:sharedInvite,signal:controller.signal});
  const raw=await channel.receive('offer');if(!raw)throw new Error('The invitation is not ready or has expired');
  const candidate=parseSignal(stringifySignal(raw));
  const checked=await invitationReview.review(candidate,{config,provider:account(),jobId:uintInput(candidate.session.jobId),publicClient:client});
  await wallet.assertCurrent();
  if(controller!==inviteAbort || !activeWallet.active || invitationReview.current!==checked)throw new Error('Invitation changed during review');
  await refreshJob(checked.session.jobId);
  if(controller!==inviteAbort || !activeWallet.active || invitationReview.current!==checked)throw new Error('Invitation changed during review');
  inviteChannel=channel;incoming=checked;session=checked.session;showSession();
  $('accept').disabled=false;$('accept').textContent='Sign session and connect';
  $('invite-status').textContent='Buyer and job verified. Review the four options before signing. Signing this session does not approve payment.';
  status('Invitation verified. Review the job and session terms.');
}
$('load-shared').onclick=()=>action(loadSharedInvitation);
function receiveApprovalWhenReady() {
  const channel=inviteChannel, activeSession=session, party=role();if(!channel)return;
  $('approval-delivery').textContent='Waiting for the other participant’s signed payment approval. Review your own payout separately.';
  void channel.waitFor(party===0?'provider-payment':'buyer-payment',Number(activeSession.expiresAt)*1000).then(packet=>{
    if(channel!==inviteChannel || session!==activeSession || !wallet?.active)return;
    const text=JSON.stringify(packet);if(text.length>40000)throw new Error('Approval packet too large');
    $('payment-in').value=text;
    $('approval-delivery').textContent='Their approval arrived. Review the payout, then verify their approval before settlement.';
  }).catch(error=>{
    if(channel===inviteChannel && session===activeSession)$('approval-delivery').textContent=actionError(error)+' You can exchange existing approvals through the advanced controls.';
  });
}
async function sendOwnApproval() {
  if(!ownApproval || !inviteChannel)throw new Error('No signed approval to send');
  const channel=inviteChannel, packet=ownApproval;
  await channel.send(packet.party===0?'buyer-payment':'provider-payment',packet);
  if(channel===inviteChannel && ownApproval===packet)$('approval-delivery').textContent='Your signed approval was delivered. Both valid approvals and a separate settlement transaction are still required.';
}
$('send-approval').onclick=()=>action(sendOwnApproval);
const peerStates={prepared:'Session signed. Exchange connection messages.',offering:'Preparing connection message…',connected:'Transport connected; checking participant.',authenticated:'Participant authenticated. Choose acceptable splits.',
  'waiting-for-peer':'Your choices are locked. Waiting for the other participant.',checking:'Checking current job state…',computing:'Private computation is running…',complete:'Both participants reported the same result.',aborted:'Session aborted. This is not a no-deal result.'};
function resetAttemptReview() {
  reviewedAttempts=undefined;$('retry-consent').checked=false;$('retry-warning').hidden=true;
  $('attempt-history').textContent='Local attempt history is checked before you sign a session.';
}
function showAttemptCount(count) {
  if(count!==reviewedAttempts)$('retry-consent').checked=false;
  reviewedAttempts=count;$('retry-warning').hidden=count===0;
  $('attempt-history').textContent=`${count} prior authorized session(s) recorded here for this wallet and job. This may undercount all attempts.`;
}
async function acceptPeerSignal(signal) {
  const activePeer=peer, activeSession=session, activeStore=store;
  try {return await activePeer.accept(signal);}
  catch(error) {
    if(error?.code==='ATTEMPT_HISTORY_CHANGED' && session===activeSession && peer===activePeer) {
      reviewedAttempts=undefined;$('retry-consent').checked=false;$('accept').disabled=true;
      $('attempt-history').textContent='Local history changed. Refreshing the recorded count…';
      try {
        const count=await activeStore.count();
        if(session===activeSession && peer===activePeer)showAttemptCount(count);
      } catch {
        if(session===activeSession && peer===activePeer)$('attempt-history').textContent='Local history could not be refreshed. Disconnect and reload the job before another attempt.';
      }
    }
    throw error;
  }
}
async function makePeer() {
  if(!globalThis.isSecureContext || !globalThis.indexedDB || !globalThis.RTCPeerConnection) throw new Error('A secure browser context with WebRTC and IndexedDB is required');
  const rtcConfiguration=readConnectionSettings(document);
  await wallet.assertCurrent();
  const activeSession=session, activeWallet=wallet;
  const candidateStore=new BrowserAttemptStore(account(),globalThis.indexedDB,jobAttemptScope(session));
  try {
    const count=await candidateStore.count();
    if(session!==activeSession || !activeWallet.active)throw new Error('Session cancelled while reading local history');
    showAttemptCount(count);
    if(count>0 && !$('retry-consent').checked)throw new Error('Review the retry warning and tick the acknowledgment before signing another session.');
    candidateStore.acknowledgePriorAttempts(count);
  } catch(error) {await candidateStore.close().catch(()=>{});throw error;}
  void store?.close().catch(()=>{});store=candidateStore;
  const p=await createPrivatePeer({session,party:role(),compiled,publicClient:client,store,rtcConfiguration,
    onConnectionState: value=>{if(session===activeSession)$('connection-status').textContent=value==='interrupted'?'Connection interrupted. Waiting up to ten seconds for recovery…':value==='connected'?'Connection established.':'Connection ended.';},
    signTypedData:typed=>activeWallet.signTypedData(typed),onState:value=>{
      if(session!==activeSession)return;status(peerStates[value]??value);$('choices').disabled=value!=='authenticated';
      if(value==='aborted') $('result').textContent='Session aborted. No valid settlement result.';
    }});
  if(session!==activeSession || !activeWallet.active) {p.close();throw new Error('Session cancelled while connecting');}
  clearTimeout(progressTimer);
  const updateProgress=()=>{
    if(session!==activeSession || !activeWallet.active)return;
    $('compute-progress').textContent=progressText(p.progress);
    if(!['complete','aborted'].includes(p.state))progressTimer=setTimeout(updateProgress,1000);
  };
  updateProgress();
  p.result.then(result=>{
    if(session!==activeSession || !activeWallet.active)return;
    clearTimeout(progressTimer);updateProgress();
    output=result.output;$('result').setAttribute('data-split',String(output.slice(1).indexOf(1)));$('result').textContent=output[0]?'Both accepted the sampled split. Review the payment separately below.':'No deal at the sampled split. Other mutually acceptable splits may exist.';
    $('payment').hidden=!output[0];
    if(output[0])receiveApprovalWhenReady();
  }).catch(()=>{if(session===activeSession){clearTimeout(progressTimer);updateProgress();}});return p;
}
$('prepare-session').onclick=()=>action(async()=>{
  if(peer) throw new Error('Disconnect before creating another session');
  if(account()!==getAddress(loaded.job.client)) throw new Error('Only the buyer creates the invitation');
  const options=[0,1,2,3].map(i=>tokenAmount($('option-'+i).value.trim(),loaded.token.decimals));
  session=await createJobSession(config,client,loaded.jobId,options);resetAttemptReview();showSession();$('offer').disabled=false;$('share-invitation').disabled=false;
  status('Review these public session terms. Signing the session does not approve a payment.');
});
$('share-invitation').onclick=()=>action(async()=>{
  if(!session || role()!==0 || peer)throw new Error('Prepare a fresh buyer session first');
  await checkInviteService(pageUrl());
  clearInviteTransport();inviteAbort=new AbortController();
  const activeSession=session, controller=inviteAbort;
  const channel=await openInviteChannel({pageUrl:pageUrl(),signal:controller.signal});
  if(session!==activeSession || inviteAbort!==controller)throw new Error('Session changed before invitation creation');
  inviteChannel=channel;peer=await makePeer();const activePeer=peer;
  const offer=await peer.offer();$('signal-out').value=stringifySignal(offer);
  try {await channel.send('offer',offer);}
  catch {activePeer.close();throw new Error('Invitation delivery could not be confirmed. Disconnect and create a fresh session. No payment was approved.');}
  if(session!==activeSession || inviteChannel!==channel)return;
  $('share-link').value=channel.link;$('share-panel').hidden=false;
  $('offer').disabled=$('share-invitation').disabled=true;$('accept').disabled=true;
  $('invite-status').textContent='Send the invitation link to the provider. Their verified answer will arrive here automatically. Keep this page open.';
  status('Invitation ready. No payment has been approved.');
  void channel.waitFor('answer',Number(activeSession.expiresAt)*1000).then(async answer=>{
    if(session!==activeSession || inviteChannel!==channel || peer!==activePeer)return;
    await acceptPeerSignal(parseSignal(stringifySignal(answer)));
    if(session===activeSession && inviteChannel===channel)$('invite-status').textContent='Provider answer verified. The private connection is being established.';
  }).catch(error=>{
    if(session===activeSession && inviteChannel===channel){activePeer.close();$('invite-status').textContent=actionError(error);}
  });
});
$('copy-invite').onclick=()=>action(async()=>{
  if(!$('share-link').value)throw new Error('Create an invitation first');
  if(!navigator.clipboard?.writeText){$('share-link').select();status('Select and copy the invitation link.');return;}
  await navigator.clipboard.writeText($('share-link').value);status('Invitation link copied. Send it only to the provider.');
});
$('offer').onclick=()=>action(async()=>{
  if(!session || role()!==0 || peer) throw new Error('Prepare a fresh buyer session first');
  clearInviteTransport();$('share-invitation').disabled=true;
  peer=await makePeer();$('signal-out').value=stringifySignal(await peer.offer());$('offer').disabled=true;$('accept').disabled=false;
  $('accept').textContent='Verify provider answer and connect';
});
function clearInvitationReview() {
  resetAttemptReview();
  invitationReview.clear();incoming=undefined;session=undefined;
  $('accept').disabled=true;$('session-details').textContent='No verified invitation. Review the incoming message before signing.';
  $('choice-list').replaceChildren();$('choices').disabled=true;
}
$('signal-in').oninput=()=>{
  if(!peer && wallet?.active && loaded && account()===getAddress(loaded.job.provider))clearInvitationReview();
};
$('review-invitation').onclick=()=>action(async()=>{
  if(peer) throw new Error('Disconnect before reviewing a new invitation');
  clearInviteTransport();clearInvitationReview();
  const candidate=parseSignal($('signal-in').value.trim());
  const checked=await invitationReview.review(candidate,{config,provider:account(),jobId:loaded.jobId,publicClient:client});
  await wallet.assertCurrent();
  if(invitationReview.current!==checked)throw new Error('Invitation changed during review');
  incoming=checked;session=checked.session;showSession();$('accept').disabled=false;$('accept').textContent='Sign session and create answer';
  status('Buyer signature and job verified. Review these terms before signing your session.');
});
$('accept').onclick=()=>action(async()=>{
  if(role()===1) {
    if(peer || !incoming || invitationReview.current!==incoming)throw new Error('Review a fresh invitation');
    const prior=incoming;
    try {
      const checked=await invitationReview.review(prior,{config,provider:account(),jobId:loaded.jobId,publicClient:client});
      if(incoming!==prior || invitationReview.current!==checked)throw new Error('Invitation changed before signing');
      incoming=checked;session=checked.session;
    } catch(error) {clearInvitationReview();throw error;}
    peer=await makePeer();const answer=await acceptPeerSignal(incoming);$('signal-out').value=stringifySignal(answer);
    if(inviteChannel){
      try {await inviteChannel.send('answer',answer);$('invite-status').textContent='Your answer was sent. Waiting for the private connection.';}
      catch(error){peer.close();throw error;}
    }
  }
  else {if(!peer)throw new Error('Create an invitation first');await acceptPeerSignal(parseSignal($('signal-in').value.trim()));}
  $('accept').disabled=true;$('signal-in').value='';
});
$('compute').onclick=()=>action(async()=>{
  await wallet.assertCurrent();const bits=Uint8Array.from($('choice-list').querySelectorAll('input'),x=>Number(x.checked));
  try {peer.choose(bits);} finally {bits.fill(0);$('choice-list').querySelectorAll('input').forEach(x=>{x.checked=false;});}
});
$('disconnect').onclick=()=>{if(busy)return;stopSession();$('result').textContent='Disconnected. Any payment approvals already shared still need on-chain revocation if you want to cancel them.';};
$('review-payment').onclick=()=>action(async()=>{
  if(!output?.[0] || !session || ownApproval) throw new Error('A matching result with no existing approval is required');
  const reference=$('work-reference').value.trim();if(!reference || reference.length>2000)throw new Error('Enter the same agreed work reference on both sides');
  payment=Object.freeze({session,output,deadline:session.expiresAt,deliverable:keccak256(stringToHex(reference))});otherApproval=undefined;
  const review=buildSettlementReview(payment);$('payout').textContent=publicText({paymentToken:loaded.token.symbol,tokenAddress:session.token,network:session.chainId,providerReceives:money(review.amounts.providerNet),buyerReceives:money(review.amounts.clientRefund),
    platformFee:money(review.amounts.platformFee),evaluatorFee:money(review.amounts.evaluatorFee),providerRecipient:session.payoutReceiver,buyerRecipient:session.client,
    deadline:new Date(Number(payment.deadline)*1000).toISOString(),workHash:payment.deliverable,paymentDigest:review.digest});
  if(review.claimRequest)rememberedClaim={jobId:session.jobId,claim:{cumulativeAmount:review.typed.message.cumulativeGross,deliverable:review.typed.message.deliverable,optParams:'0x'}};
  $('claim').disabled=role()!==1 || !review.claimRequest;$('consent').disabled=false;$('consent').checked=false;$('sign-payment').disabled=false;$('verify-payment').disabled=false;$('settle').disabled=true;
  status('Review the exact payout. For a positive release, the provider must first submit its matching claim.');
});
$('work-reference').oninput=()=>{
  if(ownApproval || !payment)return;payment=otherApproval=undefined;plan=undefined;$('tx-review').hidden=true;
  $('payout').textContent='Work reference changed. Review the payout again.';
  $('claim').disabled=$('consent').disabled=$('sign-payment').disabled=$('verify-payment').disabled=$('settle').disabled=true;$('consent').checked=false;
};
$('claim').onclick=()=>action(async()=>{
  const context=payment,owner=account();await queueTransaction(()=>prepareProviderClaim(context,client,owner),()=>refreshJob());
});
$('sign-payment').onclick=()=>action(async()=>{
  if(!payment || !$('consent').checked || ownApproval)throw new Error('Explicit approval of the reviewed payout is required');
  status('Checking the pending claim, fees and payment terms before requesting your signature…');
  const context=payment,head=await client.getBlock({blockTag:'latest'});
  const {review}=await checkSettlementReadiness(context,client,{blockNumber:head.number});
  status('Payment checks passed. Review the exact payment approval in your wallet…');
  const packet=paymentApprovalPacket(review,role(),await wallet.signTypedData(review.typed));
  status('Signature received. Rechecking payment terms and verifying the approval…');
  const current=await client.getBlock({blockTag:'latest'});await checkSettlementReadiness(context,client,{blockNumber:current.number});
  await verifyPaymentApproval(context,packet,client,{blockNumber:current.number});await wallet.assertCurrent();
  ownApproval=packet;$('payment-out').value=JSON.stringify(packet);$('sign-payment').disabled=true;$('review-payment').disabled=true;$('work-reference').disabled=true;
  $('settle').disabled=!otherApproval;status('Your payment approval is ready. Exchange it with the other participant.');
  if(inviteChannel){
    $('send-approval').hidden=false;
    try {await sendOwnApproval();}
    catch {throw new Error('Your approval was signed, but delivery could not be confirmed. Use Resend signed approval or the advanced exchange. Do not sign again; revoke on chain if you want to cancel it.');}
  }
});
$('verify-payment').onclick=()=>action(async()=>{
  if(!payment)throw new Error('Review the payout first');const text=$('payment-in').value.trim();if(text.length>40000)throw new Error('Approval packet too large');
  const packet=JSON.parse(text);if(packet?.party!==1-role())throw new Error('Expected the other participant’s approval');
  const head=await client.getBlock({blockTag:'latest'});await verifyPaymentApproval(payment,packet,client,{blockNumber:head.number});
  await checkSettlementReadiness(payment,client,{blockNumber:head.number});otherApproval=Object.freeze({...packet});$('settle').disabled=!ownApproval;status('Other participant’s payment approval verified.');
});
$('settle').onclick=()=>action(async()=>{
  if(!payment || !ownApproval || !otherApproval)throw new Error('Both payment approvals are required');
  const context=payment,owner=account(),packets=role()===0?[ownApproval,otherApproval]:[otherApproval,ownApproval],id=loaded.jobId;
  await queueTransaction(async()=>{
    const block=await client.getBlock({blockTag:'latest'});return prepareSettlementTransaction(context,packets,client,{blockNumber:block.number,relayer:owner});
  },async()=>{stopSession();await refreshJob(id);$('result').textContent='Settlement confirmed on chain. See the transaction hash and updated job.';});
});
window.addEventListener('pagehide',()=>{clearInviteTransport();clearTimeout(progressTimer);clearTimeout(deadlineTimer);peer?.close();wallet?.close();void store?.close().catch(()=>{});});
