// Drive build/browser/app.html in two separate browser processes against a local chain (31337).
// The "wallet" is a test double: it answers for one anvil dev account and lets anvil sign. It is NOT a wallet extension.
import { readFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
import { execFileSync } from 'node:child_process';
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

  const mode = process.env.MODE;   // 'approved' or 'idle'
  const signs = async (p) => (await p.ev('window.__wallet.requests')).filter((m) => m === 'eth_signTypedData_v4').length;
  // A job that expires in 330 seconds, created straight on the chain because the page only offers whole hours.
  const head0 = await rpc('eth_getBlockByNumber', ['latest', false]); const expiry = Number(BigInt(head0.timestamp)) + 330;
  execFileSync('cast', ['send', M.escrow, 'createJob(address,address,uint48,string,address,uint256)', PROVIDER, M.adapter, String(expiry), 'Short-lived test job', '0x0000000000000000000000000000000000000000', '0', '--from', BUYER, '--unlocked', '--rpc-url', RPC], { stdio: 'pipe' });
  const jobId = '1'; const left = () => expiry - Math.floor(Date.now() / 1000);
  step('job created on chain with a 330-second life', { secondsLeft: left() });
  await set(provider, 'job-id', jobId); await click(provider, 'load-job'); await provider.waitFor(`!document.getElementById('budget-panel').hidden`, 20000).catch(async () => { throw new Error('provider could not load job: ' + await status(provider)); });
  await set(provider, 'token', token); await set(provider, 'budget', '0.5'); await click(provider, 'set-budget'); await confirm(provider, 'provider budget');
  await set(buyer, 'job-id', jobId); await click(buyer, 'load-job'); await buyer.waitFor(`!document.getElementById('fund-panel').hidden`, 20000).catch(async () => { throw new Error('buyer sees no funding step: ' + await status(buyer)); });
  await click(buyer, 'fund'); await confirm(buyer, 'approve'); await click(buyer, 'load-job'); await sleep(800); await click(buyer, 'fund'); await confirm(buyer, 'fund');
  await click(buyer, 'load-job'); await buyer.waitFor(`!document.getElementById('negotiation').hidden`, 20000); await click(provider, 'load-job'); await provider.waitFor(`!document.getElementById('negotiation').hidden`, 20000);
  step('budget set and job funded', { secondsLeft: left(), escrow: (await snapshot()).escrow });

  await click(buyer, 'prepare-session'); await buyer.waitFor(`!document.getElementById('offer').disabled`, 20000);
  const shownExpiry = JSON.parse(await get(buyer, 'session-details', 'textContent')).expires;
  step('session prepared', { sessionExpiresShown: shownExpiry, jobExpires: new Date(expiry * 1000).toISOString() });
  if (mode === 'approved') {   // DECLINE the session signature first, on both sides
    let b0 = await signs(buyer); await buyer.ev(`window.__wallet.rejectNext = 'eth_signTypedData_v4'; document.getElementById('status').textContent = ''`); await click(buyer, 'offer'); await sleep(2500);
    step('buyer DECLINED the session signature', { status: await status(buyer), invitationProduced: (await get(buyer, 'signal-out')).length > 0, walletAsked: (await signs(buyer)) - b0, offerButtonUsableAgain: !(await get(buyer, 'offer', 'disabled')) });
  }
  if (await get(buyer, 'offer', 'disabled')) { await click(buyer, 'prepare-session'); await buyer.waitFor(`!document.getElementById('offer').disabled`, 20000).catch(async () => { throw new Error('could not prepare again after declining: ' + await status(buyer)); }); }
  await click(buyer, 'offer'); await sleep(1500);
  if (!(await get(buyer, 'retry-warning', 'hidden')) && (await get(buyer, 'signal-out')).length < 100) { step('note: a declined signature counted as a prior attempt on the buyer side', { history: await get(buyer, 'attempt-history', 'textContent') }); await buyer.ev(`document.getElementById('retry-consent').checked = true`); await click(buyer, 'offer'); }
  await buyer.waitFor(`document.getElementById('signal-out').value.length > 100`, 45000).catch(async () => { throw new Error('no invitation: ' + await status(buyer)); });
  await provider.ev(`document.getElementById('status').textContent = ''`);
  await set(provider, 'signal-in', await get(buyer, 'signal-out')); await click(provider, 'review-invitation'); await waitStatus(provider, /Buyer signature and job verified|Review the invitation menu/, 20000); await sleep(200);
  if (mode === 'approved') {
    let p0 = await signs(provider); await provider.ev(`window.__wallet.rejectNext = 'eth_signTypedData_v4'; document.getElementById('status').textContent = ''`); await click(provider, 'accept'); await sleep(2500);
    step('provider DECLINED the session signature', { status: await status(provider), answerProduced: (await get(provider, 'signal-out')).length > 0, walletAsked: (await signs(provider)) - p0, signButtonUsableAgain: !(await get(provider, 'accept', 'disabled')) });
    if (await get(provider, 'accept', 'disabled')) { await provider.ev(`document.getElementById('status').textContent = ''`); await click(provider, 'review-invitation'); await waitStatus(provider, /Buyer signature and job verified|\S/, 20000); await sleep(300); step('provider reviewed the invitation again', { status: await status(provider) }); }
  }
  await click(provider, 'accept'); await sleep(1500);
  if (!(await get(provider, 'retry-warning', 'hidden')) && (await get(provider, 'signal-out')).length < 100) { await provider.ev(`document.getElementById('retry-consent').checked = true`); await click(provider, 'accept'); }
  await provider.waitFor(`document.getElementById('signal-out').value.length > 100`, 45000).catch(async () => { throw new Error('no answer: ' + await status(provider)); });
  await set(buyer, 'signal-in', await get(provider, 'signal-out')); await click(buyer, 'accept');
  await Promise.all([buyer, provider].map((p) => p.waitFor(`!document.getElementById('choices').disabled`, 60000))).catch(async () => { throw new Error(`not authenticated: buyer "${await status(buyer)}" provider "${await status(provider)}"`); });
  step('session connected and authenticated', { secondsLeft: left() });
  const watch = async (until, pages) => { const trail = Object.fromEntries(pages.map(([n]) => [n, []])); while (left() > until) { for (const [n, p] of pages) { const s = (await status(p)).slice(0, 110) + ' | ' + (await get(p, 'connection-status', 'textContent')).slice(0, 40); const tr = trail[n]; if (!tr.length || tr[tr.length - 1][1] !== s) tr.push([left() + 's left', s]); } await sleep(1000); } return trail; };
  if (mode === 'idle') {
    const trail = await watch(-12, [['buyer', buyer], ['provider', provider]]);
    step('idle session watched through its deadline', trail);
    step('state after the deadline', { buyerChoicesEnabled: !(await get(buyer, 'choices', 'disabled')), providerChoicesEnabled: !(await get(provider, 'choices', 'disabled')), buyerResult: await get(buyer, 'result', 'textContent'), providerResult: await get(provider, 'result', 'textContent') });
    await buyer.ev(`document.querySelectorAll('#choice-list input').forEach((x) => { x.checked = true; }); document.getElementById('status').textContent = ''`); await click(buyer, 'compute'); await sleep(2000);
    step('buyer tried to lock choices after the deadline', { status: await status(buyer) });
    await buyer.ev(`document.getElementById('status').textContent = ''`); await click(buyer, 'load-job'); await sleep(2500);
    step('job reloaded after its expiry', { status: await status(buyer), negotiationOffered: !(await get(buyer, 'negotiation', 'hidden')), job: (await get(buyer, 'job-details', 'textContent')).replace(/\s+/g, ' ').slice(0, 110) });
    result = 'completed (idle session expiry)';
  } else {
    for (const p of [buyer, provider]) await p.ev(`document.querySelectorAll('#choice-list input').forEach((x) => { x.checked = [1, 2, 3].includes(Number(x.value)); })`);
    await click(buyer, 'compute'); await sleep(300); await click(provider, 'compute');
    await Promise.all([buyer, provider].map((p) => p.waitFor(`/Both accepted|No deal at|aborted/i.test(document.getElementById('result').textContent)`, 130000)));
    const rb = await get(buyer, 'result', 'textContent'); if (!/Both accepted/.test(rb)) throw new Error('no deal this draw (one time in four with these choices); rerun: ' + rb);
    for (const p of [buyer, provider]) { await set(p, 'work-reference', 'https://example.org/work/short-job'); await click(p, 'review-payment'); await p.waitFor(`!document.getElementById('consent').disabled`, 20000); }
    const payout = JSON.parse(await get(buyer, 'payout', 'textContent')); step('deal reached; payout reviewed', { providerReceives: payout.providerReceives, buyerReceives: payout.buyerReceives, paymentDeadline: payout.deadline, secondsLeft: left() });
    await click(provider, 'claim'); await confirm(provider, 'provider claim');
    if (await get(provider, 'consent', 'disabled')) { await click(provider, 'review-payment'); await provider.waitFor(`!document.getElementById('consent').disabled`, 20000); }
    // DECLINE the payment signature first
    const q0 = await signs(provider); await provider.ev(`document.getElementById('consent').checked = true; window.__wallet.rejectNext = 'eth_signTypedData_v4'; document.getElementById('status').textContent = ''`); await click(provider, 'sign-payment'); await sleep(2500);
    step('provider DECLINED the payment signature', { status: await status(provider), packetProduced: (await get(provider, 'payment-out')).length > 0, walletAsked: (await signs(provider)) - q0, consentStillTicked: await get(provider, 'consent', 'checked'), signButtonUsableAgain: !(await get(provider, 'sign-payment', 'disabled')) });
    for (const [p, n] of [[provider, 'provider'], [buyer, 'buyer']]) {
      if (await get(p, 'consent', 'disabled')) { await click(p, 'review-payment'); await p.waitFor(`!document.getElementById('consent').disabled`, 20000); }
      await p.ev(`document.getElementById('consent').checked = true`); await click(p, 'sign-payment');
      await p.waitFor(`document.getElementById('payment-out').value.length > 50`, 30000).catch(async () => { throw new Error(n + ' approval not produced: ' + await status(p)); });
    }
    const [ab, ap] = [await get(buyer, 'payment-out'), await get(provider, 'payment-out')];
    await set(buyer, 'payment-in', ap); await click(buyer, 'verify-payment'); await set(provider, 'payment-in', ab); await click(provider, 'verify-payment');
    await buyer.waitFor(`!document.getElementById('settle').disabled`, 30000);
    // prepare the settlement, read its calldata, and CANCEL it: nothing is sent before the deadline
    await click(buyer, 'settle'); await buyer.waitFor(`!document.getElementById('tx-review').hidden`, 30000); const settleTx = JSON.parse(await get(buyer, 'transaction-details', 'textContent')); await click(buyer, 'cancel-tx');
    const dry = await rpc('eth_call', [{ from: settleTx.from, to: settleTx.to, data: settleTx.calldata }, 'latest']).then(() => 'would succeed').catch((e) => 'would revert: ' + e.message.slice(0, 60));
    const pre = await snapshot(); step('both approvals signed and verified; settlement prepared then cancelled', { secondsLeft: left(), sameTransactionBeforeDeadline: dry, escrow: pre.escrow });
    const trail = await watch(-8, [['buyer', buyer]]); step('waited past the deadline', { buyerStatusTrail: trail.buyer.slice(-3) });
    await buyer.ev(`document.getElementById('status').textContent = ''`); await click(buyer, 'settle'); await sleep(4000);
    step('buyer clicked settle AFTER the deadline', { status: await status(buyer), transactionOffered: !(await get(buyer, 'tx-review', 'hidden')), settleButtonDisabled: await get(buyer, 'settle', 'disabled') });
    const late = await rpc('eth_call', [{ from: settleTx.from, to: settleTx.to, data: settleTx.calldata }, 'latest']).then(() => 'ACCEPTED (bad)').catch((e) => 'reverted: ' + e.message.slice(0, 70));
    const post = await snapshot(); step('the same signed settlement sent to the chain after the deadline', { chain: late, escrowBefore: pre.escrow, escrowAfter: post.escrow, provider: post.provider, buyer: post.buyer });
    // anyone can now return the escrow to the buyer once the job has expired
    const refund = (() => { try { execFileSync('cast', ['send', M.escrow, 'claimRefund(uint256)', '1', '--from', BUYER, '--unlocked', '--rpc-url', RPC], { stdio: 'pipe' }); return 'confirmed'; } catch (e) { return 'reverted: ' + String(e.stderr || e.message).replace(/\s+/g, ' ').slice(-110); } })();
    const fin = await snapshot(); step('escrow refund claim after expiry', { claimRefund: refund, escrow: fin.escrow, buyer: fin.buyer, provider: fin.provider });
    // RECOVERY: which routes return the buyer's escrow once the job has expired with the provider's claim still pending?
    const gross = String(Math.round((parseFloat(payout.providerReceives) + parseFloat(payout.platformFee) + parseFloat(payout.evaluatorFee)) * 1e6));
    const DEPLOYER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', ZERO32 = '0x' + '00'.repeat(32);
    const tx = (from, to, sig, ...args) => { try { execFileSync('cast', ['send', to, sig, ...args, '--from', from, '--unlocked', '--rpc-url', RPC], { stdio: 'pipe' }); return 'confirmed'; } catch (e) { const m = String(e.stderr || e.message).replace(/\s+/g, ' '); return 'reverted' + (/: ([A-Za-z]+)\s*$/.exec(m.trim()) ? ' (' + /: ([A-Za-z]+)\s*$/.exec(m.trim())[1] + ')' : ': ' + m.slice(-80)); } };
    const snap = await rpc('evm_snapshot', []);
    const a1 = tx(BUYER, M.escrow, 'rejectClaim(uint256,uint256,bytes32,bytes32,bytes)', '1', gross, payout.workHash, ZERO32, '0x'), a2 = tx(BUYER, M.escrow, 'claimRefund(uint256)', '1'); const s1 = await snapshot();
    step('route 1: BUYER rejects the pending claim on the escrow, then claims the refund', { rejectClaim: a1, claimRefund: a2, buyer: s1.buyer, provider: s1.provider, escrow: s1.escrow });
    await rpc('evm_revert', [snap]); const snapB = await rpc('evm_snapshot', []);
    const b1 = tx(PROVIDER, M.escrow, 'rejectClaim(uint256,uint256,bytes32,bytes32,bytes)', '1', gross, payout.workHash, ZERO32, '0x'), b2 = tx(PROVIDER, M.escrow, 'claimRefund(uint256)', '1'); const s2 = await snapshot();
    step('route 2: PROVIDER withdraws its own claim, then anyone claims the refund', { rejectClaim: b1, claimRefund: b2, buyer: s2.buyer, provider: s2.provider, escrow: s2.escrow });
    await rpc('evm_revert', [snapB]); const snapC = await rpc('evm_snapshot', []);
    const c1 = tx(DEPLOYER, M.adapter, 'decideFallback(uint256,bool,bytes32)', '1', 'false', ZERO32); const s3 = await snapshot();
    step('route 3: the FALLBACK evaluator decides a refund through the adapter', { decideFallback: c1, buyer: s3.buyer, provider: s3.provider, escrow: s3.escrow });
    await rpc('evm_revert', [snapC]);
    const d1 = tx(PROVIDER, M.escrow, 'claimRefund(uint256)', '1'); step('route 4: nobody acts on the claim; a third party just claims the refund', { claimRefund: d1, escrowStill: (await snapshot()).escrow });
    await buyer.ev(`document.getElementById('status').textContent = ''`); await click(buyer, 'load-job'); await sleep(2500);
    step('what the buyer page offers at this point', { status: await status(buyer), job: (await get(buyer, 'job-details', 'textContent')).replace(/\s+/g, ' ').slice(0, 70), buttonsPresent: await buyer.ev(`['revoke','fund','settle','claim'].filter((i) => { const e = document.getElementById(i); return e && !e.disabled && e.offsetParent !== null; })`), anyRefundControl: await buyer.ev(`[...document.querySelectorAll('button')].some((b) => /refund/i.test(b.textContent))`) });
    result = 'completed (declined signatures; approvals expired unused; recovery routes checked)';
  }
} catch (e) { result = 'FAILED: ' + e.message; }
const reqs = async (p) => { const r = await p.ev('window.__wallet.requests').catch(() => []); const c = {}; for (const m of r) c[m] = (c[m] || 0) + 1; return c; };
console.log('wallet requests, buyer   :', JSON.stringify(await reqs(buyer)));
console.log('wallet requests, provider:', JSON.stringify(await reqs(provider)));
const errs = [...buyer.logs.map((l) => 'buyer ' + l), ...provider.logs.map((l) => 'provider ' + l)].filter((l) => /EXCEPTION|error/i.test(l));
if (errs.length) console.log('page errors:', errs.slice(0, 5));
console.log('RESULT', result);
A.close(); B.close();
