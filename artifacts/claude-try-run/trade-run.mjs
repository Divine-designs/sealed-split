// Two browsers with test wallets on a local chain: put four prices on the table, tick in private,
// draw one, and if both ticked it swap two tokens in one transaction.
import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
const base = process.argv[2], A = await connect(9333), B = await connect(9334), RPC = process.env.RPC ?? 'http://127.0.0.1:8545', E = process.env;
const log = readFileSync('deploy.log', 'utf8'); const M = JSON.parse(readFileSync('local-deployment.json', 'utf8'));
const PAY = E.PAY_TOKEN ?? /Local DEMO token:\s*(0x[0-9a-fA-F]{40})/.exec(log)[1], SELL = E.SELL_TOKEN ?? /Second local token:\s*(0x[0-9a-fA-F]{40})/.exec(log)[1];
const CHAIN = E.CHAIN_HEX ?? '0x7a69', AMT = E.SELL_AMT ?? '0.5', PRICES = (E.PRICES ?? '0.10,0.20,0.30,0.40').split(','), DEC = { [SELL]: Number(E.SELL_DEC ?? 6), [PAY]: 6 };
const BUYER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', SELLER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const problems = []; let n = 0, rid = 0;
const rpc = async (method, params) => { const j = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rid, method, params }) })).json(); if (j.error) throw new Error(j.error.message); return j.result; };
const bal = async (token, who) => Number(BigInt(await rpc('eth_call', [{ to: token, data: '0x70a08231' + who.toLowerCase().slice(2).padStart(64, '0') }, 'latest']))) / 10 ** DEC[token];
const snap = async () => ({ sellerSell: await bal(SELL, SELLER), sellerPay: await bal(PAY, SELLER), buyerSell: await bal(SELL, BUYER), buyerPay: await bal(PAY, BUYER), swapHolds: (await bal(SELL, M.swap)) + (await bal(PAY, M.swap)) });
const wallet = (account) => `(() => { const W = window.__wallet = { requests: [] }; let id = 0;
  const rpc = async (method, params) => { const j = await (await fetch('${RPC}', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })).json(); if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; throw e; } return j.result; };
  window.ethereum = { request: async ({ method, params = [] }) => { W.requests.push(method);
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return ['${account}'];
    if (method === 'eth_chainId') return '${CHAIN}';
    if (method === 'eth_signTypedData_v4') return rpc(method, [params[0], typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1]]);
    return rpc(method, params); }, on() {}, removeListener() {} }; })()`;
