// Shared by the deal-check page and the trade page: the direct connection between two browsers, the
// run of a circuit over it, waiting that survives a background tab, and small chain helpers.
import { startParty } from './engine.mjs';
import { encodeFrames, decodeFrame } from './peer-wire.mjs';
import { PUBLIC_STUN } from './connection-config.mjs';

export const XLAYER_RPC = 'https://rpc.xlayer.tech';
export const hex32 = () => '0x' + Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
export const isAddress = a => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);
export const short = a => a.slice(0, 6) + '…' + a.slice(-4);
export const XLAYER = { chainId: '0xc4', chainName: 'X Layer Mainnet', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: [XLAYER_RPC], blockExplorerUrls: ['https://www.oklink.com/xlayer'] };

// outputCheck: 'none' for a deal check, 'posted-price' for the settlement circuit (one price drawn).
export function runOver(link, party, compiled, ownBits, outputCheck = 'none', dropped = 'The connection dropped before the check finished. Nothing was learned. Start again with a new link.') {
  let sent = 0, received = 0;
  const p = startParty({ party, compiled, ownBits, timeoutMs: 180000, outputCheck,
    send(name, data) { const frames = encodeFrames(name, data, sent); sent += frames.length; for (const frame of frames) link.dc.send(frame); } });
  link.onFrame = data => { try { const frame = decodeFrame(data, received++); p.receive(frame.channel, frame.data); } catch { p.cancel(); } };
  link.onClose = () => p.cancel();
  return p.result.catch(() => { throw new Error(dropped); });
}
export async function connection() {
  if (!globalThis.RTCPeerConnection) throw new Error('This browser cannot open a direct connection. Try a current Chrome, Edge, Brave, Firefox or Safari.');
  const pc = new RTCPeerConnection({ iceServers: [{ urls: PUBLIC_STUN }] });
  const dc = pc.createDataChannel('sealed-try-v2', { negotiated: true, id: 0, ordered: true });
  dc.binaryType = 'arraybuffer';
  // Binary messages are the private computation. Short text messages come after it, for the optional record.
  const link = { pc, dc, onFrame: null, onClose: null, notes: [], onNote: null, closed: false, close() { try { dc.close(); pc.close(); } catch {} },
    tell(note) { if (dc.readyState === 'open') dc.send(JSON.stringify(note)); },
    // The clock starts when this is called, which is only once both descriptions are set.
    waitOpen(ms = 60000) { return dc.readyState === 'open' ? Promise.resolve() : new Promise((ok, bad) => {
      const timer = setTimeout(() => bad(new Error('The two browsers could not connect directly. Some networks block this. Try another network.')), ms);
      dc.addEventListener('open', () => { clearTimeout(timer); ok(); }, { once: true }); }); },
    async describeLocal(kind) {
      await pc.setLocalDescription(await (kind === 'offer' ? pc.createOffer() : pc.createAnswer()));
      if (pc.iceGatheringState !== 'complete') await new Promise(done => { const timer = setTimeout(done, 5000);
        pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(timer); done(); } }); });
      return { type: pc.localDescription.type, sdp: pc.localDescription.sdp };
    } };
  dc.onmessage = event => {
    if (typeof event.data !== 'string') { link.onFrame?.(event.data); return; }
    if (event.data.length > 4000 || link.notes.length >= 16) return;
    try { const note = JSON.parse(event.data); if (note && typeof note.t === 'string') { link.notes.push(note); link.onNote?.(); } } catch {}
  };
  dc.onclose = () => { link.closed = true; link.onClose?.(); };
  return link;
}
// Browsers slow the timers of a tab that is not in front, to as little as one a minute. Someone who
// sends the link and switches to a chat app must still notice the reply quickly, so waiting is timed
// by a worker, which is not slowed that way.
let ticker;
export function pause(ms) {
  return new Promise(done => {
    try {
      ticker ??= new Worker(URL.createObjectURL(new Blob(['onmessage = e => setTimeout(() => postMessage(0), e.data)'], { type: 'text/javascript' })));
      ticker.addEventListener('message', done, { once: true }); ticker.postMessage(ms);
    } catch { setTimeout(done, ms); }
  });
}
export async function waitForSlot(room, slot, ms, every = 2000) {
  for (const until = Date.now() + ms; Date.now() < until; await pause(every)) { const value = await room.receive(slot); if (value !== null) return value; }
  return null;
}
export async function chainRead(config, method, params) {
  let answer;
  try { answer = await (await fetch(config.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) })).json(); }
  catch { throw Object.assign(new Error('The network could not be reached. Check your connection and try again.'), { network: true }); }
  if (answer.error) throw new Error(String(answer.error.message ?? 'The network refused the request').slice(0, 200));
  return answer.result;
}
// Ask the wallet to be on this site's chain, adding X Layer to it if the wallet does not know it.
export async function ensureChain(w, config, chainName) {
  const on = async () => BigInt(await w.request({ method: 'eth_chainId' })) === config.chainId;
  if (await on()) return;
  const chainId = '0x' + config.chainId.toString(16);
  try { await w.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] }); }
  catch (error) { if (error?.code === 4902 && config.chainId === 196n) await w.request({ method: 'wallet_addEthereumChain', params: [XLAYER] }).catch(() => {}); }
  if (!(await on())) throw new Error(`Switch your wallet to ${chainName} and try again.`);
}
