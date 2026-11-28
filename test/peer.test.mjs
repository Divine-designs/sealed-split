import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrivatePeer } from '../browser/private-peer.mjs';
import { encodeFrames, decodeFrame, CHUNK_BYTES, parseSignal, stringifySignal } from '../browser/peer-wire.mjs';
import { MemoryAttemptStore } from '../src/session.mjs';
import { assertCircuitSnapshot } from '../src/circuit-chain.mjs';
import { NodeWebWorker } from '../scripts/node-webworker-shim.mjs';
import { fixture, rpcFor, compiled, accounts, NOW, BLOCK } from './fixtures/session.mjs';
import { FakeRTC } from './fixtures/fake-rtc.mjs';
globalThis.Worker = NodeWebWorker;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
async function pair(overrides = {}, options = {}) {
  const s = fixture();
  const rpc = { ...rpcFor(s, overrides), getBlock: async () => ({ number: BLOCK, timestamp: NOW, hash: '0x' + 'aa'.repeat(32) }) };
  const peers = [];
  for (const party of [0, 1]) peers.push(await createPrivatePeer({ session: s, party, compiled,
    signTypedData: args => accounts[party].signTypedData(args), publicClient: rpc, store: new MemoryAttemptStore(),
    RTC: FakeRTC, now: () => NOW, ...options }));
  return peers;
}
async function connect(peers) {
  const offer = parseSignal(stringifySignal(await peers[0].offer()));
  const answer = parseSignal(stringifySignal(await peers[1].accept(offer)));
  await peers[0].accept(answer); await tick();
  assert.equal(peers[0].state, 'authenticated'); assert.equal(peers[1].state, 'authenticated');
  return {offer,answer};
}

test('frame chunking preserves both streams and rejects duplicate/reordered/oversize data', () => {
  const source = new Uint8Array(CHUNK_BYTES * 2 + 11).map((_, i) => i & 255);
  const frames = encodeFrames('b', source, 5), recovered = [];
  frames.forEach((frame, i) => { const decoded = decodeFrame(frame.buffer, i + 5); assert.equal(decoded.channel, 'b'); recovered.push(...decoded.data); });
  assert.deepEqual(Uint8Array.from(recovered), source);
  assert.throws(() => decodeFrame(frames[0].buffer, 6), /sequence/);
  assert.throws(() => decodeFrame(new ArrayBuffer(CHUNK_BYTES + 6), 0), /length/);
  assert.throws(() => encodeFrames('x', source, 0));
  assert.throws(() => encodeFrames('a', new Uint8Array(), 0));
});

test('chain circuit must match pins, bytes and canonical compilation', async () => {
  const s = fixture();
  const found = await assertCircuitSnapshot(s, rpcFor(s), BLOCK);
  assert.deepEqual(found.binary, compiled.binary);
  await assert.rejects(() => assertCircuitSnapshot(s, rpcFor(s, { circuitInfo: [12, 5, 1, 39] }), BLOCK), /Unsupported/);
  const raw = await rpcFor(s).readContract({ functionName: 'netlist', blockNumber: BLOCK });
  await assert.rejects(() => assertCircuitSnapshot(s, rpcFor(s, { netlist: raw.slice(0, -2) + 'ff' }), BLOCK), /digest/);
});

test('two authenticated endpoints run real WASM over simulated RTC with one private mask each', async () => {
  const peers = await pair();
  try {
    await connect(peers);
    peers[0].choose(Uint8Array.of(1, 1, 1, 1)); peers[1].choose(Uint8Array.of(1, 1, 1, 1));
    const results = await Promise.all(peers.map(p => p.result));
    assert.deepEqual(results[0].output, results[1].output); assert.equal(results[0].output[0], 1);
    assert.equal(results[0].sessionHash, results[1].sessionHash);
    assert.ok(results[0].sentBytes > 10000); assert.ok(results[1].receivedBytes > 10000);
    const progress=peers[0].progress;
    assert.deepEqual(Object.keys(progress).sort(),['elapsedMs','receivedBytes','sentBytes','stage']);
    assert.equal(progress.stage,'complete');assert.ok(progress.elapsedMs>=0);
    assert.equal(progress.sentBytes,results[0].sentBytes);
    await tick();assert.equal(peers[0].progress.elapsedMs,progress.elapsedMs,'completed timer must stop');
  } finally { peers.forEach(p => p.close()); }
});

test('no-match is a successful protocol output, distinct from an interrupted session', async () => {
  const peers = await pair();
  try {
    await connect(peers);
    peers[0].choose(Uint8Array.of(1, 0, 1, 0)); peers[1].choose(Uint8Array.of(0, 1, 0, 1));
    const results = await Promise.all(peers.map(p => p.result));
    results.forEach(r => assert.deepEqual(r.output, [0, 0, 0, 0, 0]));
  } finally { peers.forEach(p => p.close()); }
});

test('tampered certificate is rejected before remote description or attempt use', async () => {
  const peers = await pair();
  try {
    const offer = await peers[0].offer();
    offer.description.sdp = offer.description.sdp.replace(/a=fingerprint:sha-256 .*/, 'a=fingerprint:sha-256 ' + 'ff:'.repeat(31) + 'ff');
    await assert.rejects(() => peers[1].accept(offer), /certificate/);
    await assert.rejects(() => peers[1].result, /Invitation rejected/);
    assert.equal(peers[1].state, 'aborted');
  } finally { peers.forEach(p => p.close()); }
});

