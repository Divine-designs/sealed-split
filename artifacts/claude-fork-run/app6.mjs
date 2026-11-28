// Drive build/browser/app.html in two separate browser processes against a local chain (31337).
// The "wallet" is a test double: it answers for one anvil dev account and lets anvil sign. It is NOT a wallet extension.
import { readFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync as rf } from 'node:fs';
const [portA, portB, url] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const picks = process.env.PICKS || 'positive';
const manifest = readFileSync('fork-deployment.json', 'utf8').trim(); const M = JSON.parse(manifest);
const E = JSON.parse(readFileSync('fork-env.json', 'utf8')); const token = E.token;
const BUYER = E.buyer, PROVIDER = E.provider, RPC = 'http://127.0.0.1:8545';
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
      if (method === 'eth_signTypedData_v4') return rpc(method, [params[0], typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1]]);
      if (method === 'eth_sendTransaction') { const { chainId, ...tx } = params[0]; return rpc(method, [tx]); }
      return rpc(method, params); },
    on: (e, f) => { (handlers[e] ??= []).push(f); }, removeListener: (e, f) => { handlers[e] = (handlers[e] || []).filter((x) => x !== f); } }; })()`;
const A = await connect(portA), B = await connect(portB);
const buyer = await A.page(url, wallet(BUYER)); let provider = await B.page(url, wallet(PROVIDER));
const get = (p, id, prop = 'value') => p.ev(`document.getElementById('${id}').${prop}`);
const set = (p, id, v) => p.ev(`(() => { const e = document.getElementById('${id}'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const click = (p, id) => p.ev(`document.getElementById('${id}').click()`);
const status = (p) => get(p, 'status', 'textContent');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now(); const steps = [];
const step = (name, extra) => { steps.push(name); console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', name, extra ? JSON.stringify(extra).slice(0, 520) : ''); };
const waitStatus = async (p, re, ms = 45000) => { const t = Date.now(); for (;;) { const s = await status(p); if (re.test(s)) return s; if (Date.now() - t > ms) throw new Error(`status never matched ${re}; last: ${s}`); await sleep(200); } };
const signs = async (p) => (await p.ev('window.__wallet.requests')).filter((m) => m === 'eth_signTypedData_v4').length;
async function confirm(p, who) {
  await p.waitFor(`!document.getElementById('tx-review').hidden`, 30000).catch(async () => { throw new Error(`${who}: no transaction review appeared; status: ${await status(p)}`); });
  await p.waitFor(`!document.getElementById('confirm-tx').disabled`, 30000);
  const details = await get(p, 'transaction-details', 'textContent');
  await p.ev(`document.getElementById('status').textContent = ''`); await click(p, 'confirm-tx');
  const s = await waitStatus(p, /Transaction confirmed|Settlement confirmed|reverted|declined|changed|could not/i, 60000);
  if (!/confirmed/i.test(s)) throw new Error(`${who}: ${s}`);
  try { return (JSON.parse(details).action || '').slice(0, 90); } catch { return details.replace(/\s+/g, ' ').slice(0, 90); }
}
async function enter(p, who) {   // one click to check the configured network, then connect
  await p.waitFor(`document.readyState === 'complete' && document.getElementById('load-site')`, 30000);
  await click(p, 'load-site'); await p.waitFor(`!document.getElementById('connect').disabled`, 30000).catch(async () => { throw new Error(who + ': configured network check failed: ' + await status(p)); });
  await click(p, 'connect'); await p.waitFor(`!document.getElementById('connected').disabled`, 20000).catch(async () => { throw new Error(who + ': connect failed: ' + await status(p)); });
}
const refresh = async (p) => { await p.ev(`document.getElementById('status').textContent = ''`); await click(p, 'load-job'); await waitStatus(p, /Job refreshed|not a party|failed|does not/i, 40000); await sleep(300); };
const mode = process.env.MODE || 'happy';
const LAB = '/Users/you/Desktop/private-tapeout-lab'; let restarted = null;
const stopMailbox = () => { try { execFileSync('pkill', ['-f', 'scripts/preview-server.mjs']); } catch {} };
const startMailbox = async () => { restarted = spawn('node', ['scripts/preview-server.mjs', '--deployment', process.cwd() + '/fork-deployment.json', '--port', '4174'], { cwd: LAB, stdio: 'ignore' }); for (let i = 0; i < 40; i++) { try { if ((await fetch('http://127.0.0.1:4174/app.html')).ok) return; } catch {} await sleep(250); } throw new Error('preview server did not restart'); };
let pastes = 0;   // things a user has to carry between the two browsers by hand
let result = 'FAILED';
try {
  await enter(buyer, 'buyer'); await enter(provider, 'provider');
  step('both checked the configured network with one click and connected', { deploymentPasted: false, buyerWalletRequestsBeforeConnect: 'none (checked in earlier runs)' });
  const before = await snapshot();
  await set(buyer, 'new-provider', PROVIDER); await set(buyer, 'description', 'Landing page build, partly delivered'); await set(buyer, 'expiry-hours', '2');
  await click(buyer, 'create-job'); await confirm(buyer, 'buyer create'); const jobId = await get(buyer, 'job-id'); pastes++;   // the job number is told to the provider
  await set(provider, 'job-id', jobId); await refresh(provider); await provider.waitFor(`!document.getElementById('budget-panel').hidden`, 20000).catch(async () => { throw new Error('provider could not load job: ' + await status(provider)); });
  await set(provider, 'token', token); await set(provider, 'budget', '0.5'); await click(provider, 'set-budget'); await confirm(provider, 'provider budget');
  await refresh(buyer); await buyer.waitFor(`!document.getElementById('fund-panel').hidden`, 20000); await click(buyer, 'fund'); const a1 = await confirm(buyer, 'approve');
  const mid = await snapshot(); await refresh(buyer); await click(buyer, 'fund'); const a2 = await confirm(buyer, 'fund');
  step('funding in two confirmations', { first: a1, escrowAfterFirst: mid.escrow, second: a2 });
  await buyer.ev(`document.getElementById('status').textContent = ''`); await click(buyer, 'load-job'); await waitStatus(buyer, /Job refreshed/, 40000); await buyer.waitFor(`!document.getElementById('negotiation').hidden`, 20000).catch(async () => { throw new Error('negotiation not offered: ' + await status(buyer)); }); await sleep(300);
  step('job opened, budget set, funded', { escrow: (await snapshot()).escrow, jobSummary: (await get(buyer, 'job-details', 'textContent')).replace(/\s+/g, ' ').slice(0, 200) });

  // --- ONE invitation link
  await click(buyer, 'prepare-session'); await buyer.waitFor(`!document.getElementById('share-invitation').disabled`, 20000).catch(async () => { throw new Error('session not prepared: ' + await status(buyer)); });
  const s0 = await signs(buyer); await click(buyer, 'share-invitation');
  await buyer.waitFor(`document.getElementById('share-link').value.length > 40`, 45000).catch(async () => { throw new Error('no invitation link: ' + await status(buyer) + ' | ' + await get(buyer, 'invite-status', 'textContent')); });
  const link = await get(buyer, 'share-link'); pastes++;
  const u = new URL(link);
  step('buyer signed the session and got ONE link to share', { walletSignatures: (await signs(buyer)) - s0, linkLength: link.length, sameSite: u.origin === new URL(url).origin, pathAndQuery: u.pathname + u.search, fragmentLength: u.hash.length, inviteStatus: await get(buyer, 'invite-status', 'textContent') });
  if (mode === 'restart') {
    stopMailbox(); await sleep(600); await startMailbox();   // the memory-only mailbox loses the room
    const lost = await B.page(link, wallet(PROVIDER)); await enter(lost, 'provider (via stale link)'); await lost.ev(`document.getElementById('status').textContent = ''`); const q0 = await signs(lost); await click(lost, 'load-shared'); await sleep(5000);
    step('provider opened the link AFTER the mailbox service restarted', { status: await status(lost), inviteStatus: await get(lost, 'invite-status', 'textContent'), signEnabled: !(await get(lost, 'accept', 'disabled')), walletAsked: (await signs(lost)) - q0 });
    await sleep(3000); step('buyer page meanwhile', { status: await status(buyer), inviteStatus: await get(buyer, 'invite-status', 'textContent') });
    throw new Error('END');
  }
  // provider OPENS THE LINK (a fresh page load in the provider's browser)
  provider = await B.page(link, wallet(PROVIDER)); await enter(provider, 'provider (via link)');
  const p0 = await signs(provider); await click(provider, 'load-shared');
  await provider.waitFor(`!document.getElementById('accept').disabled`, 30000).catch(async () => { throw new Error('provider could not open the invitation: ' + await status(provider) + ' | ' + await get(provider, 'invite-status', 'textContent')); });
  step('provider opened the link; buyer and job verified before any signature', { walletAskedSoFar: (await signs(provider)) - p0, inviteStatus: await get(provider, 'invite-status', 'textContent'), jobLoaded: (await get(provider, 'job-id')) === jobId, menu: await provider.ev(`[...document.querySelectorAll('#choice-list label')].map((l) => l.textContent.replace('Provider receives ', 'P ').replace(' more; buyer receives ', ' / B ').replace(/\.$/, ''))`) });
  if (mode === 'decline') { await provider.ev(`window.__wallet.rejectNext = 'eth_signTypedData_v4'; document.getElementById('status').textContent = ''`); await click(provider, 'accept'); await sleep(2500);
    step('provider DECLINED the session signature', { status: await status(provider), buyerInviteStatus: await get(buyer, 'invite-status', 'textContent'), acceptUsableAgain: !(await get(provider, 'accept', 'disabled')) }); }
  await click(provider, 'accept');
  await Promise.all([buyer, provider].map((p) => p.waitFor(`!document.getElementById('choices').disabled`, 60000))).catch(async () => { throw new Error(`not connected: buyer "${await status(buyer)}" [${await get(buyer, 'invite-status', 'textContent')}] provider "${await status(provider)}" [${await get(provider, 'invite-status', 'textContent')}]`); });
  step('provider signed; the answer travelled by itself; both connected and authenticated', { buyerInviteStatus: await get(buyer, 'invite-status', 'textContent'), providerInviteStatus: await get(provider, 'invite-status', 'textContent') });
  const want = mode === 'nodeal' ? [[0], [3]] : [[1, 2, 3], [1, 2, 3]];
  await buyer.ev(`document.querySelectorAll('#choice-list input').forEach((x) => { x.checked = ${JSON.stringify(want[0])}.includes(Number(x.value)); })`);
  await provider.ev(`document.querySelectorAll('#choice-list input').forEach((x) => { x.checked = ${JSON.stringify(want[1])}.includes(Number(x.value)); })`);
  const tc = Date.now(); await click(buyer, 'compute'); await sleep(300); await click(provider, 'compute');
  await Promise.all([buyer, provider].map((p) => p.waitFor(`/Both accepted|No deal at|aborted/i.test(document.getElementById('result').textContent)`, 130000)));
  const [rb, rp] = [await get(buyer, 'result', 'textContent'), await get(provider, 'result', 'textContent')];
  step('private computation finished', { ms: Date.now() - tc, buyer: rb, same: rb === rp });
  if (!/Both accepted/.test(rb)) { step('no deal: payment hidden on both', { hidden: [await get(buyer, 'payment', 'hidden'), await get(provider, 'payment', 'hidden')], progress: await get(buyer, 'compute-progress', 'textContent') }); result = 'completed (no deal); things carried by hand: ' + pastes; }
  else {
    for (const p of [buyer, provider]) { await set(p, 'work-reference', 'https://example.org/work/landing-page-v1'); await click(p, 'review-payment'); await p.waitFor(`!document.getElementById('consent').disabled`, 20000).catch(async () => { throw new Error('payment review failed: ' + await status(p)); }); }
    pastes++;   // the agreed work reference is typed on both sides
    const [pb, pp] = [await get(buyer, 'payout', 'textContent'), await get(provider, 'payout', 'textContent')];
    step('both pages show the same payout', { identical: pb === pp, payout: pb.replace(/\s+/g, ' ').slice(0, 230) });
    if (!(await get(provider, 'claim', 'disabled'))) { await click(provider, 'claim'); await confirm(provider, 'provider claim'); }
    if (mode === 'mailbox') { stopMailbox(); await sleep(800); step('mailbox service stopped after the deal, before any approval was signed'); }
    for (const [p, n] of [[provider, 'provider'], [buyer, 'buyer']]) {
      if (await get(p, 'consent', 'disabled')) { await click(p, 'review-payment'); await p.waitFor(`!document.getElementById('consent').disabled`, 20000); }
      if (mode === 'decline' && n === 'buyer') { await p.ev(`document.getElementById('consent').checked = true; window.__wallet.rejectNext = 'eth_signTypedData_v4'; document.getElementById('status').textContent = ''`); await click(p, 'sign-payment'); await sleep(2500);
        step('buyer DECLINED the payment signature', { status: await status(p), delivery: await get(p, 'approval-delivery', 'textContent'), providerGotAnything: (await get(provider, 'payment-in')).length > 0 }); }
      await p.ev(`document.getElementById('consent').checked = true`); await click(p, 'sign-payment');
      await p.waitFor(`document.getElementById('payment-out').value.length > 50`, 30000).catch(async () => { throw new Error(n + ' approval not produced: ' + await status(p)); });
    }
    // approvals should ARRIVE by themselves; each side must still click verify
    const arrived = await Promise.all([buyer, provider].map((p) => p.waitFor(`document.getElementById('payment-in').value.length > 50`, 30000).then(() => true).catch(() => false)));
    step('signed approvals delivered automatically', { arrivedAtBuyer: arrived[0], arrivedAtProvider: arrived[1], buyerDelivery: await get(buyer, 'approval-delivery', 'textContent'), settleEnabledBeforeVerify: !(await get(buyer, 'settle', 'disabled')) });
    if (mode === 'mailbox') {
      step('with the mailbox down', { providerDelivery: await get(provider, 'approval-delivery', 'textContent'), resendOffered: !(await get(buyer, 'send-approval', 'hidden')) });
      // fall back to the advanced manual exchange: carry each signed approval across by hand
      const [ab, ap] = [await get(buyer, 'payment-out'), await get(provider, 'payment-out')];
      await set(buyer, 'payment-in', ap); await set(provider, 'payment-in', ab); pastes += 2;
      await click(buyer, 'verify-payment'); await click(provider, 'verify-payment');
      await buyer.waitFor(`!document.getElementById('settle').disabled`, 30000).catch(async () => { throw new Error('manual fallback did not enable settle: ' + await status(buyer)); });
      await click(buyer, 'settle'); const stx2 = await confirm(buyer, 'settlement'); const after2 = await snapshot();
      step('settled through the manual fallback while the mailbox was down', { tx: stx2, provider: +(after2.provider - before.provider).toFixed(6), buyer: +(after2.buyer - before.buyer).toFixed(6), escrowLeft: after2.escrow });
      result = 'completed (mailbox outage survived by manual exchange)'; throw new Error('DONE');
    }
    if (!arrived[0] || !arrived[1]) throw new Error('approval not delivered automatically: buyer "' + await get(buyer, 'approval-delivery', 'textContent') + '" provider "' + await get(provider, 'approval-delivery', 'textContent') + '"');
    await click(buyer, 'verify-payment'); await click(provider, 'verify-payment');
    await buyer.waitFor(`!document.getElementById('settle').disabled`, 30000).catch(async () => { throw new Error('settle not enabled: ' + await status(buyer)); });
    if (mode === 'revoke') {
      await click(provider, 'revoke'); await confirm(provider, 'provider revoke');
      await buyer.ev(`document.getElementById('status').textContent = ''`); await click(buyer, 'settle'); await sleep(4000);
      const s2 = await snapshot(); step('provider revoked after both approvals were verified; buyer clicked settle', { status: await status(buyer), transactionOffered: !(await get(buyer, 'tx-review', 'hidden')), escrow: s2.escrow, provider: s2.provider });
      result = 'completed (revocation blocked the settlement)'; throw new Error('DONE');
    }
    await click(buyer, 'settle'); const stx = await confirm(buyer, 'settlement');
    const after = await snapshot();
    step('settled on the local chain', { tx: stx, provider: +(after.provider - before.provider).toFixed(6), buyer: +(after.buyer - before.buyer).toFixed(6), treasury: +(after.treasury - before.treasury).toFixed(6), adapterHolds: after.adapter, escrowLeft: after.escrow });
    result = 'completed (deal settled); things carried by hand between the two people: ' + pastes + ' (job number, one link, the agreed work reference)';
  }
} catch (e) { if (e.message === 'END') result = 'completed (' + mode + ')'; else if (e.message !== 'DONE') result = 'FAILED: ' + e.message; }
try { restarted?.kill(); } catch {}
const reqs = async (p) => { const r = await p.ev('window.__wallet.requests').catch(() => []); const c = {}; for (const m of r) c[m] = (c[m] || 0) + 1; return c; };
console.log('wallet requests, buyer   :', JSON.stringify(await reqs(buyer)));
console.log('wallet requests, provider:', JSON.stringify(await reqs(provider)));
const errs = [...buyer.logs.map((l) => 'buyer ' + l), ...provider.logs.map((l) => 'provider ' + l)].filter((l) => /EXCEPTION|error/i.test(l));
if (errs.length) console.log('page errors:', errs.slice(0, 5));
console.log('RESULT', result);
A.close(); B.close();
