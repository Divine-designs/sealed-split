import { verifyTypedSigner } from './signature-policy.mjs';
import { assertJobSnapshot } from './session-chain.mjs';
import { getAddress, hashTypedData, sha256, stringToHex } from 'viem';

// Authentication only. These signatures NEVER authorize ConsentSettlement.settle.
export const CIRCUIT_DIGEST = '0xb9d4807555238350f210723743a43610101386354d9e755c368549b8b6bcb04b';
export const PROGRAM_DIGEST = '0x889f945fd1c718427bf1d3c93ba070b120577c27edd3177b29e9c75a83c6d89a';
export const BACKEND_DIGEST = '0xc7ec657c9055bffd7c9fc5f974e9bc7b81e5bdaf86eaa475c5c616d7122ffa85';
export const RULE_ID = sha256(stringToHex('hidden-posted-price-v1;A[accept0..3,coin0,coin1];B[accept0..3,coin0,coin1];out[found,onehot0..3];emp-wasm@0.3.2;mpc'));
const UINT_MAX = (1n << 256n) - 1n;
const ZERO = '0x' + '0'.repeat(40);
const addressFields = ['escrow', 'client', 'provider', 'token', 'payoutReceiver', 'platformTreasury', 'feeRecipient', 'fallbackAuthority', 'processor'];
const uintFields = ['jobId', 'budget', 'priorSettled', 'adapterNonce', 'jobExpiresAt', 'platformFeeBP', 'evaluatorFeeBP', 'circuitId', 'issuedAt', 'expiresAt'];
const hashFields = ['circuitDigest', 'backendDigest', 'ruleId', 'programDigest', 'sessionNonce'];
const fields = [...addressFields.map(name => ({ name, type: 'address' })),
  ...uintFields.map(name => ({ name, type: 'uint256' })),
  ...hashFields.map(name => ({ name, type: 'bytes32' })), { name: 'options', type: 'uint256[4]' }];
const SESSION_TYPES = { Session: fields };
const ENDPOINT_TYPES = { Session: fields, Endpoint: [
  { name: 'session', type: 'Session' }, { name: 'party', type: 'uint8' },
  { name: 'participant', type: 'address' }, { name: 'dtlsFingerprint', type: 'bytes32' },
] };
for (const types of [SESSION_TYPES, ENDPOINT_TYPES]) {
  for (const list of Object.values(types)) { list.forEach(Object.freeze); Object.freeze(list); }
  Object.freeze(types);
}
function uint(value, name) {
  if (typeof value !== 'bigint' && !(typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value))) throw new Error('Invalid integer: ' + name);
  const result = BigInt(value);
  if (result < 0n || result > UINT_MAX) throw new Error('Integer out of range: ' + name);
  return result;
}
function address(value) {
  const result = getAddress(value);
  if (result === ZERO) throw new Error('Zero address');
  return result;
}
function hash(value) {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(value) || /^0x0+$/.test(value)) throw new Error('Invalid hash');
  return value.toLowerCase();
}
function role(party) {
  if (party !== 0 && party !== 1) throw new Error('Invalid party');
  return party;
}
function nowSeconds() { return BigInt(Math.floor(Date.now() / 1000)); }

export function normalizeSession(raw, now = nowSeconds()) {
  now = uint(now, 'now');
  const expected = ['chainId', 'adapter', ...fields.map(f => f.name)];
  if (!raw || Object.keys(raw).length !== expected.length || expected.some(k => !(k in raw))) throw new Error('Invalid session fields');
  const s = { chainId: uint(raw.chainId, 'chainId'), adapter: address(raw.adapter) };
  for (const k of addressFields) s[k] = address(raw[k]);
  for (const k of uintFields) s[k] = uint(raw[k], k);
  for (const k of hashFields) s[k] = hash(raw[k]);
  if (!Array.isArray(raw.options) || raw.options.length !== 4) throw new Error('Exactly four options required');
  s.options = Object.freeze(raw.options.map(v => uint(v, 'option')));
  if (s.chainId === 0n || s.client === s.provider || s.payoutReceiver === s.adapter ||
      s.fallbackAuthority === s.client || s.fallbackAuthority === s.provider ||
      s.budget === 0n || s.priorSettled > s.budget || s.platformFeeBP + s.evaluatorFeeBP > 10000n) throw new Error('Unsupported job terms');
  if (s.issuedAt > now || s.expiresAt <= now || s.expiresAt <= s.issuedAt ||
      s.expiresAt - s.issuedAt > 1800n || s.expiresAt > s.jobExpiresAt) throw new Error('Invalid session lifetime');
  if (s.circuitDigest !== CIRCUIT_DIGEST || s.backendDigest !== BACKEND_DIGEST || s.ruleId !== RULE_ID || s.programDigest !== PROGRAM_DIGEST) throw new Error('Unsupported computation');
  s.options.forEach((v, i) => {
    if (v < s.priorSettled || v > s.budget || (i && v <= s.options[i - 1]) ||
        (v - s.priorSettled) * s.platformFeeBP > UINT_MAX ||
        (v - s.priorSettled) * s.evaluatorFeeBP > UINT_MAX) throw new Error('Invalid payout menu');
  });
  return Object.freeze(s);
}
function domain(s) { return { name: 'Private TapeOut Session', version: '1', chainId: s.chainId, verifyingContract: s.adapter }; }
export function sessionTypedData(raw, now) {
  const s = normalizeSession(raw, now);
  return { domain: domain(s), primaryType: 'Session', types: SESSION_TYPES,
    message: Object.fromEntries(fields.map(({ name }) => [name, s[name]])) };
}
export function sessionHash(raw, now) { return hashTypedData(sessionTypedData(raw, now)); }
export function endpointTypedData(raw, party, fingerprint, now) {
  const s = normalizeSession(raw, now);
  role(party);
  return { domain: domain(s), primaryType: 'Endpoint', types: ENDPOINT_TYPES, message: {
    session: sessionTypedData(s, now).message, party, participant: party === 0 ? s.client : s.provider,
    dtlsFingerprint: hash(fingerprint),
  } };
}

