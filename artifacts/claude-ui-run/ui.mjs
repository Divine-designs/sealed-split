// Walk the redesigned app the way two people would: every click must land on a control that is
// actually on screen (rendered, enabled, inside the viewport after scrolling). Screenshots at each state.
// The "wallet" is a test double backed by anvil dev accounts. It is NOT a wallet extension.
import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
const [portA, portB, url] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const mode = process.env.MODE || 'deal';
const W = Number(process.env.VW || 1440), H = Number(process.env.VH || 900), tag = process.env.TAG || mode;
const log = readFileSync('deploy.log', 'utf8');
const M = JSON.parse(log.split('\n').map((l) => l.trim()).find((l) => l.startsWith('{"adapter"')));
const token = /Local DEMO token:\s*(0x[0-9a-fA-F]{40})/.exec(log)[1];
const BUYER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', PROVIDER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC', RPC = 'http://127.0.0.1:8545';
let rid = 0;
const rpc = async (method, params) => { const j = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rid, method, params }) })).json(); if (j.error) throw new Error(j.error.message); return j.result; };
const pad = (a) => a.toLowerCase().replace('0x', '').padStart(64, '0');
const bal = async (who) => Number(BigInt(await rpc('eth_call', [{ to: token, data: '0x70a08231' + pad(who) }, 'latest']))) / 1e6;
const snapshot = async () => ({ buyer: await bal(BUYER), provider: await bal(PROVIDER), escrow: await bal(M.escrow) });
const wallet = (account) => `(() => { const ACCOUNT = '${account}', RPC = '${RPC}'; const handlers = {}; const W = window.__wallet = { requests: [], rejectNext: null }; let id = 0;
  const rpc = async (method, params) => { const j = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })).json(); if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; throw e; } return j.result; };
  window.ethereum = { isTestDouble: true, request: async ({ method, params = [] }) => { W.requests.push(method);
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [ACCOUNT];
      if (method === 'eth_chainId') return '0x7a69';
      if (method === 'eth_signTypedData_v4') return rpc(method, [params[0], typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1]]);
      if (method === 'eth_sendTransaction') { const { chainId, ...tx } = params[0]; return rpc(method, [tx]); }
      return rpc(method, params); },
    on: (e, f) => { (handlers[e] ??= []).push(f); }, removeListener: (e, f) => { handlers[e] = (handlers[e] || []).filter((x) => x !== f); } }; })()`;
const A = await connect(portA), B = await connect(portB);
const open = async (conn, where, account) => { const p = await conn.page(where, wallet(account)); p.conn = conn;
  await conn.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < 700 }, p.sessionId); return p; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (p, id, prop = 'value') => p.ev(`document.getElementById('${id}').${prop}`);
const status = (p) => get(p, 'status', 'textContent');
const t0 = Date.now(); let n = 0; const problems = [];
const step = (name, extra) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', name, extra ? JSON.stringify(extra).slice(0, 600) : '');
async function shot(p, who, name) {
  await sleep(700);
  const { data } = await p.conn.send('Page.captureScreenshot', { format: 'png' }, p.sessionId);
  const file = `shots/${tag}-${String(++n).padStart(2, '0')}-${who}-${name}.png`; writeFileSync(file, Buffer.from(data, 'base64')); return file;
}
// What a person could act on: rendered, not disabled, and not covered when scrolled into view.
const seen = (id) => `(() => { const e = document.getElementById('${id}'); if (!e) return 'missing'; const r = e.getBoundingClientRect(), s = getComputedStyle(e);
  if (!r.width || !r.height || s.visibility === 'hidden' || s.display === 'none') return 'not shown';
  if (e.disabled || e.closest('fieldset:disabled')) return 'disabled';
  e.scrollIntoView({ block: 'center' }); const q = e.getBoundingClientRect(), top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
  if (!top || !(top === e || e.contains(top) || top.contains(e) || top.closest('label')?.contains(e))) return 'covered by ' + (top?.id || top?.className || top?.tagName);
  return 'ok'; })()`;
