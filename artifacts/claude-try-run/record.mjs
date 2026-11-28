// Two browsers with test wallets on a local chain: check a deal, both sign the result, put the
// fingerprint on chain, then check the record file and tampered copies of it.
import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
const base = process.argv[2], A = await connect(9333), B = await connect(9334), RPC = 'http://127.0.0.1:8545';
const M = JSON.parse(readFileSync('local-deployment.json', 'utf8'));
const BUYER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', PROVIDER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const problems = []; let n = 0;
const wallet = (account) => `(() => { const W = window.__wallet = { requests: [] }; let id = 0;
  const rpc = async (method, params) => { const j = await (await fetch('${RPC}', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })).json(); if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; throw e; } return j.result; };
  window.ethereum = { request: async ({ method, params = [] }) => { W.requests.push(method);
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return ['${account}'];
    if (method === 'eth_chainId') return '0x7a69';
    if (method === 'eth_signTypedData_v4') return rpc(method, [params[0], typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1]]);
    return rpc(method, params); }, on() {}, removeListener() {} }; })()`;
const open = async (conn, url, account) => { const p = await conn.page(url, account ? wallet(account) : undefined); p.conn = conn; await conn.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, p.sessionId); await p.waitFor(`document.readyState === 'complete' && document.body.dataset.stage`); return p; };
const shot = async (p, name) => { await sleep(500); const { data } = await p.conn.send('Page.captureScreenshot', { format: 'png' }, p.sessionId); writeFileSync(`shots/rec-${String(++n).padStart(2, '0')}-${name}.png`, Buffer.from(data, 'base64')); };
const seen = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'missing'; const r = e.getBoundingClientRect(); if (!r.width || !r.height) return 'not shown'; if (e.disabled) return 'disabled'; e.scrollIntoView({ block: 'center' }); return 'ok'; })()`;
const st = (p) => p.ev(`document.getElementById('status').textContent`);
const click = async (p, sel, ms = 25000) => { const t = Date.now(); for (;;) { const s = await p.ev(seen(sel)); const busy = await p.ev(`document.body.getAttribute('aria-busy') === 'true'`); if (s === 'ok' && !busy) break; if (Date.now() - t > ms) throw new Error(`cannot use ${sel}: ${s}; button says "${await p.ev(`document.querySelector(${JSON.stringify(sel)})?.textContent`)}"; status: ${await st(p)}`); await sleep(150); } await p.ev(`document.querySelector(${JSON.stringify(sel)}).click()`); };
const type = (p, sel, v) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const stageIs = (p, s, ms = 60000) => p.waitFor(`document.body.dataset.stage === '${s}'`, ms).catch(async () => { throw new Error(`never reached "${s}"; status: ${await st(p)}`); });
const text = (p, id) => p.ev(`document.getElementById('${id}').textContent`);
const signs = async (p) => (await p.ev('window.__wallet.requests')).filter((m) => m !== 'eth_chainId');
try {
  const host = await open(A, base + 'try.html', BUYER);
  await click(host, `input[name="example"][value="freelance"] + .dot`); await click(host, `input[name="show"][value="terms"] + .dot`); await click(host, '#next'); await stageIs(host, 'input');
  for (const [i, v] of [1250, 21, 40].entries()) await type(host, `#input-a input[data-i="${i}"]`, v);
  await click(host, '#go'); await stageIs(host, 'share'); const link = await host.ev(`document.getElementById('share-link').value`);
  const guest = await open(B, link, PROVIDER); await guest.waitFor(`!document.getElementById('join-go').hidden`, 30000);
  for (const [i, v] of [1100, 14, 25].entries()) await type(guest, `#input-b input[data-i="${i}"]`, v);
  await click(guest, '#join-go'); await Promise.all([stageIs(host, 'result', 120000), stageIs(guest, 'result', 120000)]);
  for (const p of [host, guest]) await p.waitFor(`!document.getElementById('keep').hidden`, 15000).catch(() => { throw new Error('the record step was not offered'); });
  console.log('result:', await text(host, 'result-title'), '| wallet asked before any click:', JSON.stringify([await signs(host), await signs(guest)]));
  await shot(host, 'offered');
  // each connects, then each signs
  await click(host, '#keep-sign'); await host.waitFor(`/Waiting for their wallet/.test(document.getElementById('keep-sign').textContent)`, 10000); await shot(host, 'host-connected');
  await click(guest, '#keep-sign'); await guest.waitFor(`/Sign the result/.test(document.getElementById('keep-sign').textContent)`, 10000);
  console.log('after connecting:', JSON.stringify([await signs(host), await signs(guest)]), '| send offered early:', (await host.ev(seen('#keep-send'))) === 'ok');
  await click(host, '#keep-sign'); await host.waitFor(`document.getElementById('keep-sign').hidden`, 15000);
  const early = await host.ev(`[document.getElementById('keep-proof').hidden, document.getElementById('proof-when').textContent.slice(0, 14), document.getElementById('keep-note').textContent]`); console.log('after the first person signs:', JSON.stringify(early));
  if (early[0]) problems.push('no record file offered right after signing');
  await click(guest, '#keep-sign'); await guest.waitFor(`document.getElementById('keep-sign').hidden`, 15000);
  console.log('rows on the host:', await host.ev(`[...document.querySelectorAll('#keep .checks li')].map((l) => l.textContent).join(' | ')`));
  await host.waitFor(`!document.getElementById('keep-send').hidden`, 15000); await shot(host, 'both-signed');
  await click(host, '#keep-send'); for (const p of [host, guest]) await p.waitFor(`/Recorded/.test(document.querySelector('#keep-chain .m').textContent)`, 60000).catch(async () => { throw new Error('not recorded: ' + await st(p)); });
  await shot(host, 'recorded'); await shot(guest, 'recorded-guest');
  const [ph, pg] = [JSON.parse(await host.ev(`document.getElementById('proof-text').value`)), JSON.parse(await guest.ev(`document.getElementById('proof-text').value`))];
  if (JSON.stringify(ph) !== JSON.stringify(pg)) problems.push('the two people hold different records');
  console.log('record:', JSON.stringify({ first: ph.first, second: ph.second, output: ph.output, keys: Object.keys(ph).join(','), contract: ph.contract === M.record, wallet: JSON.stringify([await signs(host), await signs(guest)]) }));
  if (JSON.stringify(ph).includes('1250') || JSON.stringify(ph).includes('1100')) problems.push('the record contains a private number');
  // what the chain holds
  const logs = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getLogs', params: [{ address: M.record, fromBlock: '0x0', toBlock: 'latest' }] }) })).json();
  console.log('on chain:', logs.result.length, 'event; topics', logs.result[0]?.topics.length, '; data bytes', (logs.result[0]?.data.length - 2) / 2, '(a fingerprint, two addresses and a time)');
  // check the record, and altered copies
  const check = async (label, proof, want) => { const p = await open(A, base + 'try.html'); await click(p, '#to-verify'); await stageIs(p, 'verify'); await type(p, '#verify-text', typeof proof === 'string' ? proof : JSON.stringify(proof)); await click(p, '#verify-go'); await sleep(2500);
    const out = (await p.ev(`document.getElementById('verify-result').hidden ? '' : document.getElementById('verify-result').innerText`)).replace(/\s+/g, ' ') || await st(p);
    if (!want.test(out)) problems.push(`${label}: got "${out}"`); else console.log(label, '->', out.slice(0, 190)); if (label === 'genuine record') await shot(p, 'verified'); };
  await check('genuine record', ph, /on chain and matches.*Signed by 0x7099…79C8 and 0x3C44…93BC, recorded on.*Every term fits/);
  await check('answer changed', { ...ph, output: [1, 0, 1] }, /No such record on chain/);
  await check('terms changed', { ...ph, what: { ...ph.what, question: { ...ph.what.question, title: 'A different deal' } } }, /No such record on chain/);
  await check('salt changed', { ...ph, salt: '0x' + '00'.repeat(32) }, /No such record on chain/);
  await check('wallets swapped', { ...ph, first: PROVIDER, second: BUYER }, /No such record on chain/);
  await check('another wallet named', { ...ph, second: '0x90F79bf6EB2c4f870365E785982E1f101E93b906' }, /No such record on chain/);
  await check('answer shortened', { ...ph, output: [1] }, /do not match the circuit and answer/);
  await check('not a record', '{"hello":1}', /not a Sealed Split record/);
  for (const p of [host, guest]) problems.push(...p.logs.filter((l) => /EXCEPTION/.test(l)));
} catch (e) { problems.push('FAILED: ' + e.message); }
console.log(problems.length ? 'PROBLEMS:\n - ' + problems.join('\n - ') : 'NO PROBLEMS'); A.close(); B.close();
