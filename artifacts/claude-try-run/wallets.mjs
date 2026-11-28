import { writeFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
const C = await connect(9333); const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const base = process.argv[2];
const mk = (name, rdns, account, behave = 'ok') => `(() => { const p = { asked: [], request: async ({ method }) => { p.asked.push(method); if (method === 'eth_requestAccounts' || method === 'eth_accounts') { ${behave === 'hang' ? 'return new Promise(() => {});' : behave === 'locked' ? "const e = new Error('wallet is locked'); e.code = -32603; throw e;" : `return ['${account}'];`} } if (method === 'eth_chainId') return '0xc4'; return null; }, on() {}, removeListener() {} };
  window.__w = window.__w || {}; window.__w[${JSON.stringify(name)}] = p; ${rdns ? `const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: '${rdns}', name: ${JSON.stringify(name)}, icon: '', rdns: '${rdns}' }, provider: p }) })); window.addEventListener('eip6963:requestProvider', announce); announce();` : 'window.ethereum = p;'} })();`;
const scenarios = {
  'Brave with OKX Wallet and MetaMask': mk('Brave Wallet', '', '0x1111111111111111111111111111111111111111', 'hang') + mk('MetaMask', 'io.metamask', '0x2222222222222222222222222222222222222222') + mk('OKX Wallet', 'com.okex.wallet', '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'),
  'no wallet at all': '',
  'one old-style wallet': mk('Legacy', '', '0x3333333333333333333333333333333333333333'),
  'OKX Wallet locked': mk('OKX Wallet', 'com.okex.wallet', '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', 'locked'),
};
let n = 0;
for (const [label, init] of Object.entries(scenarios)) {
  const p = await C.page(base, init || undefined); await C.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, p.sessionId);
  await p.waitFor(`document.readyState === 'complete' && document.getElementById('wallet')`); await sleep(300);
  await p.ev(`document.getElementById('wallet').click()`); await sleep(300);
  const rows = await p.ev(`[...document.querySelectorAll('#wallet-list li')].map((l) => l.querySelector('b').textContent + ' [' + l.querySelector('.btn').textContent + ']')`);
  const open = await p.ev(`document.getElementById('wallet-dialog').open`);
  const { data } = await C.send('Page.captureScreenshot', { format: 'png' }, p.sessionId); writeFileSync(`shots/wallets-${++n}.png`, Buffer.from(data, 'base64'));
  await p.ev(`document.querySelector('#wallet-list li button')?.click()`); await sleep(700);
  console.log(label, '->', JSON.stringify({ dialogOpened: open, rows, afterFirstConnect: { button: await p.ev(`document.getElementById('wallet').textContent`), dialogStillOpen: await p.ev(`document.getElementById('wallet-dialog').open`), dialogNote: await p.ev(`document.getElementById('wallet-dialog-note').textContent`), pageNote: (await p.ev(`document.getElementById('wallet-note').textContent`)).slice(0, 60) }, errors: p.logs.filter((l) => /EXCEPTION/.test(l)) }));
}
// the settlement app on the live X Layer settings, with two wallets installed
{ const p = await C.page(base + 'app.html', scenarios['Brave with OKX Wallet and MetaMask']); await p.waitFor(`document.readyState === 'complete' && !document.getElementById('connect').disabled`, 60000).catch(async () => console.log('network check did not pass:', await p.ev(`document.getElementById('status').textContent`)));
  await sleep(600); console.log('app wallet list:', JSON.stringify(await p.ev(`[[...document.getElementById('wallet-choice').options].map((o) => o.textContent), document.getElementById('wallet-choice').value, document.getElementById('wallet-choice-row').hidden, document.getElementById('setup-summary').textContent]`)));
  await p.ev(`document.getElementById('connect').click()`); await p.waitFor(`!document.getElementById('connected').disabled`, 20000).catch(() => {});
  console.log('app after Connect:', JSON.stringify(await p.ev(`[document.getElementById('connection').textContent, document.getElementById('status').textContent, document.querySelector('.step:not([style])') && [...document.querySelectorAll('.step h1')].find((h) => h.offsetParent)?.textContent]`)), 'asked:', JSON.stringify(await p.ev(`Object.fromEntries(Object.entries(window.__w).map(([k, v]) => [k, v.asked]))`))); }
C.close();
