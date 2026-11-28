import { connect } from './cdp.mjs';
const base = process.argv[2], A = await connect(9333), B = await connect(9334); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const open = async (c, u) => { const p = await c.page(u); await p.waitFor(`document.readyState === 'complete' && document.body.dataset.stage`); return p; };
const host = await open(A, base + 'try.html');
await host.ev(`document.querySelector('input[name="example"][value="intro"]').click(); document.getElementById('next').click()`); await host.waitFor(`document.body.dataset.stage === 'input'`);
await host.ev(`document.querySelector('#input-a input[value="1"]').click(); document.getElementById('go').click()`); await host.waitFor(`document.body.dataset.stage === 'share'`, 30000);
const link = await host.ev(`document.getElementById('share-link').value`);
const guest = await open(B, link); await guest.waitFor(`!document.getElementById('join-go').hidden`, 30000);
await guest.ev(`document.querySelector('#input-b input[value="1"]').click()`);
console.log('host visibility:', await host.ev('document.visibilityState'), '| guest visibility:', await guest.ev('document.visibilityState'));
const t0 = Date.now(); await guest.ev(`document.getElementById('join-go').click()`);
let last = ['', ''];
for (let i = 0; i < 400; i++) { const now = [await host.ev(`document.body.dataset.stage + ': ' + document.getElementById('status').textContent`), await guest.ev(`document.body.dataset.stage + ': ' + document.getElementById('status').textContent`)];
  if (now[0] !== last[0]) console.log(Date.now() - t0, 'ms host  ->', now[0]); if (now[1] !== last[1]) console.log(Date.now() - t0, 'ms guest ->', now[1]); last = now;
  if (/^result/.test(now[0]) && /^result/.test(now[1])) break; await sleep(200); }
console.log('host facts :', (await host.ev(`document.getElementById('result-facts').innerText`)).replace(/\s+/g,' ')); console.log('guest facts:', (await guest.ev(`document.getElementById('result-facts').innerText`)).replace(/\s+/g,' '));
console.log('host log:', JSON.stringify(host.logs.slice(-6))); console.log('guest log:', JSON.stringify(guest.logs.slice(-6))); A.close(); B.close();