async function vclick(p, who, id, ms = 30000) {
  const t = Date.now(); let last;
  for (;;) { last = await p.ev(seen(id)); const busy = await p.ev(`document.body.getAttribute('aria-busy') === 'true'`); if (last === 'ok' && !busy) break;
    if (Date.now() - t > ms) throw new Error(`${who}: cannot use #${id} (${last}); title "${await p.ev(`[...document.querySelectorAll('.step h1')].find((h) => h.offsetParent)?.textContent`)}"; status: ${await status(p)}`); await sleep(200); }
  await p.ev(`document.getElementById('${id}').click()`);
}
async function type(p, who, id, v) {
  let s; for (let i = 0; i < 40; i++) { s = await p.ev(seen(id)); if (s === 'ok') break; await sleep(150); } if (s !== 'ok') throw new Error(`${who}: cannot type in #${id} (${s})`);
  await p.ev(`(() => { const e = document.getElementById('${id}'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}
const title = (p) => p.ev(`[...document.querySelectorAll('.step h1')].find((h) => h.offsetParent)?.textContent`);
const expectTitle = async (p, who, re, ms = 30000) => { const t = Date.now(); for (;;) { const x = await title(p); if (re.test(x || '')) return x; if (Date.now() - t > ms) { problems.push(`${who}: expected a heading like ${re}, saw "${x}" (status: ${await status(p)})`); return x; } await sleep(200); } };
async function confirm(p, who) {
  await vclick(p, who, 'confirm-tx', 40000);
  const t = Date.now(); for (;;) { const s = await status(p); if (/Transaction confirmed|Settlement confirmed/i.test(s)) break; if (/reverted|declined|changed|could not/i.test(s)) throw new Error(`${who}: ${s}`); if (Date.now() - t > 60000) throw new Error(`${who}: no confirmation; ${s}`); await sleep(200); }
}
// Connect unless the page has already restored the wallet this browser used before.
async function enter(p, who) {
  const t = Date.now();
  for (;;) { if (await p.ev(`!document.getElementById('connected').disabled`)) return 'restored'; if ((await p.ev(seen('connect'))) === 'ok' && !(await p.ev(`document.body.getAttribute('aria-busy') === 'true'`)) && Date.now() - t > 2500) break; if (Date.now() - t > 40000) throw new Error(who + ': neither connected nor able to connect: ' + await status(p)); await sleep(200); }
  await p.ev(`document.getElementById('connect').click()`); await p.waitFor(`!document.getElementById('connected').disabled`, 20000).catch(async () => { throw new Error(who + ': connect failed: ' + await status(p)); }); return 'clicked';
}
let result = 'FAILED';
let buyer = await open(A, url, BUYER), provider = await open(B, url, PROVIDER);
try {
  // 1 connect: the network check runs by itself
  await expectTitle(buyer, 'buyer', /^Settle a job that is in dispute/);
  await shot(buyer, 'buyer', 'connect');
  step('wallets', { buyer: await enter(buyer, 'buyer'), provider: await enter(provider, 'provider') });
  await expectTitle(buyer, 'buyer', /^Which job/); await shot(buyer, 'buyer', 'job-choose');
  const before = await snapshot();
  // 2 job: buyer opens it
  await type(buyer, 'buyer', 'new-provider', PROVIDER); await type(buyer, 'buyer', 'description', 'Landing page build, partly delivered'); await type(buyer, 'buyer', 'expiry-hours', '2');
  await vclick(buyer, 'buyer', 'create-job'); await buyer.waitFor(`!document.getElementById('tx-review').hidden`, 30000); await shot(buyer, 'buyer', 'job-confirm-tx');
  await confirm(buyer, 'buyer create');
  await expectTitle(buyer, 'buyer', /^Send the provider this job number/); const jobId = await get(buyer, 'job-id'); await shot(buyer, 'buyer', 'job-waiting-for-price');
  // provider joins by number and names the price
  await provider.ev(`document.querySelector('input[name="v-jobmode"][value="join"]').click()`);
  await type(provider, 'provider', 'job-id', jobId); await vclick(provider, 'provider', 'load-job');
  await expectTitle(provider, 'provider', /^Name the price/); await type(provider, 'provider', 'budget', '0.5'); await type(provider, 'provider', 'token', token);
  await shot(provider, 'provider', 'job-name-price');
  await vclick(provider, 'provider', 'set-budget'); await confirm(provider, 'provider price');
  await expectTitle(provider, 'provider', /^Waiting for the buyer to fund/); await shot(provider, 'provider', 'job-waiting-for-funds');
  // buyer's page notices by itself (10 s poll) or on "Check again"
  if (!/^Put the payment/.test(await title(buyer))) await vclick(buyer, 'buyer', 'v-refresh').catch(() => {});   // the page also polls every 10 s
  await expectTitle(buyer, 'buyer', /^Put the payment in escrow/); await shot(buyer, 'buyer', 'job-fund');
  await vclick(buyer, 'buyer', 'fund'); await confirm(buyer, 'buyer allow'); await vclick(buyer, 'buyer', 'fund'); await confirm(buyer, 'buyer fund');
  if (mode === 'expiry') {   // the deadline passes on a funded job: the buyer must be able to take the money back from the screen shown
    await expectTitle(buyer, 'buyer', /^Put four splits/);
    await rpc('evm_increaseTime', [7500]); await rpc('evm_mine', []);
    for (const p of [buyer, provider]) await p.ev(`(() => { const real = Date.now.bind(Date); Date.now = () => real() + 7500000; })()`);
    await expectTitle(buyer, 'buyer', /^The job deadline has passed/, 15000); await shot(buyer, 'buyer', 'expired');
    const funded = await snapshot();
    await vclick(buyer, 'buyer', 'recover-refund'); await buyer.waitFor(`!document.getElementById('tx-review').hidden`, 30000).catch(async () => { throw new Error('no refund offered: ' + await status(buyer)); });
    await shot(buyer, 'buyer', 'expired-refund-tx'); const what = await get(buyer, 'v-tx-action', 'textContent');
    await confirm(buyer, 'refund'); await expectTitle(buyer, 'buyer', /^This job is closed/, 20000); await shot(buyer, 'buyer', 'expired-refunded');
    const after = await snapshot();
    step('expired job refunded from the new screen', { asked: what, escrowBefore: funded.escrow, escrowAfter: after.escrow, buyerNet: +(after.buyer - before.buyer).toFixed(6), providerScreen: await title(provider) });
    if (after.escrow !== 0 || Math.abs(after.buyer - before.buyer) > 1e-9) problems.push('refund did not return the escrow');
    throw new Error('END');
  }
  // 3 agree: buyer puts splits on the table
  await expectTitle(buyer, 'buyer', /^Put four splits/); await shot(buyer, 'buyer', 'splits-setup');
  await vclick(buyer, 'buyer', 'prepare-session'); await expectTitle(buyer, 'buyer', /^Check the splits/); await shot(buyer, 'buyer', 'splits-review');
  await vclick(buyer, 'buyer', 'share-invitation'); await buyer.waitFor(`document.getElementById('share-link').value.length > 40`, 45000).catch(async () => { throw new Error('no link: ' + await status(buyer)); });
  await expectTitle(buyer, 'buyer', /^Send this link/); await shot(buyer, 'buyer', 'invite-link');
  const link = await get(buyer, 'share-link');
  // provider opens the link in a fresh page
  provider = await open(B, link, PROVIDER); await shot(provider, 'provider', 'link-opened');
  step('provider opened the link', { wallet: await enter(provider, 'provider (link)') }); await expectTitle(provider, 'provider', /^You are invited/); await shot(provider, 'provider', 'invited');
  await vclick(provider, 'provider', 'accept');
  await Promise.all([buyer, provider].map((p) => p.waitFor(`!document.getElementById('choices').disabled`, 60000))).catch(async () => { throw new Error(`not connected: buyer "${await status(buyer)}" provider "${await status(provider)}"`); });
  await expectTitle(buyer, 'buyer', /^Tick every split/); await expectTitle(provider, 'provider', /^Tick every split/);
  const want = mode === 'nodeal' ? [[0], [3]] : [[1, 2, 3], [1, 2, 3]];
  const tick = (p, list) => p.ev(`[...document.querySelectorAll('#choice-list label')].forEach((l, i) => { if (${JSON.stringify(list)}.includes(i)) l.click(); })`);
  await tick(buyer, want[0]); await tick(provider, want[1]);
  const ticked = await buyer.ev(`[...document.querySelectorAll('#choice-list input')].map((x) => x.checked)`);
  if (JSON.stringify(ticked.map((x, i) => (x ? i : -1)).filter((i) => i >= 0)) !== JSON.stringify(want[0])) problems.push('buyer: clicking the rows did not tick them: ' + JSON.stringify(ticked));
  await shot(buyer, 'buyer', 'tick'); await shot(provider, 'provider', 'tick');
  await vclick(buyer, 'buyer', 'compute'); await expectTitle(buyer, 'buyer', /^Your ticks are locked/, 5000); await shot(buyer, 'buyer', 'locked');
  await vclick(provider, 'provider', 'compute');
  await Promise.all([buyer, provider].map((p) => p.waitFor(`/Both accepted|No deal at|aborted/i.test(document.getElementById('result').textContent)`, 130000)));
  const rb = await get(buyer, 'result', 'textContent');
  await expectTitle(buyer, 'buyer', /^The draw is done/); await sleep(900); await shot(buyer, 'buyer', 'result'); await shot(provider, 'provider', 'result');
  step('draw finished', { result: rb, outcome: await get(buyer, 'v-outcome-title', 'textContent'), body: await get(buyer, 'v-outcome-body', 'textContent'), split: await buyer.ev(`document.getElementById('result').getAttribute('data-split')`) });
  if (!/Both accepted/.test(rb)) {
    if (await buyer.ev(seen('v-to-pay')) === 'ok') problems.push('no deal, but the payment button is offered');
    result = 'completed (no deal)';
    if (mode === 'nodeal') {   // a second attempt must show the warning and need the tick before any signature
      await vclick(buyer, 'buyer', 'disconnect'); await expectTitle(buyer, 'buyer', /^Put four splits/);
      await vclick(buyer, 'buyer', 'prepare-session'); await expectTitle(buyer, 'buyer', /^Check the splits/);
      const before = (await buyer.ev('window.__wallet.requests')).filter((m) => m === 'eth_signTypedData_v4').length;
      await vclick(buyer, 'buyer', 'share-invitation'); await buyer.waitFor(`!document.getElementById('retry-warning').hidden`, 15000).catch(() => problems.push('retry warning never appeared'));
      await sleep(600); const asked = (await buyer.ev('window.__wallet.requests')).filter((m) => m === 'eth_signTypedData_v4').length - before;
      if (asked) problems.push('wallet was asked to sign before the retry warning was ticked');
      const vis = await buyer.ev(seen('retry-consent')); if (vis !== 'ok') problems.push('retry tick box is not usable: ' + vis);
      await shot(buyer, 'buyer', 'retry-warning');
      await buyer.ev(`document.getElementById('retry-consent').closest('label').click()`); await vclick(buyer, 'buyer', 'share-invitation');
      await buyer.waitFor(`document.getElementById('share-link').value.length > 40`, 45000).catch(async () => problems.push('no second link: ' + await status(buyer)));
      await expectTitle(buyer, 'buyer', /^Send this link/); step('second attempt', { history: await get(buyer, 'attempt-history', 'textContent'), signaturesBeforeTick: asked });
      result = 'completed (no deal, then a second attempt behind the warning)';
    }
  } else {
    // 4 pay
    for (const [p, who] of [[buyer, 'buyer'], [provider, 'provider']]) { await vclick(p, who, 'v-to-pay'); await expectTitle(p, who, /^Approve the exact payment/); }
    await shot(buyer, 'buyer', 'pay-reference');
    for (const [p, who] of [[buyer, 'buyer'], [provider, 'provider']]) { await type(p, who, 'work-reference', 'https://example.org/work/landing-page-v1'); await vclick(p, who, 'review-payment'); await p.waitFor(`!document.getElementById('consent').disabled`, 20000).catch(async () => { throw new Error(who + ' payment review failed: ' + await status(p)); }); }
    await shot(provider, 'provider', 'pay-receipt');
    if (await provider.ev(seen('claim')) === 'ok') { await vclick(provider, 'provider', 'claim'); await confirm(provider, 'provider claim'); await shot(provider, 'provider', 'pay-claimed'); }
    for (const [p, who] of [[provider, 'provider'], [buyer, 'buyer']]) {
      await p.ev(`document.getElementById('consent').closest('label').click()`);
      if (!(await get(p, 'consent', 'checked'))) problems.push(who + ': clicking the approval row did not tick it');
      await vclick(p, who, 'sign-payment');
      await p.waitFor(`document.getElementById('payment-out').value.length > 50`, 30000).catch(async () => { throw new Error(who + ' approval not produced: ' + await status(p)); });
    }
    await Promise.all([buyer, provider].map((p) => p.waitFor(`document.getElementById('payment-in').value.length > 50`, 30000)));
    await shot(buyer, 'buyer', 'pay-approvals-arrived');
    await vclick(buyer, 'buyer', 'verify-payment'); await vclick(provider, 'provider', 'verify-payment');
    await buyer.waitFor(`!document.getElementById('settle').disabled`, 30000).catch(async () => { throw new Error('settle not enabled: ' + await status(buyer)); });
    await shot(buyer, 'buyer', 'pay-ready');
    await vclick(buyer, 'buyer', 'settle'); await buyer.waitFor(`!document.getElementById('tx-review').hidden`, 30000); await shot(buyer, 'buyer', 'pay-confirm-tx');
    await confirm(buyer, 'settlement');
    await expectTitle(buyer, 'buyer', /^Paid\./); await shot(buyer, 'buyer', 'paid');
    // the provider did not press Pay: its page must still be able to find out
    await provider.waitFor(`/^Session aborted/.test(document.getElementById('status').textContent)`, 20000).catch(() => problems.push('provider: no sign that the buyer left'));
    await shot(provider, 'provider', 'other-side-left');
    await vclick(provider, 'provider', 'v-check-paid'); await expectTitle(provider, 'provider', /^Paid\./); await shot(provider, 'provider', 'paid');
    const after = await snapshot();
    step('settled on the local chain', { provider: +(after.provider - before.provider).toFixed(6), buyer: +(after.buyer - before.buyer).toFixed(6), escrowLeft: after.escrow, providerHeading: await title(provider) });
    result = 'completed (deal settled)';
  }
} catch (e) { if (e.message === 'END') result = 'completed (' + mode + ')'; else { result = 'FAILED: ' + e.message; try { await shot(buyer, 'buyer', 'FAILED'); await shot(provider, 'provider', 'FAILED'); } catch {} } }
const errs = [...buyer.logs.map((l) => 'buyer ' + l), ...provider.logs.map((l) => 'provider ' + l)].filter((l) => /EXCEPTION|error/i.test(l));
if (errs.length) console.log('page errors:', errs.slice(0, 8));
if (problems.length) console.log('PROBLEMS:\n - ' + problems.join('\n - '));
console.log('RESULT', result, '| screenshots:', n);
A.close(); B.close();
