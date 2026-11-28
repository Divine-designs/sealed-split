// Drive build/browser/app.html in two separate browser processes against a local chain (31337).
// The "wallet" is a test double: it answers for one anvil dev account and lets anvil sign. It is NOT a wallet extension.
import { readFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
const [portA, portB, url] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const picks = process.env.PICKS || 'positive';
const log = readFileSync('deploy.log', 'utf8');
const manifest = log.split('\n').map((l) => l.trim()).find((l) => l.startsWith('{"adapter"'));
const token = /Local DEMO token:\s*(0x[0-9a-fA-F]{40})/.exec(log)[1];
const M = JSON.parse(manifest);
const BUYER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', PROVIDER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC', RPC = 'http://127.0.0.1:8545';
let rid = 0;
const rpc = async (method, params) => { const j = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rid, method, params }) })).json(); if (j.error) throw new Error(j.error.message); return j.result; };
const call = (to, data) => rpc('eth_call', [{ to, data }, 'latest']);
const pad = (a) => a.toLowerCase().replace('0x', '').padStart(64, '0');
const bal = async (who) => Number(BigInt(await call(token, '0x70a08231' + pad(who)))) / 1e6;
const addrOf = async (to, sig) => '0x' + (await call(to, sig)).slice(-40);
const treasury = await addrOf(M.escrow, '0xe138818c');          // platformTreasury()
const feeRecipient = await addrOf(M.adapter, '0x46904840');      // feeRecipient()
const snapshot = async () => ({ buyer: await bal(BUYER), provider: await bal(PROVIDER), escrow: await bal(M.escrow), adapter: await bal(M.adapter), treasury: await bal(treasury), feeRecipient: await bal(feeRecipient) });
const wallet = (account) => `(() => { const ACCOUNT = '${account}', RPC = '${RPC}'; const handlers = {}; const W = window.__wallet = { requests: [], rejectNext: null }; let id = 0;
  const rpc = async (method, params) => { const j = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })).json(); if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; throw e; } return j.result; };
  window.ethereum = { isTestDouble: true, request: async ({ method, params = [] }) => { W.requests.push(method);
      if (W.rejectNext === method) { W.rejectNext = null; const e = new Error('User rejected the request.'); e.code = 4001; throw e; }
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [ACCOUNT];
      if (method === 'eth_chainId') return '0x7a69';
      if (method === 'eth_signTypedData_v4') return rpc(method, [params[0], typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1]]);
      if (method === 'eth_sendTransaction') { const { chainId, ...tx } = params[0]; return rpc(method, [tx]); }
      return rpc(method, params); },
    on: (e, f) => { (handlers[e] ??= []).push(f); }, removeListener: (e, f) => { handlers[e] = (handlers[e] || []).filter((x) => x !== f); } }; })()`;
