// Freeze the provider's whole browser for PAUSE_MS after authentication, resume it, then try to finish the session.
import { execSync } from 'node:child_process';
import { connect } from './cdp.mjs';
const [portA, portB, url] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const pauseMs = Number(process.env.PAUSE_MS), profileB = process.env.PROFILE_B;
const A = await connect(portA), B = await connect(portB);
const buyer = await A.page(url), provider = await B.page(url);
const get = (p, id, prop = 'value') => p.ev(`document.getElementById('${id}').${prop}`);
const set = (p, id, v) => p.ev(`(() => { document.getElementById('${id}').value = ${JSON.stringify(v)}; })()`);
const click = (p, id) => p.ev(`document.getElementById('${id}').click()`);
const probe = `(() => { const cdc = RTCPeerConnection.prototype.createDataChannel; RTCPeerConnection.prototype.createDataChannel = function (...a) { const pc = window.__pc = this; window.__st = []; const t0 = window.__t0 = performance.now(); for (const e of ['connectionstatechange', 'iceconnectionstatechange']) pc.addEventListener(e, () => window.__st.push([Math.round(performance.now() - t0), e === 'connectionstatechange' ? 'connection=' + pc.connectionState : 'ice=' + pc.iceConnectionState])); return cdc.apply(this, a); }; })()`;
for (const [p, role] of [[buyer, '0'], [provider, '1']]) {
  await p.waitFor(`document.readyState === 'complete' && document.getElementById('identity')`, 30000);
  await p.ev(probe); await set(p, 'role', role); await click(p, 'identity');
  await p.waitFor(`document.getElementById('address').value.length === 42`, 15000);
}
await set(buyer, 'provider', await get(provider, 'address')); await click(buyer, 'offer');
await buyer.waitFor(`document.getElementById('outgoing').value.length > 100`, 40000);
await set(provider, 'incoming', await get(buyer, 'outgoing')); await click(provider, 'accept');
await provider.waitFor(`document.getElementById('outgoing').value.length > 100`, 40000);
await set(buyer, 'incoming', await get(provider, 'outgoing')); await click(buyer, 'accept');
await Promise.all([buyer, provider].map((p) => p.waitFor(`!document.getElementById('choices').disabled`, 60000)));
await buyer.ev(`window.__st.push([Math.round(performance.now() - window.__t0), '== provider browser frozen for ${pauseMs} ms'])`);
const t0 = Date.now(); const trail = [];
execSync(`pkill -STOP -f "${profileB}"`);
let frozen = true; setTimeout(() => { execSync(`pkill -CONT -f "${profileB}"`); frozen = false; }, pauseMs);
while (frozen || Date.now() - t0 < pauseMs + 4000) { const s = await get(buyer, 'status', 'textContent'); if (!trail.length || trail[trail.length - 1][1] !== s) trail.push([((Date.now() - t0) / 1000).toFixed(1) + 's', s]); await new Promise((r) => setTimeout(r, 200)); }
console.log(`pause ${pauseMs} ms | buyer status during and after:`, JSON.stringify(trail));
console.log('buyer connection events:', JSON.stringify(await buyer.ev('window.__st')));
const alive = await buyer.ev(`!document.getElementById('choices').disabled`);
const providerAlive = await provider.ev(`!document.getElementById('choices').disabled`).catch(() => false);
console.log('session still usable after resume: buyer', alive, '| provider', providerAlive);
if (!alive && providerAlive) { const tr = []; const t1 = Date.now(); while (Date.now() - t1 < 45000) { const s = await get(provider, 'status', 'textContent').catch(() => '?'); const en = await provider.ev(`!document.getElementById('choices').disabled`).catch(() => null); const k = s + ' | choices enabled: ' + en; if (!tr.length || tr[tr.length - 1][1] !== k) tr.push([((Date.now() - t1) / 1000).toFixed(1) + 's after first check', k]); await new Promise((r) => setTimeout(r, 500)); } console.log('provider page after resuming:', JSON.stringify(tr)); console.log('provider connection events:', JSON.stringify(await provider.ev('window.__st'))); }
if (alive && providerAlive) {
  for (const p of [buyer, provider]) await p.ev(`document.querySelectorAll('#choices input').forEach((x) => { x.checked = true; })`);
  await click(buyer, 'ready'); await new Promise((r) => setTimeout(r, 300)); await click(provider, 'ready');
  await Promise.all([buyer, provider].map((p) => p.waitFor(`document.getElementById('outcome').textContent !== 'No computation yet.'`, 60000))).catch(() => {});
}
console.log('final outcome  buyer:', await get(buyer, 'outcome', 'textContent'), '| provider:', await get(provider, 'outcome', 'textContent').catch(() => '?'));
A.close(); B.close();