test('private input cannot start before authentication or be changed after locking', async () => {
  const peers = await pair();
  try {
    assert.throws(() => peers[0].choose(Uint8Array.of(1, 1, 1, 1)), /not ready/);
    await connect(peers); peers[0].choose(Uint8Array.of(1, 1, 1, 1));
    assert.throws(() => peers[0].choose(Uint8Array.of(0, 0, 0, 0)), /locked/);
    peers[1].close();
    await assert.rejects(() => peers[0].result, /disconnected/);
  } finally { peers.forEach(p => p.close()); }
});

test('invalid stream frame aborts rather than displaying no-match', async () => {
  const peers = await pair();
  try {
    await connect(peers);
    const rtc = FakeRTC.instances.at(-2);
    rtc.transform = data => { if (data instanceof ArrayBuffer) { new Uint8Array(data)[0] = 9; } return data; };
    peers[0].choose(Uint8Array.of(1, 1, 1, 1)); peers[1].choose(Uint8Array.of(1, 1, 1, 1));
    const results = await Promise.allSettled(peers.map(p => p.result));
    assert.ok(results.every(r => r.status === 'rejected'));
  } finally { peers.forEach(p => p.close()); }
});

test('signaling envelopes reject unknown fields and mismatched description roles', () => {
  assert.throws(() => parseSignal('null'));
  assert.throws(() => parseSignal('x'.repeat(100001)), /large/);
  assert.throws(() => parseSignal(JSON.stringify({ version: 1, kind: 'answer', description: { type: 'offer' }, session: {}, approval: {} })));
});


test('job state is rechecked after connection and before private inputs enter the worker', async () => {
  const overrides = {}, peers = await pair(overrides);
  try {
    await connect(peers); overrides.nonces = 1n;
    peers[0].choose(Uint8Array.of(1, 1, 1, 1)); peers[1].choose(Uint8Array.of(1, 1, 1, 1));
    const results = await Promise.allSettled(peers.map(p => p.result));
    assert.ok(results.every(r => r.status === 'rejected'));
  } finally { peers.forEach(p => p.close()); }
});

test('an unsolicited result before input readiness cannot be shown as agreement', async () => {
  const peers = await pair();
  try {
    await connect(peers);
    FakeRTC.instances.at(-2).channel.send(JSON.stringify({ type: 'result', output: [1, 1, 0, 0, 0] }));
    await assert.rejects(() => peers[1].result, /rejected/);
  } finally { peers.forEach(p => p.close()); }
});


test('transient disconnection recovers without restarting private computation or consuming another attempt',async()=>{
  const notices=[],peers=await pair({}, {disconnectGraceMs:1000,onConnectionState:v=>notices.push(v)});
  try {
    await connect(peers);const rtc=FakeRTC.instances.at(-2);
    peers[0].choose(Uint8Array.of(1,1,1,1));peers[1].choose(Uint8Array.of(1,1,1,1));
    rtc.setConnectionState('disconnected');await new Promise(r=>setTimeout(r,20));
    assert.notEqual(peers[0].state,'aborted');rtc.setConnectionState('connected');
    const results=await Promise.all(peers.map(p=>p.result));
    assert.deepEqual(results[0].output,results[1].output);assert.ok(notices.includes('interrupted'));
  }finally{peers.forEach(p=>p.close());}
});
test('repeated disconnect notifications do not extend the recovery deadline',async()=>{
  const peers=await pair({}, {disconnectGraceMs:40});
  try {
    await connect(peers);const rtc=FakeRTC.instances.at(-2);rtc.setConnectionState('disconnected');
    const repeat=setInterval(()=>rtc.setConnectionState('disconnected'),5);
    try {await assert.rejects(()=>peers[0].result,/recovery window/);}finally{clearInterval(repeat);}
  }finally{peers.forEach(p=>p.close());}
});
test('failed transport aborts immediately and connection settings reach the actual RTC constructor',async()=>{
  const config={iceServers:[{urls:'turn:relay.example:3478',username:'temporary',credential:'test-only'}],iceTransportPolicy:'relay'};
  const peers=await pair({}, {rtcConfiguration:config});
  try {
    const signals=await connect(peers);const rtc=FakeRTC.instances.at(-2);
    assert.equal(rtc.config.iceTransportPolicy,'relay');assert.deepEqual(rtc.config.iceServers,config.iceServers);
    const invite=stringifySignal(signals);assert.ok(!invite.includes('test-only'));
    rtc.setConnectionState('failed');await assert.rejects(()=>peers[0].result,/failed or closed/);
  }finally{peers.forEach(p=>p.close());}
});


test('an unanswered connection attempt has a bounded deadline',async()=>{
  const peers=await pair({}, {connectTimeoutMs:30});
  try {
    const offer=await peers[0].offer();await peers[1].accept(offer);
    await assert.rejects(()=>peers[1].result,/connection timed out/);
  }finally{peers.forEach(p=>p.close());}
});
