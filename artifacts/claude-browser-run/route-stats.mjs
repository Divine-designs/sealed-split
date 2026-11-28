import { connect } from './cdp.mjs';
const [portA, portB, url] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const A = await connect(portA), B = await connect(portB);
const buyer = await A.page(url), provider = await B.page(url);
const get = (p, id, prop = 'value') => p.ev(`document.getElementById('${id}').${prop}`);
const set = (p, id, v) => p.ev(`(() => { document.getElementById('${id}').value = ${JSON.stringify(v)}; })()`);
const click = (p, id) => p.ev(`document.getElementById('${id}').click()`);
const probe = `(() => { const cdc = RTCPeerConnection.prototype.createDataChannel; RTCPeerConnection.prototype.createDataChannel = function (...a) { window.__pc = this; return cdc.apply(this, a); }; })()`;
const cls = `(ip) => !ip ? 'none' : /^127\\./.test(ip) || ip === '::1' ? 'loopback' : /^192\\.168\\./.test(ip) ? 'LAN 192.168' : /^10\\./.test(ip) ? 'private 10.x (VPN interface here)' : /^172\\.(1[6-9]|2\\d|3[01])\\./.test(ip) ? 'private 172' : /\\.local$/.test(ip) ? 'mdns name' : ip.includes(':') ? 'IPv6' : 'public-range IPv4'`;
const stats = `(async () => { const pc = window.__pc; if (!pc) return null; const s = await pc.getStats(); const all = [...s.values()]; const c = ${cls};
  const pairs = all.filter((x) => x.type === 'candidate-pair'); const sel = pairs.find((x) => x.nominated && x.state === 'succeeded') || pairs.find((x) => x.selected);
  const byId = Object.fromEntries(all.map((x) => [x.id, x])); const loc = sel && byId[sel.localCandidateId], rem = sel && byId[sel.remoteCandidateId];
  const tr = all.find((x) => x.type === 'transport'); const dc = all.find((x) => x.type === 'data-channel');
  return { ice: pc.iceConnectionState, conn: pc.connectionState, localCandidates: all.filter((x) => x.type === 'local-candidate').map((x) => x.candidateType + '/' + x.protocol + '/' + c(x.address)),
    selected: sel ? { local: loc && (loc.candidateType + ':' + c(loc.address)), remote: rem && (rem.candidateType + ':' + c(rem.address)), rttMs: sel.currentRoundTripTime != null ? Math.round(sel.currentRoundTripTime * 1000) : null, requestsSent: sel.requestsSent, responsesReceived: sel.responsesReceived, requestsReceived: sel.requestsReceived, bytesSent: sel.bytesSent, bytesReceived: sel.bytesReceived } : null,
    pairs: pairs.map((x) => x.state + ':' + (byId[x.localCandidateId] && c(byId[x.localCandidateId].address)) + '->' + (byId[x.remoteCandidateId] && c(byId[x.remoteCandidateId].address))),
    transport: tr && { packetsSent: tr.packetsSent, packetsReceived: tr.packetsReceived, dtls: tr.dtlsState }, dataChannel: dc && { sent: dc.messagesSent, recv: dc.messagesReceived, bytesSent: dc.bytesSent, bytesRecv: dc.bytesReceived } }; })()`;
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
const ok = await Promise.all([buyer, provider].map((p) => p.waitFor(`!document.getElementById('choices').disabled`, 45000))).then(() => true).catch(() => false);
console.log('authenticated on both:', ok);
console.log('buyer just after connect   :', JSON.stringify(await buyer.ev(stats)));
console.log('provider just after connect:', JSON.stringify(await provider.ev(stats)));
if (ok) {
  for (const p of [buyer, provider]) await p.ev(`document.querySelectorAll('#choices input').forEach((x) => { x.checked = true; })`);
  await click(buyer, 'ready'); await new Promise((r) => setTimeout(r, 500)); await click(provider, 'ready');
  for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 6000)); const [a, b] = [await buyer.ev(stats), await provider.ev(stats)];
    console.log(`+${(i + 1) * 6}s buyer`, JSON.stringify({ ice: a?.ice, sel: a?.selected })); }
  console.log('outcomes:', await get(buyer, 'outcome', 'textContent'), '|', await get(provider, 'outcome', 'textContent'));
}
A.close(); B.close();