// Mirror pinned OpenZeppelin 5.6.1: code-less accounts use ECDSA; accounts
// with code (including EIP-7702) MUST use ERC1271, with no ECDSA fallback.
// A public client, connected to this chain and pinned to an explicit block, is
// required even for EOAs, so transport cannot silently choose a different chain.
// Counterfactual ERC6492 signatures are deliberately unsupported by this adapter.
export async function verifyEndpoint(raw, approval, publicClient, { now = nowSeconds(), blockNumber } = {}) {
  const s = normalizeSession(raw, now);
  approval = approval && Object.freeze({ ...approval });
  if (typeof blockNumber !== 'bigint' || blockNumber < 0n) throw new Error('Pinned verification block required');
  if (!approval || Object.keys(approval).sort().join(',') !== 'dtlsFingerprint,party,signature') throw new Error('Invalid endpoint approval');
  if (typeof approval.signature !== 'string' || !/^0x(?:[0-9a-fA-F]{2})+$/.test(approval.signature) || approval.signature.length > 32770) throw new Error('Invalid signature encoding');
  const typed = endpointTypedData(s, approval.party, approval.dtlsFingerprint, now);
  const valid = await verifyTypedSigner({ typed, signer: typed.message.participant, signature: approval.signature, publicClient, blockNumber });
  if (!valid) throw new Error('Endpoint signature rejected');
  return Object.freeze({ party: approval.party, participant: typed.message.participant,
    dtlsFingerprint: typed.message.dtlsFingerprint, sessionHash: sessionHash(s, now), blockNumber });
}

// Accept only one data-channel media section, one strong fingerprint, no audio /
// video, and no conflicting session/media fingerprint. Call BEFORE accepting SDP;
// the WebRTC DTLS implementation must subsequently verify the peer certificate.
export function assertPeerDescription(description, authenticatedEndpoint) {
  if (!description || !['offer', 'answer'].includes(description.type) || typeof description.sdp !== 'string' ||
      description.sdp.length > 65536) throw new Error('Invalid peer description');
  const lines = description.sdp.split(/\r?\n/);
  const media = lines.filter(l => l.startsWith('m='));
  if (media.length !== 1 || !/^m=application [1-9][0-9]* UDP\/DTLS\/SCTP webrtc-datachannel$/.test(media[0])) throw new Error('Unsupported media');
  const fingerprints = lines.filter(l => l.startsWith('a=fingerprint:'));
  if (!fingerprints.length) throw new Error('Missing DTLS fingerprint');
  const expected = hash(authenticatedEndpoint.dtlsFingerprint);
  for (const line of fingerprints) {
    const match = /^a=fingerprint:sha-256 ((?:[0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2})$/.exec(line);
    if (!match || ('0x' + match[1].replaceAll(':', '').toLowerCase()) !== expected) throw new Error('Peer certificate mismatch');
  }
  return true;
}

export function assertProgram(raw, compiled, now) {
  const s = normalizeSession(raw, now);
  if (!(compiled.binary instanceof Uint8Array) || sha256(compiled.binary) !== s.programDigest ||
      compiled.inputBitsPerParty?.join(',') !== '6,6' || compiled.outputCount !== 5 || compiled.copies !== 1) throw new Error('Program/layout mismatch');
}
export function freshNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return '0x' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
export function freshPrivateInput(accepts) {
  if (!(accepts instanceof Uint8Array) || accepts.length !== 4 || accepts.some(v => v > 1)) throw new Error('Invalid acceptance mask');
  const coin = crypto.getRandomValues(new Uint8Array(1))[0];
  return Uint8Array.of(...accepts, coin & 1, (coin >> 1) & 1);
}

// In-memory process-local replay guard for tests. Production must supply an
// atomic persistent store. Neither prevents new sessions or strategic aborts.
export class MemoryAttemptStore {
  #used = new Set();
  async claim(id) { if (this.#used.has(id)) return false; this.#used.add(id); return true; }
}
export async function verifyRunContext({ session, approvals, compiled, publicClient, blockNumber,
  now = nowSeconds(), clock = nowSeconds }) {
  const s = normalizeSession(session, now);
  assertProgram(s, compiled, now);
  if (!Array.isArray(approvals) || approvals.length !== 2 || approvals[0]?.party !== 0 || approvals[1]?.party !== 1) throw new Error('Both ordered endpoint approvals required');
  if (typeof blockNumber !== 'bigint' || blockNumber < 0n) throw new Error('Pinned verification block required');
  const snapshot = await assertJobSnapshot(s, publicClient, { blockNumber, now: uint(now, 'now') });
  const peers = await Promise.all(approvals.map(a => verifyEndpoint(s, a, publicClient, { now, blockNumber })));
  if (peers[0].dtlsFingerprint === peers[1].dtlsFingerprint) throw new Error('Distinct endpoint certificates required');
  const id = sessionHash(s, now);
  if ((await publicClient.getBlock({ blockNumber })).hash !== snapshot.blockHash) throw new Error('Chain snapshot changed during signature checks');
  if (uint(clock(), 'current time') >= s.expiresAt) throw new Error('Session expired during verification');
  return Object.freeze({ session: s, sessionHash: id, peers: Object.freeze(peers) });
}

export async function authorizeAttempt({ store, ...context }) {
  const verified = await verifyRunContext(context);
  if (!(await store.claim(verified.sessionHash))) throw new Error('Session already attempted');
  return verified;
}
