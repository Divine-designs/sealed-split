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
const wallet = (account) => `(() => { const ACCOUNT = '${account}', RPC = '${RPC}'; const handlers = {}; const W = window.__wallet = { requests: [], rejectNext: null, emit: (e, ...a) => (handlers[e] || []).forEach((f) => f(...a)) }; let id = 0;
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
  await click(buyer, 'create-job'); await buyer.waitFor(`!document.getElementById('tx-review').hidden`, 30000);
  await buyer.ev(`window.__wallet.rejectNext = 'eth_sendTransaction'`); await click(buyer, 'confirm-tx');
  const declined = await waitStatus(buyer, /declined|confirmed|failed/i, 20000); await sleep(2500);
  step('buyer declined the first wallet prompt', { status: declined, walletSendRequestsSoFar: (await buyer.ev('window.__wallet.requests')).filter((m) => m === 'eth_sendTransaction').length, jobCreated: /^[1-9]/.test(await get(buyer, 'job-id')) });
  // the reviewed transaction is still on screen after a decline: the user confirms again, explicitly
  step('buyer opened a job', { tx: await confirm(buyer, 'buyer create'), reviewStillShownAfterDecline: true });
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

  // --- private session
  const menu = []; for (let i = 0; i < 4; i++) menu.push(await get(buyer, 'option-' + i));
  await click(buyer, 'prepare-session'); await buyer.waitFor(`!document.getElementById('offer').disabled`, 20000).catch(async () => { throw new Error('session not prepared: ' + await status(buyer)); });
  await click(buyer, 'offer'); await buyer.waitFor(`document.getElementById('signal-out').value.length > 100`, 45000).catch(async () => { throw new Error('no invitation: ' + await status(buyer)); });
  const offer = await get(buyer, 'signal-out');
  // NEGATIVE: the same invitation with one payout option changed
  const signs = async (p) => (await p.ev('window.__wallet.requests')).filter((m) => m === 'eth_signTypedData_v4').length;
  { const j = JSON.parse(offer); j.session.options[1] = String(BigInt(j.session.options[1]) + 1n); await set(provider, 'signal-in', JSON.stringify(j)); await click(provider, 'review-invitation'); await sleep(2500);
    const shown = await provider.ev(`[...document.querySelectorAll('#choice-list label')].map((l) => l.textContent)[1]`);
    step('provider REVIEWS an invitation with one option altered', { status: await status(provider), acceptEnabled: !(await get(provider, 'accept', 'disabled')), alteredOptionShown: shown });
    const before = await signs(provider); await click(provider, 'accept'); await sleep(5000);
    step('provider then clicks sign-and-answer on it', { status: await status(provider), walletAskedToSign: (await signs(provider)) - before, answerProduced: (await get(provider, 'signal-out')).length > 0 }); }
  await click(provider, 'disconnect'); await sleep(500);
  { const j = JSON.parse(offer); j.session.jobId = String(BigInt(j.session.jobId) + 1n); await set(provider, 'signal-in', JSON.stringify(j)); await click(provider, 'review-invitation'); await sleep(2500);
    step('provider given an invitation for another job number', { status: await status(provider) }); }
  await provider.ev(`document.getElementById('status').textContent = ''`);
  await set(provider, 'signal-in', offer); await click(provider, 'review-invitation'); await waitStatus(provider, /Review the invitation menu|Buyer signature and job verified/i, 20000); await sleep(300);
  await provider.waitFor(`!document.getElementById('accept').disabled`, 20000).catch(async () => { throw new Error('provider could not review invitation: ' + await status(provider)); });
  const shownToProvider = await provider.ev(`[...document.querySelectorAll('#choice-list label')].map((l) => l.textContent)`);
  await click(provider, 'accept'); await provider.waitFor(`document.getElementById('signal-out').value.length > 100`, 45000).catch(async () => { throw new Error('no answer: ' + await status(provider)); });
  await set(buyer, 'signal-in', await get(provider, 'signal-out')); await click(buyer, 'accept');
  await Promise.all([buyer, provider].map((p) => p.waitFor(`!document.getElementById('choices').disabled`, 60000))).catch(async () => { throw new Error(`not authenticated: buyer "${await status(buyer)}" provider "${await status(provider)}"`); });
  step('session signed by both wallets and connected', { menuProviderGross: menu, choicesShownToProvider: shownToProvider });
  if (process.env.SWITCH_ACCOUNT === '1') {   // NEGATIVE: the buyer's wallet switches account while the session is open
    await buyer.ev(`window.__wallet.emit('accountsChanged', ['0x90F79bf6EB2c4f870365E785982E1f101E93b906'])`); await sleep(2500);
    step('buyer wallet switched account mid-session', { buyerStatus: await status(buyer), buyerChoicesEnabled: !(await get(buyer, 'choices', 'disabled')), buyerResult: await get(buyer, 'result', 'textContent') });
    await buyer.ev(`document.querySelectorAll('#choice-list input').forEach((x) => { x.checked = true; })`); await click(buyer, 'compute'); await sleep(2000);
    step('buyer then tried to lock choices anyway', { buyerStatus: await status(buyer) });
    await sleep(14000); step('provider side afterwards', { providerStatus: await status(provider), providerResult: await get(provider, 'result', 'textContent') });
    throw new Error('END');
  }
  const want = picks === 'all' ? [0, 1, 2, 3] : [1, 2, 3];
  for (const p of [buyer, provider]) await p.ev(`document.querySelectorAll('#choice-list input').forEach((x) => { x.checked = ${JSON.stringify(want)}.includes(Number(x.value)); })`);
  const tc = Date.now(); await click(buyer, 'compute'); await sleep(300); await click(provider, 'compute');
  await Promise.all([buyer, provider].map((p) => p.waitFor(`document.getElementById('result').textContent !== 'No private result yet.'`, 130000)));
  const [rb, rp] = [await get(buyer, 'result', 'textContent'), await get(provider, 'result', 'textContent')];
  step('private computation finished', { ms: Date.now() - tc, buyer: rb, provider: rp, same: rb === rp });
  if (!/Both accepted/.test(rb)) { step('no deal this draw: payment section hidden', { hidden: [await get(buyer, 'payment', 'hidden'), await get(provider, 'payment', 'hidden')] }); result = 'completed (no deal)'; }
  else {
    // --- payment: same work reference on both sides, provider claims first, then both approve, then settle
    for (const p of [buyer, provider]) { await set(p, 'work-reference', 'https://example.org/work/landing-page-v1'); await click(p, 'review-payment'); await p.waitFor(`!document.getElementById('consent').disabled`, 20000).catch(async () => { throw new Error('payment review failed: ' + await status(p)); }); }
    const [pb, pp] = [await get(buyer, 'payout', 'textContent'), await get(provider, 'payout', 'textContent')];
    const payout = JSON.parse(pb); step('both pages show the same payout', { identical: pb === pp, providerReceives: payout.providerReceives, buyerReceives: payout.buyerReceives, platformFee: payout.platformFee, evaluatorFee: payout.evaluatorFee });
    // buyer tries to approve BEFORE the provider's claim exists
    await buyer.ev(`document.getElementById('consent').checked = true`); await click(buyer, 'sign-payment'); await sleep(2500);
    step('buyer tried to approve before the provider claimed', { packetProduced: (await get(buyer, 'payment-out')).length > 0, status: await status(buyer) });
    const claimNeeded = !(await get(provider, 'claim', 'disabled'));
    if (claimNeeded) { await click(provider, 'claim'); step('provider submitted its claim', { tx: await confirm(provider, 'provider claim'), escrowAfterClaimOnly: (await snapshot()).escrow, providerAfterClaimOnly: (await snapshot()).provider }); }
    for (const [p, n] of [[provider, 'provider'], [buyer, 'buyer']]) {
      if (await get(p, 'consent', 'disabled')) { await click(p, 'review-payment'); await p.waitFor(`!document.getElementById('consent').disabled`, 20000).catch(async () => { throw new Error(n + ' could not re-review: ' + await status(p)); }); }
      await p.ev(`document.getElementById('consent').checked = true`); await click(p, 'sign-payment');
      await p.waitFor(`document.getElementById('payment-out').value.length > 50`, 30000).catch(async () => { throw new Error(n + ' approval not produced: ' + await status(p)); });
    }
    const [ab, ap] = [await get(buyer, 'payment-out'), await get(provider, 'payment-out')];
    await set(buyer, 'payment-in', ap); await click(buyer, 'verify-payment'); await set(provider, 'payment-in', ab); await click(provider, 'verify-payment');
    await buyer.waitFor(`!document.getElementById('settle').disabled`, 30000).catch(async () => { throw new Error('settle not enabled: ' + await status(buyer)); });
    step('both wallets signed the payment and each verified the other');
    await click(buyer, 'settle'); step('buyer sent the settlement', { tx: await confirm(buyer, 'settlement'), result: await get(buyer, 'result', 'textContent') });
    const after = await snapshot();
    step('token balances after', after);
    step('changes', { provider: +(after.provider - before.provider).toFixed(6), buyer: +(after.buyer - before.buyer).toFixed(6), treasury: +(after.treasury - before.treasury).toFixed(6), feeRecipient: +(after.feeRecipient - before.feeRecipient).toFixed(6), escrowLeft: after.escrow, adapterLeft: after.adapter });
    step('job as the buyer page now shows it', { job: (await get(buyer, 'job-details', 'textContent')).replace(/\s+/g, ' ').slice(0, 260) });
    result = 'completed (deal settled on the local chain)';
  }
} catch (e) { result = e.message === 'END' ? 'completed (negative checks)' : 'FAILED: ' + e.message; }
const reqs = async (p) => { const r = await p.ev('window.__wallet.requests').catch(() => []); const c = {}; for (const m of r) c[m] = (c[m] || 0) + 1; return c; };
console.log('wallet requests, buyer   :', JSON.stringify(await reqs(buyer)));
console.log('wallet requests, provider:', JSON.stringify(await reqs(provider)));
const errs = [...buyer.logs.map((l) => 'buyer ' + l), ...provider.logs.map((l) => 'provider ' + l)].filter((l) => /EXCEPTION|error/i.test(l));
if (errs.length) console.log('page errors:', errs.slice(0, 5));
console.log('RESULT', result);
A.close(); B.close();
