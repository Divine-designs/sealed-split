import { assertJobSnapshot } from '../src/session-chain.mjs';
import { normalizeSession, sessionHash, endpointTypedData, verifyEndpoint, authorizeAttempt, verifyRunContext,
  assertPeerDescription, assertProgram, freshPrivateInput } from '../src/session.mjs';
import { startParty } from './engine.mjs';
import { MAX_BYTES, encodeFrames, decodeFrame } from './peer-wire.mjs';

const clock = () => BigInt(Math.floor(Date.now() / 1000));
const sameOutput = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const outputOK = a => Array.isArray(a) && a.length === 5 && a.every(b => b === 0 || b === 1) && a.slice(1).reduce((x, y) => x + y, 0) === a[0];
const fingerprint = cert => {
  const fp = cert.getFingerprints().find(f => f.algorithm.toLowerCase() === 'sha-256')?.value;
  if (!/^(?:[a-fA-F0-9]{2}:){31}[a-fA-F0-9]{2}$/.test(fp ?? '')) throw new Error('SHA-256 certificate unavailable');
  return '0x' + fp.replaceAll(':', '').toLowerCase();
};

// Local endpoint only: no API ever accepts the other participant's private bits.
// RTC implementation is injected in unit tests; production uses browser WebRTC.
export async function createPrivatePeer({ session, party, compiled, signTypedData, publicClient, store,
  rtcConfiguration = {}, onState = () => {}, onConnectionState = () => {},
  disconnectGraceMs = 10000, connectTimeoutMs = 60000, computationTimeoutMs = 180000, RTC = globalThis.RTCPeerConnection, now = clock }) {
  const s = normalizeSession(session, now());
  if (![0, 1].includes(party) || !RTC) throw new Error('WebRTC unavailable or invalid participant');
  for(const [value,max] of [[disconnectGraceMs,30000],[connectTimeoutMs,90000],[computationTimeoutMs,180000]])
    if(!Number.isInteger(value)||value<1||value>max)throw new Error('Invalid connection timeout');
  assertProgram(s, compiled, now());
  // Reject stale/incompatible jobs and mismatched circuit bytes before signing.
  const head = await publicClient.getBlock({ blockTag: 'latest' });
  await assertJobSnapshot(s, publicClient, { blockNumber: head.number, now: now() });
  const cert = await RTC.generateCertificate({ name: 'ECDSA', namedCurve: 'P-256' });
  const ownFingerprint = fingerprint(cert);
  const approval = Object.freeze({ party, dtlsFingerprint: ownFingerprint,
    signature: await signTypedData(endpointTypedData(s, party, ownFingerprint, now())) });
  await verifyEndpoint(s, approval, publicClient, { blockNumber: head.number, now: now() });
  // No microphone/camera is requested. An empty ICE configuration is local-only;
  // external STUN/TURN must be configured explicitly by the hosting application.
  const pc = new RTC({ ...rtcConfiguration, certificates: [cert] });
  const dc = pc.createDataChannel('private-tapeout-v1', { negotiated: true, id: 0, ordered: true });
  pc.ondatachannel = event => { event.channel.close(); fail('Unexpected extra data channel'); };
  dc.binaryType = 'arraybuffer'; dc.bufferedAmountLowThreshold = 65536;
  let stage = 'prepared', stopped = false, remoteApplied = false, permit, peerApproval;
  let computationStartedAt, computationEndedAt;
  let disconnectTimer, connectTimer, hasConnected=false;
  const connectionNotice=value=>{try{onConnectionState(value);}catch{ /* UI must not affect transport. */ }};
  let gotHello = false, sentReady = false, peerReady = false, accepts, starting = false, worker;
  let sentSeq = 0, recvSeq = 0, sentBytes = 0, recvBytes = 0, pendingBytes = 0, outgoingBytes = 0;
  let outQueue = [], incoming = [], localOutput, peerOutput, gotAck = false, sentAck = false;
  let resolve, reject;
  const result = new Promise((a, b) => { resolve = a; reject = b; });
  // Callers may wait for signaling to finish before attaching their result handler.
  result.catch(() => {});
  const state = next => {
    stage = next;
    if (next === 'computing' && computationStartedAt === undefined) computationStartedAt = performance.now();
    if ((next === 'complete' || next === 'aborted') && computationStartedAt !== undefined && computationEndedAt === undefined) computationEndedAt = performance.now();
    try { onState(next); } catch { /* UI errors must not affect the protocol. */ }
  };
  const timer = setTimeout(() => fail('Session expired'), Math.max(1, Number(s.expiresAt - now()) * 1000));
  const alive = () => { if (stopped || now() >= s.expiresAt) throw new Error('Session unavailable or expired'); };
  function dispose() {
    clearTimeout(timer); clearTimeout(disconnectTimer); clearTimeout(connectTimer); worker?.cancel(); accepts?.fill(0); accepts = undefined;
    outQueue = []; incoming = []; pc.close();
  }
  function fail(message = 'Private session aborted') {
    if (stopped) return;
    stopped = true; connectionNotice('ended'); state('aborted'); dispose(); reject(new Error(message));
  }
  const control = value => {
    alive(); if (dc.readyState !== 'open' || dc.bufferedAmount > MAX_BYTES) throw new Error('Connection unavailable');
    dc.send(JSON.stringify(value));
  };
  const flush = () => {
    try {
      if (stopped) return;
      while (outQueue.length && pc.connectionState === 'connected' && dc.readyState === 'open' && dc.bufferedAmount < 262144) {
        const frame = outQueue.shift(); outgoingBytes -= frame.length; dc.send(frame);
      }
    } catch { fail('Connection send failed'); }
  };
  const send = (channel, bytes) => {
    alive(); sentBytes += bytes.length;
    if (sentBytes > MAX_BYTES || outgoingBytes + bytes.length > 8 * 1024 * 1024) throw new Error('Connection send limit exceeded');
    const frames = encodeFrames(channel, bytes, sentSeq); sentSeq += frames.length;
    for (const frame of frames) { outQueue.push(frame); outgoingBytes += frame.length; }
    flush();
  };
  function finishIfAgreed() {
    if (!localOutput || !peerOutput || stopped) return;
    if (!sameOutput(localOutput, peerOutput)) { fail('Participants reported different results'); return; }
    if (!sentAck) { sentAck = true; control({ type: 'ack' }); }
    if (gotAck) {
      clearTimeout(timer); clearTimeout(disconnectTimer); clearTimeout(connectTimer); state('complete');
      resolve(Object.freeze({ output: Object.freeze([...localOutput]), sessionHash: permit.sessionHash, sentBytes, receivedBytes: recvBytes }));
      // Keep the data channel alive until the caller closes it, allowing the last
      // acknowledgement to drain. Completion is not proof of fair output delivery.
    }
  }
  async function maybeStart() {
    if (!gotHello || !sentReady || !peerReady || starting || stopped) return;
    starting = true; state('checking');
    try {
      alive(); const current = await publicClient.getBlock({ blockTag: 'latest' });
      await verifyRunContext({ session: s, compiled, publicClient,
        approvals: party === 0 ? [approval, peerApproval] : [peerApproval, approval],
        blockNumber: current.number, now: now(), clock: now });
      alive(); assertProgram(s, compiled, now());
      const ownBits = freshPrivateInput(accepts);
      accepts.fill(0); accepts = undefined;
      try { worker = startParty({ party, compiled, ownBits, send, timeoutMs: Math.min(computationTimeoutMs, Number(s.expiresAt - now()) * 1000) }); }
      finally { ownBits.fill(0); }
      state('computing');
      for (const entry of incoming) worker.receive(entry.channel, entry.data);
      incoming = []; pendingBytes = 0;
      const computed = await worker.result;
      alive(); localOutput = computed.output;
      // Backend sends a stream; drain pending frames before appending the result
      // control to avoid overtaking our queued protocol messages.
      await drainOutgoing();
      alive(); control({ type: 'result', output: localOutput }); finishIfAgreed();
    } catch { fail('Private execution or current-state verification failed'); }
  }
  function drainOutgoing() {
    return new Promise((done, bad) => {
      const poll = () => {
        if (stopped) { bad(new Error('Session aborted')); return; }
        flush();
        if (!outQueue.length) done(); else setTimeout(poll, 10);
      };
      poll();
    });
  }
  function sendReady() {
    if (gotHello && accepts && !sentReady) {
      sentReady = true; control({ type: 'ready' }); state('waiting-for-peer'); void maybeStart();
    }
  }
  dc.onopen = () => {
    try {
      alive(); if (!permit) throw new Error('Unauthenticated connection');
      state('connected'); control({ type: 'hello', sessionHash: permit.sessionHash, party });
    } catch { fail('Unauthenticated connection'); }
  };
  dc.onbufferedamountlow = flush;
  dc.onclose = () => { if (stage !== 'complete') fail('Peer disconnected'); };
  dc.onerror = () => fail('Connection failed');
  function connectionChanged() {
    if(stopped || stage==='complete')return;
    const states=[pc.connectionState,pc.iceConnectionState];
    if(states.some(value=>value==='failed'||value==='closed')) {connectionNotice('ended');fail('Peer connection failed or closed');return;}
    if(states.includes('disconnected')) {
      if(!disconnectTimer) {
        connectionNotice('interrupted');
        // Do not extend on repeated disconnect events or reset private inputs.
        disconnectTimer=setTimeout(()=>fail('Peer disconnected beyond recovery window'),Math.min(disconnectGraceMs,Math.max(1,Number(s.expiresAt-now())*1000)));
      }
      return;
    }
    if(pc.connectionState==='connected' && (!pc.iceConnectionState || ['connected','completed'].includes(pc.iceConnectionState))) {
      hasConnected=true;clearTimeout(connectTimer);clearTimeout(disconnectTimer);disconnectTimer=undefined;
      connectionNotice('connected');flush();
    }
  }
  pc.onconnectionstatechange=connectionChanged;
  pc.oniceconnectionstatechange=connectionChanged;
  dc.onmessage = event => {
    if (stopped || stage === 'complete') return;
    try {
      alive(); if (!permit) throw new Error('Unauthenticated message');
      if (typeof event.data === 'string') {
        if (event.data.length > 1024) throw new Error('Control message too large');
        const m = JSON.parse(event.data);
        if (m.type === 'hello' && Object.keys(m).sort().join(',') === 'party,sessionHash,type') {
          if (gotHello || m.party !== 1 - party || m.sessionHash !== permit.sessionHash) throw new Error('Peer session mismatch');
          gotHello = true; state('authenticated'); sendReady();
        } else if (m.type === 'ready' && Object.keys(m).join(',') === 'type') {
          if (!gotHello || peerReady) throw new Error('Unexpected ready');
          peerReady = true; void maybeStart();
        } else if (m.type === 'result' && Object.keys(m).sort().join(',') === 'output,type') {
          if (!starting || peerOutput || !outputOK(m.output)) throw new Error('Unexpected result');
          peerOutput = m.output; finishIfAgreed();
        } else if (m.type === 'ack' && Object.keys(m).join(',') === 'type') {
          if (!localOutput || !peerOutput || gotAck) throw new Error('Unexpected result acknowledgement');
          gotAck = true; finishIfAgreed();
        } else throw new Error('Unexpected control');
      } else {
        if (!gotHello || !sentReady || !peerReady || peerOutput) throw new Error('Protocol data out of order');
        const frame = decodeFrame(event.data, recvSeq++); recvBytes += frame.data.length;
        if (recvBytes > MAX_BYTES) throw new Error('Receive limit exceeded');
        if (worker) worker.receive(frame.channel, frame.data);
        else {
          pendingBytes += frame.data.length;
          if (pendingBytes > 1024 * 1024) throw new Error('Early protocol queue exceeded');
          incoming.push(frame);
        }
      }
    } catch { fail('Peer message rejected'); }
  };
  async function localDescription(kind) {
    const desc = await (kind === 'offer' ? pc.createOffer() : pc.createAnswer());
    await pc.setLocalDescription(desc);
    if (pc.iceGatheringState !== 'complete') {
      await new Promise((done, bad) => {
        const timeout = setTimeout(() => { cleanup(); bad(new Error('ICE gathering timed out')); }, 30000);
        const check = () => { if (pc.iceGatheringState === 'complete') { cleanup(); done(); } };
        const cleanup = () => { clearTimeout(timeout); pc.removeEventListener('icegatheringstatechange', check); };
        pc.addEventListener('icegatheringstatechange', check); check();
      });
    }
    alive();
    const description = { type: pc.localDescription.type, sdp: pc.localDescription.sdp };
    assertPeerDescription(description, approval);
    return { version: 1, kind, session: s, approval, description };
  }
  return Object.freeze({ party, approval, result,
    get state() { return stage; },
    get progress() { return Object.freeze({ stage, sentBytes, receivedBytes: recvBytes,
      elapsedMs: computationStartedAt === undefined ? null : Math.max(0, (computationEndedAt ?? performance.now()) - computationStartedAt) }); },
    async offer() {
      try {
        alive(); if (party !== 0 || stage !== 'prepared') throw new Error('Offer unavailable');
        state('offering'); return await localDescription('offer');
      } catch (error) { fail('Cannot create offer'); throw error; }
    },
    async accept(signal) {
      try {
        alive(); if (remoteApplied || signal?.version !== 1 || signal.kind !== (party === 0 ? 'answer' : 'offer') ||
          signal.description?.type !== signal.kind || signal.approval?.party !== 1 - party ||
          sessionHash(signal.session, now()) !== sessionHash(s, now())) throw new Error('Invitation context mismatch');
        remoteApplied = true;
        const current = await publicClient.getBlock({ blockTag: 'latest' });
        const verified = await verifyEndpoint(s, signal.approval, publicClient, { blockNumber: current.number, now: now() });
        assertPeerDescription(signal.description, verified);
        peerApproval = Object.freeze({ ...signal.approval });
        const approvals = party === 0 ? [approval, peerApproval] : [peerApproval, approval];
        permit = await authorizeAttempt({ session: s, approvals, compiled, publicClient,
          blockNumber: current.number, store, now: now(), clock: now });
        alive();
        if(!hasConnected)connectTimer=setTimeout(()=>fail('Peer connection timed out; check STUN/TURN settings'),Math.min(connectTimeoutMs,Number(s.expiresAt-now())*1000));
        await pc.setRemoteDescription(signal.description);connectionChanged();
        if (party === 1) return await localDescription('answer');
        return null;
      } catch (error) { fail('Invitation rejected'); throw error; }
    },
    choose(mask) {
      alive(); if (!permit || !gotHello || accepts || sentReady || pc.connectionState!=='connected' || pc.iceConnectionState==='disconnected') throw new Error('Session not ready or choice already locked');
      if (!(mask instanceof Uint8Array) || mask.length !== 4 || mask.some(b => b > 1)) throw new Error('Invalid acceptance choices');
      accepts = mask.slice(); sendReady();
    },
    close() { if (stage === 'complete') { stopped = true; dispose(); } else fail('Private session cancelled'); },
  });
}
