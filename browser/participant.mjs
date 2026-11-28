import { formatUnits, getAddress, hexToBytes, keccak256, stringToHex } from 'viem';
import { buildSettlementReview, paymentApprovalPacket, verifyPaymentApproval } from '../src/settlement.mjs';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { toBristol } from '../src/bristol.mjs';
import { normalizeSession, sessionHash } from '../src/session.mjs';
import { createPrivatePeer } from './private-peer.mjs';
import { BrowserAttemptStore } from './attempt-store.mjs';
import { parseSignal, stringifySignal } from './peer-wire.mjs';
import { verifyBuyerInvitation } from '../src/invitation-review.mjs';
import { readConnectionSettings } from './connection-config.mjs';
import { laboratoryRPC, laboratorySession, validateLaboratoryInvitation } from './lab-chain.mjs';
import netlistText from '../artifacts/claude-posted-price-4.tapnet.hex';
const netlist = netlistText.trim(), compiled = toBristol({ nIn: 12, nOut: 5, netlist: hexToBytes(netlist) });
const $ = id => document.getElementById(id);
let identity, party, peer, session, store, paymentContext, ownPayment, otherPayment, busy = false;
const report = { kind: 'Independent participant engineering lab', actualRPC: false, realWallet: false,
  runtime: 'Browser WebRTC + Web Worker; status below records whether execution completed',
  userAgent: navigator.userAgent, status: 'not started', states: [],
  limitations: ['Synthetic identity and simulated escrow.', 'Unaudited prototype; no payment or mainnet deployment.',
    'No claim of fair output delivery or zero leakage.', 'No private inputs, coin shares, SDP or private key in this report.'] };
const labels = { prepared: 'Ready to exchange connection messages.', offering: 'Gathering connection details…',
  connected: 'Encrypted transport connected; checking session identity…', authenticated: 'Peer authenticated. Choose acceptable splits.',
  'waiting-for-peer': 'Your choices are locked. Waiting for the other participant.', checking: 'Rechecking the simulated job and circuit…',
  computing: 'Private computation is running…', complete: 'Both participants reported the same result.', aborted: 'Session stopped. No valid settlement result.' };
