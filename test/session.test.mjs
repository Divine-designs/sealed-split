import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256, zeroAddress } from 'viem';
import { circuitDigest } from '../src/packages.mjs';
import { PROGRAM_DIGEST, CIRCUIT_DIGEST, normalizeSession, sessionHash, endpointTypedData, verifyEndpoint,
  assertPeerDescription, assertProgram, freshPrivateInput, freshNonce, authorizeAttempt, MemoryAttemptStore } from '../src/session.mjs';
import { assertJobSnapshot } from '../src/session-chain.mjs';
import { accounts, addr, digest, NOW, BLOCK, circuit, compiled, fixture, approvals, rpcFor } from './fixtures/session.mjs';
const options = { now: NOW, blockNumber: BLOCK, clock: () => NOW };

// Synthetic signatures only; no connected wallets or RPC requests.
test('both real ECDSA approvals authorize one attempt; simultaneous replay loses', async () => {
  const s = fixture(), signed = await approvals(s), store = new MemoryAttemptStore();
  const request = { session: s, approvals: signed, compiled, publicClient: rpcFor(s), store, ...options };
  const outcomes = await Promise.allSettled([authorizeAttempt(request), authorizeAttempt(request)]);
  assert.equal(outcomes.filter(v => v.status === 'fulfilled').length, 1);
  assert.match(outcomes.find(v => v.status === 'rejected').reason.message, /already attempted/);
  const permit = outcomes.find(v => v.status === 'fulfilled').value;
  assert.equal(permit.sessionHash, sessionHash(s, NOW));
  assert.ok(Object.isFrozen(permit.session.options));
  s.options[0] = 5n;
  assert.equal(permit.session.options[0], 0n);
});

test('every public session field affects approval; altered terms never reuse a signature', async () => {
  const s = fixture(), [signed] = await approvals(s);
  for (const key of Object.keys(s)) {
    const changed = { ...s };
    if (key === 'options') changed.options = [0n, 250001n, 600000n, 1000000n];
    else if (typeof s[key] === 'bigint') changed[key] = s[key] + 1n;
    else changed[key] = s[key].length === 42 ? addr(1000) : digest(1000);
    await assert.rejects(() => verifyEndpoint(changed, signed, rpcFor(changed), options), undefined, key);
  }
});

test('role swaps, endpoint substitution, wrong wallet, missing signatures and RPC chain mismatch fail', async () => {
  const s = fixture(), signed = await approvals(s);
  await assert.rejects(() => verifyEndpoint(s, { ...signed[0], party: 1 }, rpcFor(s), options), /rejected/);
  await assert.rejects(() => verifyEndpoint(s, { ...signed[0], dtlsFingerprint: digest(999) }, rpcFor(s), options), /rejected/);
  await assert.rejects(() => verifyEndpoint(s, { ...signed[0], signature: signed[1].signature }, rpcFor(s), options), /rejected/);
  await assert.rejects(() => verifyEndpoint(s, { ...signed[0], signature: '0x' }, rpcFor(s), options), /encoding/);
  await assert.rejects(() => verifyEndpoint(s, signed[0], { ...rpcFor(s), getChainId: async () => 1 }, options), /chain mismatch/);
  await assert.rejects(() => authorizeAttempt({ session: s, approvals: [signed[0], signed[0]], compiled,
    publicClient: rpcFor(s), store: new MemoryAttemptStore(), ...options }), /Both ordered/);
});

test('ERC1271 response must match magic value at pinned block; reverts fail closed', async () => {
  const s = fixture(); s.provider = addr(99); s.payoutReceiver = s.provider;
  const signature = '0x010203';
  const approval = { party: 1, dtlsFingerprint: digest(201), signature };
  const calls = [];
  const rpc = { ...rpcFor(s), getBytecode: async () => '0x6000', async readContract(call) { calls.push(call); return '0x1626ba7e'; } };
  const verified = await verifyEndpoint(s, approval, rpc, options);
  assert.equal(verified.participant, s.provider);
  assert.equal(calls[0].blockNumber, BLOCK);
  assert.equal(calls[0].address, s.provider);
  assert.equal(calls[0].args[1], signature);
  for (const value of ['0xffffffff', '0x1626ba7e00', undefined]) {
    await assert.rejects(() => verifyEndpoint(s, approval, { ...rpc, readContract: async () => value }, options), /rejected/);
  }
  await assert.rejects(() => verifyEndpoint(s, approval, rpcFor(s), options), /rejected/);
});

test('strict money, expiry, identity and circuit validation', () => {
  const s = fixture();
  const variants = [
    { budget: 1000000 }, { budget: '01' }, { budget: '-1' }, { budget: 1n << 256n },
    { client: zeroAddress }, { client: s.provider }, { payoutReceiver: s.adapter },
    { expiresAt: NOW }, { issuedAt: NOW + 1n }, { expiresAt: NOW + 1801n },
    { jobExpiresAt: NOW + 100n }, { evaluatorFeeBP: 10000n }, { circuitDigest: digest(3) },
    { options: [0n, 1n, 1n, 2n] }, { options: [0n, 1n, 2n, 1000001n] }, { unexpected: 'ignored?' },
  ];
  variants.forEach(v => assert.throws(() => normalizeSession({ ...s, ...v }, NOW)));
  const decimal = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'bigint' ? String(v) : v]));
  assert.equal(sessionHash(s, NOW), sessionHash(decimal, NOW));
  assert.equal(normalizeSession(s, NOW).circuitDigest, CIRCUIT_DIGEST);
  assertProgram(s, compiled, NOW);
  const binary = compiled.binary.slice(); binary[40] ^= 1;
  assert.throws(() => assertProgram(s, { ...compiled, binary }, NOW), /mismatch/);
  assert.throws(() => assertProgram(s, { ...compiled, inputBitsPerParty: [5, 7] }, NOW), /mismatch/);
});

