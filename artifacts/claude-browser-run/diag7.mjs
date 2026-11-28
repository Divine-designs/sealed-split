import { connect } from './cdp.mjs';
const [portA, portB, url] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const A = await connect(portA), B = await connect(portB);
const buyer = await A.page(url), provider = await B.page(url);
const get = (p, id, prop = 'value') => p.ev(`document.getElementById('${id}').${prop}`);
const set = (p, id, v) => p.ev(`(() => { document.getElementById('${id}').value = ${JSON.stringify(v)}; })()`);
const click = (p, id) => p.ev(`document.getElementById('${id}').click()`);
const probe = `(() => { const cdc = RTCPeerConnection.prototype.createDataChannel; RTCPeerConnection.prototype.createDataChannel = function (...a) { const pc = window.__pc = this; window.__st = []; const t0 = performance.now(); for (const e of ['connectionstatechange', 'iceconnectionstatechange']) pc.addEventListener(e, () => window.__st.push([Math.round(performance.now() - t0), e === 'connectionstatechange' ? 'connection=' + pc.connectionState : 'ice=' + pc.iceConnectionState])); const dc = cdc.apply(this, a); dc.addEventListener('close', () => window.__st.push([Math.round(performance.now() - t0), 'datachannel closed'])); dc.addEventListener('error', (e) => window.__st.push([Math.round(performance.now() - t0), 'datachannel error ' + (e.error?.message || '')])); return dc; }; })()`;
for (const [p, role] of [[buyer, '0'], [provider, '1']]) {
  await p.waitFor(`document.readyState === 'complete' && document.getElementById('identity')`, 30000);
  await p.ev(probe); await set(p, 'role', role); await click(p, 'identity');
  await p.waitFor(`document.getElementById('address').value.length === 42`, 15000);
}
await set(buyer, 'provider', await get(provider, 'address')); await click(buyer, 'offer');
await buyer.waitFor(`document.getElementById('outgoing').value.length > 100`, 30000);
await set(provider, 'incoming', await get(buyer, 'outgoing')); await click(provider, 'accept');
await provider.waitFor(`document.getElementById('outgoing').value.length > 100`, 30000);
await set(buyer, 'incoming', await get(provider, 'outgoing')); await click(buyer, 'accept');
await Promise.all([buyer, provider].map((p) => p.waitFor(`!document.getElementById('choices').disabled`, 45000)));
for (const p of [buyer, provider]) { await p.catchThrows(); await p.ev(`document.querySelectorAll('#choices input').forEach((x) => { x.checked = (${p === buyer ? '[0]' : '[3]'}).includes(Number(x.value)); }); window.__st.push(['--', 'choices locked from here'])`); }
const t0 = Date.now(); await click(buyer, 'ready'); await new Promise((r) => setTimeout(r, 500)); await click(provider, 'ready');
await Promise.all([buyer, provider].map((p) => p.waitFor(`document.getElementById('outcome').textContent !== 'No computation yet.'`, 150000))).catch(() => console.log('no outcome within 90s'));
console.log('time from lock to outcome:', ((Date.now() - t0) / 1000).toFixed(1) + 's');
for (const [n, p] of [['buyer', buyer], ['provider', provider]]) {
  console.log(`${n} outcome: ${await get(p, 'outcome', 'textContent')}`);
  console.log(`${n} connection events: ${JSON.stringify(await p.ev('window.__st'))}`);
  console.log(`${n} errors raised: ${JSON.stringify(p.thrown.slice(0, 5))}`);
}
A.close(); B.close();