function state(value) {
  report.status = value; report.states.push({ state: value, at: new Date().toISOString() });
  $('status').textContent = labels[value] ?? value;
  $('choices').disabled = value !== 'authenticated';
  if (value === 'aborted') $('outcome').textContent = 'Aborted — this is not a “no match” result. Reload both pages for a fresh test.';
}
function showTerms(s) {
  // No raw invitation data is inserted as HTML.
  $('terms').textContent = stringifySignal({ sessionHash: sessionHash(s), buyer: s.client,
    provider: s.provider, expiresAt: new Date(Number(s.expiresAt) * 1000).toISOString(),
    circuitDigest: s.circuitDigest, providerGrossOptions: s.options });
}
async function makePeer(s) {
  const rtcConfiguration=readConnectionSettings(document);
  store = new BrowserAttemptStore(identity.address);
  const p = await createPrivatePeer({ session: s, party, compiled,
    signTypedData: data => identity.signTypedData(data), publicClient: laboratoryRPC(s, netlist), store, onState: state, rtcConfiguration,
    onConnectionState: value => { $('connection-status').textContent=value==='interrupted'?'Connection interrupted. Waiting up to ten seconds for recovery…':value==='connected'?'Connection established.':'Connection ended.'; } });
  p.result.then(result => {
    report.status = 'passed'; report.sessionHash = result.sessionHash; report.output = result.output;
    report.sentBytes = result.sentBytes; report.receivedBytes = result.receivedBytes;
    const option = result.output.slice(1).indexOf(1);
    $('outcome').textContent = result.output[0]
      ? `Both accepted option ${option + 1}. No money moved; a real payout would require separate consent.`
      : 'The sampled split was not accepted by both. Other mutually acceptable splits may still exist.';
    if (result.output[0]) showPayment(result.output);
  }).catch(() => { report.status = 'aborted'; });
  return p;
}
async function action(fn) {
  if (busy) return;
  busy = true;
  try { await fn(); }
  catch (error) { $('status').textContent = friendlyLabError(error); }
  finally { busy = false; }
}
$('identity').onclick = () => action(async () => {
  if (identity) return;
  if (!globalThis.isSecureContext || !globalThis.indexedDB || !globalThis.RTCPeerConnection) {
    $('status').textContent = 'This lab needs a secure browser context with WebRTC and IndexedDB. Use localhost or HTTPS if opening the file directly is blocked.';
    return;
  }
  party = Number($('role').value);
  identity = privateKeyToAccount(generatePrivateKey());
  $('address').value = identity.address;
  $('identity').disabled = true; $('role').disabled = true;
  $('buyer-fields').hidden = party === 1;
  $('incoming-label').textContent = party === 0 ? 'Paste the provider’s answer' : 'Paste the buyer’s invitation';
  $('accept').textContent = party === 0 ? 'Verify and connect' : 'Verify and create answer';
  $('offer').disabled = party !== 0; $('accept').disabled = false;
  report.party = party;
  $('status').textContent = party === 0 ? 'Ask the provider for their public test address.' : 'Send your test address to the buyer, then paste their invitation here.';
});
$('offer').onclick = () => action(async () => {
  if (!identity || party !== 0 || peer) throw new Error('Unavailable');
  session = normalizeSession(laboratorySession(identity.address, getAddress($('provider').value.trim())));
  showTerms(session); peer = await makePeer(session);
  $('outgoing').value = stringifySignal(await peer.offer()); $('copy').disabled = false; $('offer').disabled = true;
});
$('accept').onclick = () => action(async () => {
  if (!identity) throw new Error('No identity');
  const signal = parseSignal($('incoming').value.trim());
  if (party === 1) {
    if (peer || signal.kind !== 'offer') throw new Error('Already started');
    session = validateLaboratoryInvitation(signal.session,identity.address);
    // Authenticate buyer terms before asking this participant for any signature.
    await verifyBuyerInvitation(signal,{provider:identity.address,jobId:session.jobId,publicClient:laboratoryRPC(session,netlist)});
    showTerms(session); peer = await makePeer(session);
    $('outgoing').value = stringifySignal(await peer.accept(signal)); $('copy').disabled = false;
  } else {
    if (!peer) throw new Error('Create invitation first');
    await peer.accept(signal);
  }
  $('accept').disabled = true; $('incoming').value = '';
});
$('ready').onclick = () => action(async () => {
  const masks = Uint8Array.from($('choices').querySelectorAll('input'), x => Number(x.checked));
  try { peer.choose(masks); } finally { masks.fill(0); }
  $('choices').querySelectorAll('input').forEach(x => { x.checked = false; });
});
$('copy').onclick = () => action(async () => {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText($('outgoing').value);
  } catch { $('outgoing').focus(); $('outgoing').select(); $('status').textContent = 'Message selected. Copy it with your browser’s copy command.'; }
});
$('close').onclick = () => { $('payment-controls').disabled = true; peer?.close(); void store?.close().catch(() => {}); $('choices').disabled = true; };
$('download').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = `private-tapeout-participant-${party ?? 'unset'}-report.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
window.addEventListener('pagehide', () => { peer?.close(); void store?.close().catch(() => {}); });


// Engineering-only review flow: these are temporary test identities and there
// is no live RPC, claim submission, transaction simulation or wallet broadcast.
function showPayment(output) {
  paymentContext=Object.freeze({session,output:Object.freeze([...output]),deadline:session.expiresAt,
    deliverable:keccak256(stringToHex('laboratory synthetic work evidence'))});
  const review=buildSettlementReview(paymentContext), a=review.amounts;
  const units=n=>formatUnits(n,6)+' test units';
  $('payment-review').textContent=[
    'Provider receives: '+units(a.providerNet),
    'Buyer receives: '+units(a.clientRefund),
    'Platform fee: '+units(a.platformFee),
    'Evaluator fee: '+units(a.evaluatorFee),
    'Provider recipient: '+session.payoutReceiver,
    'Expires: '+new Date(Number(review.typed.message.deadline)*1000).toISOString(),
    'Payment digest: '+review.digest,
  ].join('\n');
  $('payment-panel').hidden=false; $('payment-controls').disabled=false;
  report.payment={status:'awaiting explicit test approval',digest:review.digest};
}
async function paymentAction(fn) {
  if(busy) return;busy=true;
  try {await fn();}
  catch (error) { $('payment-status').textContent=friendlyLabError(error); }
  finally {busy=false;}
}
function paymentStatus() {
  if(ownPayment && otherPayment) {
    report.payment.status='both test payment signatures verified; no transaction';
    $('payment-status').textContent='Both test approvals verified. No claim or payment was submitted. The local EVM integration test separately checks fund distribution; this page has no chain connection.';
  } else if(ownPayment) {
    report.payment.status='own test payment approved';
    $('payment-status').textContent='Your test approval is ready to share. Paste the other participant’s payment approval below.';
  } else {
    report.payment.status='peer test payment verified; own approval still required';
    $('payment-status').textContent='The other participant’s test approval is verified. Your separate approval is still required.';
  }
}
$('approve-payment').onclick=()=>paymentAction(async()=>{
  if(!paymentContext || ownPayment || !$('payment-consent').checked) throw new Error('Explicit consent required');
  const review=buildSettlementReview(paymentContext);
  const packet=paymentApprovalPacket(review,party,await identity.signTypedData(review.typed));
  await verifyPaymentApproval(paymentContext,packet,laboratoryRPC(session,netlist),{blockNumber:1n});
  ownPayment=packet; $('payment-outgoing').value=JSON.stringify(packet);
  $('approve-payment').disabled=true; $('payment-consent').disabled=true; paymentStatus();
});
$('verify-payment').onclick=()=>paymentAction(async()=>{
  const text=$('payment-incoming').value.trim();
  if(text.length>40000 || !paymentContext) throw new Error('Invalid packet');
  const packet=JSON.parse(text);
  if(packet?.party!==1-party) throw new Error('Wrong participant');
  await verifyPaymentApproval(paymentContext,packet,laboratoryRPC(session,netlist),{blockNumber:1n});
  otherPayment=Object.freeze({...packet}); $('payment-incoming').value='';
  $('verify-payment').disabled=true; paymentStatus();
});


function friendlyLabError(error) {
  const messages={
    'Explicit consent required':'Tick the consent box to approve the exact test payout.',
    'Wrong participant':'This message belongs to another participant. Use the other side’s message for this session.',
    'Not this laboratory scenario':'The invitation changes the fixed laboratory job terms. Ask the buyer for a fresh invitation.',
    'Endpoint signature rejected':'The invitation signature is invalid. No answer was produced.',
    'Approval belongs to different payment terms':'The payment approval does not match this payout, job or work reference.',
    'Payment signature rejected':'The payment signature could not be verified.',
    'Invalid session lifetime':'This session has expired or has invalid dates. Start a fresh session.',
    'ICE gathering timed out':'Connection setup timed out. Check the connection settings and temporary relay credentials.',
  };
  // Use a fixed allowlist: never dump transport, cryptographic or private input data.
  return messages[error?.message]??'The step could not complete. Check the connection settings and that both messages belong to this session. No funds moved.';
}