test('stale funds, nonce, lifecycle, fees, payout, hook and expiry rejected before attempt is consumed', async () => {
  const s = fixture(), rpc = rpcFor(s), j = await rpc.readContract({ functionName: 'getJob', blockNumber: BLOCK });
  const changes = [
    { nonces: 1n }, { platformFeeBP: 101n }, { evaluatorFeeBP: 101n }, { platformTreasury: addr(99) },
    { core: addr(99) }, { feeRecipient: addr(99) }, { fallbackAuthority: addr(99) },
    ...[{ settledAmount: 800000n }, { budget: 1100000n }, { status: 2 }, { hook: addr(99) },
      { evaluator: addr(99) }, { expiredAt: Number(NOW + 100n) }, { payoutReceiver: addr(99) },
      { client: addr(99) }, { provider: addr(99) }, { paymentToken: addr(99) }].map(v => ({ getJob: { ...j, ...v } })),
  ];
  const signed = await approvals(s), store = new MemoryAttemptStore();
  for (const override of changes) {
    await assert.rejects(() => authorizeAttempt({ session: s, approvals: signed, compiled,
      publicClient: rpcFor(s, override), store, ...options }));
  }
  await authorizeAttempt({ session: s, approvals: signed, compiled, publicClient: rpc, store, ...options });
});

test('old RPC snapshot and reorganization are rejected', async () => {
  const s = normalizeSession(fixture(), NOW), rpc = rpcFor(s);
  await assert.rejects(() => assertJobSnapshot(s, { ...rpc, getBlock: async () => ({ number: BLOCK, timestamp: NOW - 121n, hash: digest(1) }) }, options), /snapshot/);
  let reads = 0;
  await assert.rejects(() => assertJobSnapshot(s, { ...rpc, getBlock: async () => ({ number: BLOCK, timestamp: NOW, hash: digest(++reads) }) }, options), /changed/);
});

test('signed certificate binding rejects substituted, weak and conflicting SDP fingerprints', () => {
  const endpoint = { dtlsFingerprint: digest(200) };
  const fp = digest(200).slice(2).match(/../g).join(':');
  const sdp = `v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 ${fp}\r\n`;
  assert.equal(assertPeerDescription({ type: 'offer', sdp }, endpoint), true);
  for (const bad of [sdp.replace(fp, fp.replace(/c8$/, 'c9')), sdp.replace('sha-256', 'sha-1'),
    sdp + 'a=fingerprint:sha-256 ' + '00:'.repeat(31) + '01\r\n',
    sdp + 'm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n', sdp.replace(/^a=fingerprint:.*$/m, '')]) {
    assert.throws(() => assertPeerDescription({ type: 'answer', sdp: bad }, endpoint));
  }
});

test('private coin bits and nonces use WebCrypto; acceptance inputs are copied', () => {
  const accepts = Uint8Array.of(1, 0, 1, 1), input = freshPrivateInput(accepts);
  assert.equal(input.length, 6); assert.ok(input.every(b => b === 0 || b === 1));
  accepts[0] = 0; assert.equal(input[0], 1);
  assert.match(freshNonce(), /^0x[0-9a-f]{64}$/);
  assert.throws(() => freshPrivateInput(Uint8Array.of(1, 2, 0, 1)));
  // Do not test random outputs for a particular distribution in a finite run.
});

test('session approval has a distinct signing domain and cannot authorize a payment', async () => {
  const s = fixture();
  const typed = endpointTypedData(s, 0, digest(200), NOW);
  assert.equal(typed.domain.name, 'Private TapeOut Session');
  assert.notEqual(typed.domain.name, 'Private TapeOut Settlement');
  assert.equal(typed.primaryType, 'Endpoint');
  const signature = await accounts[0].signTypedData(typed);
  assert.equal(typeof signature, 'string');
});


test('pinned program and circuit identities match the actual compiled artifact', () => {
  assert.equal('0x' + circuitDigest({ ...circuit, netlist: Buffer.from(circuit.netlist) }), CIRCUIT_DIGEST);
  assert.equal(sha256(compiled.binary), PROGRAM_DIGEST);
});

test('noncanonical EOA signatures rejected consistently with the settlement contract', async () => {
  const s = fixture(), [signed] = await approvals(s);
  const sig = signed.signature;
  const order = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  const highS = (order - BigInt('0x' + sig.slice(66, 130))).toString(16).padStart(64, '0');
  for (const signature of [sig.slice(0, 130), sig.slice(0, 66) + highS + (sig.endsWith('1b') ? '1c' : '1b')]) {
    await assert.rejects(() => verifyEndpoint(s, { ...signed, signature }, rpcFor(s), options), /rejected/);
  }
});

test('session that expires while RPC/signature checks are pending cannot start', async () => {
  const s = fixture();
  const signed = await approvals(s);
  await assert.rejects(() => authorizeAttempt({ session: s, approvals: signed, compiled,
    publicClient: rpcFor(s), store: new MemoryAttemptStore(), ...options, clock: () => s.expiresAt }), /expired during/);
});