const open = async (conn, url, account) => { const p = await conn.page(url, wallet(account)); p.conn = conn; await conn.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, p.sessionId); await p.waitFor(`document.readyState === 'complete' && document.body.dataset.stage`); return p; };
const shot = async (p, name) => { await sleep(500); const { data } = await p.conn.send('Page.captureScreenshot', { format: 'png' }, p.sessionId); writeFileSync(`shots/trade-${String(++n).padStart(2, '0')}-${name}.png`, Buffer.from(data, 'base64')); };
const seen = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'missing'; const r = e.getBoundingClientRect(); if (!r.width || !r.height) return 'not shown'; if (e.disabled) return 'disabled'; e.scrollIntoView({ block: 'center' }); return 'ok'; })()`;
const st = (p) => p.ev(`document.getElementById('status').textContent`);
const click = async (p, sel, ms = 30000) => { const t = Date.now(); for (;;) { const s = await p.ev(seen(sel)); const busy = await p.ev(`document.body.getAttribute('aria-busy') === 'true'`); if (s === 'ok' && !busy) break; if (Date.now() - t > ms) throw new Error(`cannot use ${sel}: ${s} ("${await p.ev(`document.querySelector(${JSON.stringify(sel)})?.textContent`)}"); status: ${await st(p)}`); await sleep(150); } await p.ev(`document.querySelector(${JSON.stringify(sel)}).click()`); };
const type = (p, sel, v) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const stageIs = (p, s, ms = 60000) => p.waitFor(`document.body.dataset.stage === '${s}'`, ms).catch(async () => { throw new Error(`never reached "${s}"; status: ${await st(p)}`); });
const text = (p, id) => p.ev(`document.getElementById('${id}').textContent`);
const next = (p, want, ms = 40000) => p.waitFor(`document.getElementById('swap-go').dataset.next === '${want}' && document.body.getAttribute('aria-busy') !== 'true'`, ms).catch(async () => { throw new Error(`button never became "${want}"; it is "${await p.ev(`document.getElementById('swap-go').dataset.next`)}"; status: ${await st(p)}; note: ${await text(p, 'swap-note')}`); });
const asked = async (p) => (await p.ev('window.__wallet.requests')).filter((m) => !/^eth_(chainId|accounts)$/.test(m));
let first = true;
const ready = async (p) => { await p.waitFor(`['wrap', 'allow'].includes(document.getElementById('swap-go').dataset.next) && document.body.getAttribute('aria-busy') !== 'true'`, 40000).catch(async () => { throw new Error('neither wrap nor allow offered: ' + await p.ev(`document.getElementById('swap-go').dataset.next`) + ' | ' + await st(p)); });
  if (await p.ev(`document.getElementById('swap-go').dataset.next`) === 'wrap') { console.log('wrap offered:', await text(p, 'swap-go'), '|', await text(p, 'swap-note')); await shot(p, 'wrap'); await click(p, '#swap-go'); await next(p, 'allow', 60000); } };
async function toDeal() {
  let result, host, guest;
  for (let attempt = 1; attempt <= 8; attempt++) {
    host = await open(A, base + 'trade.html', SELLER);
    if (first) await shot(host, 'terms');
    await type(host, '#sell-amount', AMT); await type(host, '#sell-token', SELL); await type(host, '#pay-token', PAY);
    for (const [i, v] of PRICES.entries()) await type(host, '#price-' + i, v);
    await click(host, '#next'); await stageIs(host, 'tick');
    await host.ev(`[...document.querySelectorAll('#ticks-a label')].forEach((l, i) => { if ([1, 2, 3].includes(i)) l.click(); })`); if (first) await shot(host, 'tick');
    await click(host, '#go'); await stageIs(host, 'share'); const link = await host.ev(`document.getElementById('share-link').value`);
    guest = await open(B, link, BUYER); await guest.waitFor(`!document.getElementById('join-go').hidden`, 30000).catch(async () => { throw new Error('guest could not open the link: ' + await st(guest)); });
    if (first) { await shot(guest, 'join'); console.log('guest sees:', await text(guest, 'j-title'), '|', (await guest.ev(`document.getElementById('j-sum').innerText`)).replace(/\s+/g, ' '));
      const warn = await guest.ev(`document.getElementById('j-warn').hidden ? '' : document.getElementById('j-warn').textContent`); console.log('guest warning:', warn);
      if (E.KNOWN ? warn !== '' : !warn.includes(SELL) || !warn.includes(PAY)) problems.push(E.KNOWN ? 'known tokens were flagged as unknown' : 'unknown tokens are not flagged with their full addresses'); }
    await guest.ev(`[...document.querySelectorAll('#ticks-b label')].forEach((l, i) => { if ([0, 1, 2].includes(i)) l.click(); })`);
    await click(guest, '#join-go'); await Promise.all([stageIs(host, 'result', 200000), stageIs(guest, 'result', 200000)]);
    result = [await text(host, 'result-title'), await text(guest, 'result-title')];
    console.log(`draw ${attempt}:`, result[0], '| wallet asked so far:', JSON.stringify([await asked(host), await asked(guest)]));
    if (result[0] !== result[1]) problems.push('the two pages show different results');
    if (/^You both accepted/.test(result[0])) break;
    if (!(await host.ev(`document.getElementById('swap').hidden`))) problems.push('swap offered after a no-deal');
    if (first) await shot(host, 'no-deal'); first = false;
  }
  first = false;
  if (!/^You both accepted/.test(result[0])) throw new Error('eight draws without a deal; rerun');
  const price = Number(/accepted ([0-9.]+)/.exec(result[0])[1]); if (![Number(PRICES[1]), Number(PRICES[2])].includes(price)) problems.push('agreed on a price only one side ticked: ' + price);
  return { host, guest, price };
}
try {
  // 1. a deal, then the swap
  let before = await snap(); let { host, guest, price } = await toDeal();
  await shot(host, 'deal');
  for (const p of [host, guest]) { await next(p, 'connect'); await click(p, '#swap-go'); }
  for (const p of [host, guest]) await ready(p);
  before = await snap();
  console.log('host note before allowing:', await text(host, 'swap-note'));
  console.log('host is shown:', (await host.ev(`document.getElementById('swap-facts').innerText`)).replace(/\s+/g, ' '));
  for (const p of [host, guest]) { await click(p, '#swap-go'); await next(p, 'sign'); }
  console.log('host note before signing:', await text(host, 'swap-note')); await shot(host, 'before-sign');
  const mid = await snap(); if (mid.sellerSell !== before.sellerSell || mid.buyerPay !== before.buyerPay) problems.push('tokens moved before the swap');
  for (const p of [host, guest]) await click(p, '#swap-go');
  await next(guest, 'swap'); await next(host, 'swap'); await shot(guest, 'ready');
  await click(guest, '#swap-go');
  for (const p of [host, guest]) await p.waitFor(`document.getElementById('swap-done').classList.contains('ok')`, 60000).catch(async () => { throw new Error('swap not shown as done: ' + await st(p) + ' | ' + await text(p, 'swap-note')); });
  await shot(host, 'swapped'); await shot(guest, 'swapped-guest');
  const after = await snap();
  console.log('notes:', await text(host, 'swap-note'), '||', await text(guest, 'swap-note'));
  console.log('balances moved:', JSON.stringify({ sellerGaveSell: +(before.sellerSell - after.sellerSell).toFixed(6), buyerGotSell: +(after.buyerSell - before.buyerSell).toFixed(6), buyerPaid: +(before.buyerPay - after.buyerPay).toFixed(6), sellerGotPaid: +(after.sellerPay - before.sellerPay).toFixed(6), swapContractHolds: after.swapHolds }));
  if (Math.abs(before.sellerSell - after.sellerSell - Number(AMT)) > 1e-9 || Math.abs(after.buyerSell - before.buyerSell - Number(AMT)) > 1e-9 || Math.abs(before.buyerPay - after.buyerPay - price) > 1e-9 || Math.abs(after.sellerPay - before.sellerPay - price) > 1e-9 || after.swapHolds !== 0) problems.push('balances are not what was agreed');
  console.log('wallet requests in all:', JSON.stringify([await asked(host), await asked(guest)]));
  if (await host.ev(`!document.getElementById('swap-cancel').hidden`)) problems.push('cancel still offered after the swap');
  for (const p of [host, guest]) problems.push(...p.logs.filter((l) => /EXCEPTION/.test(l)));

  // 2. a deal, both sign, one of them cancels: nothing may move, and "Swap now" must not survive
  ({ host, guest, price } = await toDeal());
  for (const p of [host, guest]) { await next(p, 'connect'); await click(p, '#swap-go'); }
  for (const p of [host, guest]) { await ready(p); await click(p, '#swap-go'); await next(p, 'sign'); }
  const base = await snap();
  await click(host, '#swap-go'); await next(host, 'wait-sig');
  console.log('host after signing:', await text(host, 'swap-note'));
  await host.ev(`document.getElementById('again').click()`); await sleep(400);
  if (await host.ev(`document.body.dataset.stage`) !== 'result' || !/still complete it/.test(await st(host))) problems.push('"Start another trade" abandoned a signature that is still usable: ' + await st(host));
  await click(guest, '#swap-go'); await next(guest, 'swap'); await next(host, 'swap');
  await click(host, '#swap-cancel');
  for (const p of [host, guest]) await p.waitFor(`document.getElementById('swap-done').children[1].textContent === 'Cancelled' && document.getElementById('swap-go').hidden`, 60000).catch(async () => { throw new Error('cancel not shown: ' + await st(p) + ' | ' + await text(p, 'swap-note')); });
  await shot(guest, 'cancelled'); console.log('after cancel:', await text(host, 'swap-note'), '||', await text(guest, 'swap-note'));
  const end = await snap(); if (JSON.stringify(end) !== JSON.stringify(base)) problems.push('tokens moved in a cancelled trade');
  for (const p of [host, guest]) problems.push(...p.logs.filter((l) => /EXCEPTION/.test(l)));
} catch (e) { problems.push('FAILED: ' + e.message); }
console.log(problems.length ? 'PROBLEMS:\n - ' + problems.join('\n - ') : 'NO PROBLEMS'); A.close(); B.close();
