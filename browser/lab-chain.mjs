// Explicitly synthetic. Imported only by the engineering lab, never by the
// reusable peer/session modules. It makes NO RPC request and holds NO funds.
import { getAddress } from 'viem';
import { normalizeSession } from '../src/session.mjs';
import { stringifySignal } from './peer-wire.mjs';
import { CIRCUIT_DIGEST, PROGRAM_DIGEST, BACKEND_DIGEST, RULE_ID, freshNonce } from '../src/session.mjs';
const address = n => '0x' + n.toString(16).padStart(40, '0');
export function laboratorySession(client, provider, now = BigInt(Math.floor(Date.now() / 1000))) {
  return { chainId: 196n, adapter: address(11), escrow: address(12), jobId: 1n,
    client, provider, token: address(13), payoutReceiver: provider, budget: 1000000n, priorSettled: 0n,
    adapterNonce: 0n, jobExpiresAt: now + 3600n, platformFeeBP: 100n, evaluatorFeeBP: 100n,
    platformTreasury: address(14), feeRecipient: address(15), fallbackAuthority: address(16),
    processor: address(17), circuitId: 7n, circuitDigest: CIRCUIT_DIGEST, programDigest: PROGRAM_DIGEST,
    backendDigest: BACKEND_DIGEST, ruleId: RULE_ID, sessionNonce: freshNonce(),
    issuedAt: now, expiresAt: now + 1800n, options: [0n, 250000n, 600000n, 1000000n] };
}
export function laboratoryRPC(s, netlist) {
  const zero = address(0), blockNumber = 1n;
  return {
    getChainId: async () => 196,
    getBytecode: async () => '0x',
    getBlock: async () => ({ number: blockNumber, timestamp: BigInt(Math.floor(Date.now() / 1000)), hash: '0x' + 'a1'.repeat(32) }),
    async readContract({ functionName, blockNumber: requested }) {
      if (requested !== blockNumber) throw new Error('Unknown laboratory block');
      const values = {
        getJob: { client: s.client, provider: s.provider, status: 1, expiredAt: Number(s.jobExpiresAt),
          evaluator: s.adapter, budget: s.budget, hook: zero, paymentToken: s.token,
          settledAmount: s.priorSettled, payoutReceiver: s.provider },
        core: s.escrow, nonces: s.adapterNonce, feeRecipient: s.feeRecipient, fallbackAuthority: s.fallbackAuthority,
        platformFeeBP: s.platformFeeBP, evaluatorFeeBP: s.evaluatorFeeBP, platformTreasury: s.platformTreasury,
        circuitInfo: [12, 5, 0, 39], netlist,
      };
      if (!(functionName in values)) throw new Error('Unsupported laboratory call');
      return values[functionName];
    },
  };
}


// Used by the actual provider page before any signed session is accepted.
// Normalize BOTH sides; do not lowercase arbitrary hashes/signatures to compare.
export function validateLaboratoryInvitation(raw,participant,now=BigInt(Math.floor(Date.now()/1000))) {
  const session=normalizeSession(raw,now);
  if(session.provider!==getAddress(participant))throw new Error('Wrong participant');
  const expected=normalizeSession(laboratorySession(session.client,participant,session.issuedAt),now);
  for(const key of Object.keys(expected)) {
    if(key!=='sessionNonce' && stringifySignal(expected[key])!==stringifySignal(session[key]))throw new Error('Not this laboratory scenario');
  }
  return session;
}