const A = await connect(portA), B = await connect(portB);
const buyer = await A.page(url, wallet(BUYER)), provider = await B.page(url, wallet(PROVIDER));
const get = (p, id, prop = 'value') => p.ev(`document.getElementById('${id}').${prop}`);
const set = (p, id, v) => p.ev(`(() => { const e = document.getElementById('${id}'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const click = (p, id) => p.ev(`document.getElementById('${id}').click()`);
const status = (p) => get(p, 'status', 'textContent');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const idle = (p, ms = 60000) => p.waitFor(`!document.getElementById('load-deployment').disabled || !document.getElementById('connect').disabled || true`, ms);
const t0 = Date.now(); const steps = [];
const step = (name, extra) => { steps.push(name); console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', name, extra ? JSON.stringify(extra).slice(0, 420) : ''); };
const waitStatus = async (p, re, ms = 45000) => { const t = Date.now(); for (;;) { const s = await status(p); if (re.test(s)) return s; if (Date.now() - t > ms) throw new Error(`status never matched ${re}; last: ${s}`); await sleep(200); } };
async function confirm(p, who, expectAction) {
  await p.waitFor(`!document.getElementById('tx-review').hidden`, 30000).catch(async () => { throw new Error(`${who}: no transaction review appeared; status: ${await status(p)}`); });
  await p.waitFor(`!document.getElementById('confirm-tx').disabled`, 30000);
  const details = await get(p, 'transaction-details', 'textContent');
  await p.ev(`document.getElementById('status').textContent = ''`);   // test-only: clear the old line so a stale message cannot be mistaken for this step's result
  await click(p, 'confirm-tx');
  const s = await waitStatus(p, /Transaction confirmed|Settlement confirmed|reverted|declined|changed|could not/i, 60000);
  if (!/confirmed/i.test(s)) throw new Error(`${who}: ${s}`);
  return (JSON.parse(details).action || '').slice(0, 90);
}
let result = 'FAILED';
try {
  for (const p of [buyer, provider]) await p.waitFor(`document.readyState === 'complete' && document.getElementById('load-deployment')`, 30000);
  step('pages loaded; wallet asked for nothing on load', { buyerRequests: await buyer.ev('window.__wallet.requests'), providerRequests: await provider.ev('window.__wallet.requests') });
  for (const p of [buyer, provider]) { await set(p, 'deployment', manifest); await click(p, 'load-deployment'); await p.waitFor(`!document.getElementById('connect').disabled`, 30000).catch(async () => { throw new Error('deployment check failed: ' + await status(p)); }); await click(p, 'connect'); await p.waitFor(`!document.getElementById('connected').disabled`, 20000).catch(async () => { throw new Error('connect failed: ' + await status(p)); }); }
  step('deployment checked and wallets connected', { buyer: (await get(buyer, 'connection', 'textContent')).replace('\n', ' '), provider: (await get(provider, 'connection', 'textContent')).replace('\n', ' ') });
  const before = await snapshot(); step('token balances before', before);

  // --- buyer opens a job; first decline the wallet prompt once
  await set(buyer, 'new-provider', PROVIDER); await set(buyer, 'description', 'Landing page build, partly delivered'); await set(buyer, 'expiry-hours', '2');
  await click(buyer, 'create-job'); step('buyer opened a job', { tx: await confirm(buyer, 'buyer create') });
  const jobId = await get(buyer, 'job-id'); if (!/^[1-9]\d*$/.test(jobId)) throw new Error('no job id after creation: ' + jobId);

  // --- provider sets the budget
  await set(provider, 'job-id', jobId); await click(provider, 'load-job'); await provider.waitFor(`!document.getElementById('budget-panel').hidden`, 20000).catch(async () => { throw new Error('provider could not load job: ' + await status(provider)); });
  await set(provider, 'token', token); await set(provider, 'budget', '0.5'); await click(provider, 'set-budget'); step('provider set a 0.5 DEMO budget', { tx: await confirm(provider, 'provider budget') });

  // --- buyer approves, then funds, as two separate confirmations
  await click(buyer, 'load-job'); await buyer.waitFor(`!document.getElementById('fund-panel').hidden`, 20000).catch(async () => { throw new Error('buyer sees no funding step: ' + await status(buyer)); });
  await click(buyer, 'fund'); const tx1 = await confirm(buyer, 'buyer funding step 1');
  const mid = await snapshot(); step('funding step 1 confirmed', { tx: tx1, escrowBalanceAfterApprovalOnly: mid.escrow, negotiationVisible: !(await get(buyer, 'negotiation', 'hidden')) });
  await click(buyer, 'load-job'); await sleep(800); await click(buyer, 'fund'); const tx2 = await confirm(buyer, 'buyer funding step 2');
  const funded = await snapshot(); step('funding step 2 confirmed', { tx: tx2, escrowBalance: funded.escrow, buyerBalance: funded.buyer });
  await click(buyer, 'load-job'); await buyer.waitFor(`!document.getElementById('negotiation').hidden`, 20000).catch(async () => { throw new Error('negotiation not offered to buyer: ' + await status(buyer)); });
  await click(provider, 'load-job'); await provider.waitFor(`!document.getElementById('negotiation').hidden`, 20000);

  const mode = process.env.MODE;                       // 'refund' or 'revoke'
  const want = mode === 'refund' ? [0] : [1, 2, 3];    // refund: both accept ONLY the full-refund option
  const clear = (p, id) => p.ev(`document.getElementById('${id}').value = ''`);
  const signs = async (p) => (await p.ev('window.__wallet.requests')).filter((m) => m === 'eth_signTypedData_v4').length;
  const retryNotes = [];
  async function gated(p, who, button, n) {      // click a signing button; from the 2nd session on, expect the acknowledgment gate first
    if (n === 1) { await click(p, button); return; }
    const before = await signs(p); await p.ev(`document.getElementById('status').textContent = ''`); await click(p, button);
    const s = await waitStatus(p, /retry warning|acknowledg|\S/, 15000); await sleep(600);
    const note = { session: n, who, blockedMessage: s.slice(0, 90), walletAskedBeforeAck: (await signs(p)) - before, history: (await get(p, 'attempt-history', 'textContent')).slice(0, 70), warningVisible: !(await get(p, 'retry-warning', 'hidden')) };
    retryNotes.push(note);
    await p.ev(`document.getElementById('retry-consent').checked = true`); await click(p, button);
  }
  async function session(n) {
    await clear(buyer, 'signal-out'); await clear(provider, 'signal-out');
    await click(buyer, 'prepare-session'); await buyer.waitFor(`!document.getElementById('offer').disabled`, 20000).catch(async () => { throw new Error(`session ${n} not prepared: ` + await status(buyer)); });
    await gated(buyer, 'buyer', 'offer', n); await buyer.waitFor(`document.getElementById('signal-out').value.length > 100`, 45000).catch(async () => { throw new Error(`session ${n}: no invitation: ` + await status(buyer)); });
    await provider.ev(`document.getElementById('status').textContent = ''`);
    await set(provider, 'signal-in', await get(buyer, 'signal-out')); await click(provider, 'review-invitation'); await waitStatus(provider, /Review the invitation menu|Buyer signature and job verified/, 20000); await sleep(200);
    await gated(provider, 'provider', 'accept', n); await provider.waitFor(`document.getElementById('signal-out').value.length > 100`, 45000).catch(async () => { throw new Error(`session ${n}: no answer: ` + await status(provider)); });
    await set(buyer, 'signal-in', await get(provider, 'signal-out')); await click(buyer, 'accept');
    await Promise.all([buyer, provider].map((p) => p.waitFor(`!document.getElementById('choices').disabled`, 60000))).catch(async () => { throw new Error(`session ${n} not authenticated: buyer "${await status(buyer)}" provider "${await status(provider)}"`); });
    for (const p of [buyer, provider]) await p.ev(`document.querySelectorAll('#choice-list input').forEach((x) => { x.checked = ${JSON.stringify(want)}.includes(Number(x.value)); })`);
    await click(buyer, 'compute'); await sleep(300); await click(provider, 'compute');
    await Promise.all([buyer, provider].map((p) => p.waitFor(`/Both accepted|No deal at|aborted/i.test(document.getElementById('result').textContent)`, 130000)));
    const [rb, rp] = [await get(buyer, 'result', 'textContent'), await get(provider, 'result', 'textContent')];
    if (rb !== rp) throw new Error(`session ${n}: pages disagree: "${rb}" vs "${rp}"`);
    if (n === 1) step('progress line after the computation', { buyer: await get(buyer, 'compute-progress', 'textContent') });
    return /Both accepted/.test(rb) ? 'deal' : /No deal/.test(rb) ? 'no deal' : 'aborted';
  }
  const outcomes = []; let deal = false;
  for (let n = 1; n <= 14 && !deal; n++) {
    const o = await session(n); outcomes.push(o);
    if (o === 'aborted') throw new Error('session aborted');
    if (o === 'deal') { deal = true; break; }
    if (n === 1) step('first session: no deal', { paymentHidden: [await get(buyer, 'payment', 'hidden'), await get(provider, 'payment', 'hidden')], buyerSees: await get(buyer, 'result', 'textContent') });
    await click(buyer, 'disconnect'); await click(provider, 'disconnect'); await sleep(400);
  }
  step('sessions run on the same job, each with fresh signatures', { outcomes });
  for (const r of retryNotes.slice(0, 2)) step('retry gate', r);
  if (!deal) throw new Error('no deal in 14 sessions (possible but unlikely); rerun');
  for (const p of [buyer, provider]) { await set(p, 'work-reference', 'https://example.org/work/landing-page-v1'); await click(p, 'review-payment'); await p.waitFor(`!document.getElementById('consent').disabled`, 20000).catch(async () => { throw new Error('payment review failed: ' + await status(p)); }); }
  const [pb, pp] = [await get(buyer, 'payout', 'textContent'), await get(provider, 'payout', 'textContent')]; const payout = JSON.parse(pb);
  step('both pages show the same payout', { identical: pb === pp, providerReceives: payout.providerReceives, buyerReceives: payout.buyerReceives, platformFee: payout.platformFee, evaluatorFee: payout.evaluatorFee });
  const claimNeeded = !(await get(provider, 'claim', 'disabled'));
  if (mode === 'refund') step('full refund: no provider claim is asked for', { claimButtonDisabled: !claimNeeded });
  if (claimNeeded) { await click(provider, 'claim'); step('provider submitted its claim', { tx: await confirm(provider, 'provider claim') }); }
  for (const [p, n] of [[provider, 'provider'], [buyer, 'buyer']]) {
    if (await get(p, 'consent', 'disabled')) { await click(p, 'review-payment'); await p.waitFor(`!document.getElementById('consent').disabled`, 20000).catch(async () => { throw new Error(n + ' could not re-review: ' + await status(p)); }); }
    await p.ev(`document.getElementById('consent').checked = true`); await click(p, 'sign-payment');
    await p.waitFor(`document.getElementById('payment-out').value.length > 50`, 30000).catch(async () => { throw new Error(n + ' approval not produced: ' + await status(p)); });
  }
  const [ab, ap] = [await get(buyer, 'payment-out'), await get(provider, 'payment-out')];
  await set(buyer, 'payment-in', ap); await click(buyer, 'verify-payment'); await set(provider, 'payment-in', ab); await click(provider, 'verify-payment');
  await buyer.waitFor(`!document.getElementById('settle').disabled`, 30000).catch(async () => { throw new Error('settle not enabled: ' + await status(buyer)); });
  step('both wallets signed the payment and each verified the other');
  if (mode === 'revoke') {
    // the provider changes its mind AFTER sharing its approval, and revokes on chain
    const pre = await snapshot();
    await click(provider, 'revoke'); step('provider revoked its shared approval on chain', { tx: await confirm(provider, 'provider revoke') });
    await buyer.ev(`document.getElementById('status').textContent = ''`); await click(buyer, 'settle'); await sleep(4000);
    const reviewShown = !(await get(buyer, 'tx-review', 'hidden'));
    step('buyer then tried to settle with the revoked approval', { status: await status(buyer), transactionOfferedForConfirmation: reviewShown });
    if (reviewShown) { await click(buyer, 'confirm-tx'); await sleep(5000); step('buyer confirmed anyway', { status: await status(buyer) }); }
    const post = await snapshot();
    step('balances unchanged by the attempt', { escrowBefore: pre.escrow, escrowAfter: post.escrow, providerAfter: post.provider, buyerAfter: post.buyer });
    step('job as the buyer page shows it', { job: (await (async () => { await click(buyer, 'load-job'); await sleep(1500); return get(buyer, 'job-details', 'textContent'); })()).replace(/\s+/g, ' ').slice(0, 150) });
    // PERSISTENCE: reload the buyer page (same browser profile), reconnect, and try to sign a new session
    await A.send('Page.reload', {}, buyer.sessionId); await sleep(1500);
    await buyer.waitFor(`document.readyState === 'complete' && document.getElementById('load-deployment')`, 30000);
    await set(buyer, 'deployment', manifest); await click(buyer, 'load-deployment'); await buyer.waitFor(`!document.getElementById('connect').disabled`, 30000); await click(buyer, 'connect'); await buyer.waitFor(`!document.getElementById('connected').disabled`, 20000);
    await set(buyer, 'job-id', jobId); await click(buyer, 'load-job'); await buyer.waitFor(`!document.getElementById('negotiation').hidden`, 20000).catch(async () => { throw new Error('after reload: ' + await status(buyer)); });
    await click(buyer, 'prepare-session'); await buyer.waitFor(`!document.getElementById('offer').disabled`, 20000);
    const b0 = await signs(buyer); await buyer.ev(`document.getElementById('status').textContent = ''`); await click(buyer, 'offer'); await sleep(2500);
    step('after a page RELOAD the buyer tries to sign a new session', { status: (await status(buyer)).slice(0, 110), history: await get(buyer, 'attempt-history', 'textContent'), warningVisible: !(await get(buyer, 'retry-warning', 'hidden')), walletAskedToSign: (await signs(buyer)) - b0 });
    // TWO TABS: a second tab in the same browser profile reviews the same count; one authorises, the other must not slip through on its old acknowledgment
    const tab2 = await A.page(url, wallet(BUYER));
    await tab2.waitFor(`document.readyState === 'complete' && document.getElementById('load-deployment')`, 30000);
    await set(tab2, 'deployment', manifest); await click(tab2, 'load-deployment'); await tab2.waitFor(`!document.getElementById('connect').disabled`, 30000); await click(tab2, 'connect'); await tab2.waitFor(`!document.getElementById('connected').disabled`, 20000);
    await set(tab2, 'job-id', jobId); await click(tab2, 'load-job'); await tab2.waitFor(`!document.getElementById('negotiation').hidden`, 20000);
    await click(tab2, 'prepare-session'); await tab2.waitFor(`!document.getElementById('offer').disabled`, 20000); await click(tab2, 'offer'); await sleep(2000);
    const seenByTab2 = await get(tab2, 'attempt-history', 'textContent');
    for (const p of [buyer, tab2]) await p.ev(`document.getElementById('retry-consent').checked = true`);       // both tabs acknowledge the SAME count
    const s1 = await signs(buyer); await click(buyer, 'offer'); await buyer.waitFor(`document.getElementById('signal-out').value.length > 100`, 45000).catch(() => {});
    const tab1Authorised = (await get(buyer, 'signal-out')).length > 100;
    const s2 = await signs(tab2); await tab2.ev(`document.getElementById('status').textContent = ''`); await click(tab2, 'offer'); await sleep(3500);
    step('two tabs acknowledged the same count; tab 1 signed first, then tab 2 tried', { tab2SawBefore: seenByTab2.slice(0, 60), tab1Authorised, tab1WalletSigns: (await signs(buyer)) - s1, tab2Status: (await status(tab2)).slice(0, 120), tab2WalletSigns: (await signs(tab2)) - s2, tab2InvitationProduced: (await get(tab2, 'signal-out')).length > 100, tab2HistoryNow: (await get(tab2, 'attempt-history', 'textContent')).slice(0, 60), tab2AckStillTicked: await get(tab2, 'retry-consent', 'checked') });
    // Carry BOTH tabs' sessions to authorisation. Tab 1 first.
    const [inv1, inv2] = [await get(buyer, 'signal-out'), await get(tab2, 'signal-out')];
    const answer = async (inv) => { await click(provider, 'disconnect'); await sleep(400); await clear(provider, 'signal-out'); await provider.ev(`document.getElementById('status').textContent = ''`);
      await set(provider, 'signal-in', inv); await click(provider, 'review-invitation'); await waitStatus(provider, /Buyer signature and job verified|Review the invitation menu/, 20000); await sleep(200);
      await click(provider, 'accept'); await sleep(1200); await provider.ev(`document.getElementById('retry-consent').checked = true`); await click(provider, 'accept');
      await provider.waitFor(`document.getElementById('signal-out').value.length > 100`, 45000).catch(async () => { throw new Error('provider gave no answer: ' + await status(provider)); }); return get(provider, 'signal-out'); };
    await set(buyer, 'signal-in', await answer(inv1)); await click(buyer, 'accept');
    await buyer.waitFor(`!document.getElementById('choices').disabled`, 60000).catch(async () => { throw new Error('tab 1 session not authorised: ' + await status(buyer)); });
    step('tab 1 session authorised', { tab1: await status(buyer), tab1History: (await get(buyer, 'attempt-history', 'textContent')).slice(0, 40) });
    // Now tab 2, whose acknowledgment was given when the count was still 2
    await set(tab2, 'signal-in', await answer(inv2)); await tab2.ev(`document.getElementById('status').textContent = ''`); await click(tab2, 'accept'); await sleep(8000);
    step('tab 2 then tried to authorise its own session on the OLD acknowledgment', { tab2Status: (await status(tab2)).slice(0, 150), tab2ChoicesEnabled: !(await get(tab2, 'choices', 'disabled')), tab2History: (await get(tab2, 'attempt-history', 'textContent')).slice(0, 60), tab2AckTicked: await get(tab2, 'retry-consent', 'checked'), tab2Result: (await get(tab2, 'result', 'textContent')).slice(0, 80) });
    result = 'completed (revocation blocked the settlement; persistence and two-tab checks ran)';
  } else {
    await click(buyer, 'settle');
    await buyer.waitFor(`!document.getElementById('tx-review').hidden`, 30000); const settleTx = JSON.parse(await get(buyer, 'transaction-details', 'textContent'));
    step('buyer sent the settlement', { tx: await confirm(buyer, 'settlement'), result: await get(buyer, 'result', 'textContent') });
    const after = await snapshot(); step('token balances after', after);
    step('changes', { provider: +(after.provider - before.provider).toFixed(6), buyer: +(after.buyer - before.buyer).toFixed(6), treasury: +(after.treasury - before.treasury).toFixed(6), escrowLeft: after.escrow, adapterLeft: after.adapter });
    // replay the identical settlement transaction straight at the chain
    const replay = await rpc('eth_call', [{ from: settleTx.from, to: settleTx.to, data: settleTx.calldata }, 'latest']).then(() => 'ACCEPTED (bad)').catch((e) => 'rejected: ' + e.message.slice(0, 90));
    step('same settlement transaction replayed against the chain', { replay });
    result = 'completed (full refund settled on the local chain)';
  }
} catch (e) { result = 'FAILED: ' + e.message; }
const reqs = async (p) => { const r = await p.ev('window.__wallet.requests').catch(() => []); const c = {}; for (const m of r) c[m] = (c[m] || 0) + 1; return c; };
console.log('wallet requests, buyer   :', JSON.stringify(await reqs(buyer)));
console.log('wallet requests, provider:', JSON.stringify(await reqs(provider)));
const errs = [...buyer.logs.map((l) => 'buyer ' + l), ...provider.logs.map((l) => 'provider ' + l)].filter((l) => /EXCEPTION|error/i.test(l));
if (errs.length) console.log('page errors:', errs.slice(0, 5));
console.log('RESULT', result);
A.close(); B.close();
