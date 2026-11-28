import { readFileSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';
import { sha256, zeroAddress } from 'viem';
import { toBristol } from '../../src/bristol.mjs';
import { CIRCUIT_DIGEST, BACKEND_DIGEST, RULE_ID, endpointTypedData } from '../../src/session.mjs';
// PUBLIC, synthetic test-only keys. Never fund these addresses.
export const accounts = [1, 2].map(i => privateKeyToAccount('0x' + i.toString(16).padStart(64, '0')));
export const addr = n => '0x' + n.toString(16).padStart(40, '0');
export const digest = n => '0x' + n.toString(16).padStart(64, '0');
export const NOW = 1_800_000_000n;
export const BLOCK = 100n;
const hex = readFileSync(new URL('../../artifacts/claude-posted-price-4.tapnet.hex', import.meta.url), 'utf8').trim();
export const circuit = { nIn: 12, nOut: 5, netlist: Uint8Array.from(Buffer.from(hex.slice(2), 'hex')) };
export const compiled = toBristol(circuit);
export function fixture() {
  return {
    chainId: 196n, adapter: addr(11), escrow: addr(12), jobId: 1n,
    client: accounts[0].address, provider: accounts[1].address, token: addr(13),
    payoutReceiver: accounts[1].address, budget: 1_000_000n, priorSettled: 0n,
    adapterNonce: 0n, jobExpiresAt: NOW + 3600n, platformFeeBP: 100n, evaluatorFeeBP: 100n,
    platformTreasury: addr(14), feeRecipient: addr(15), fallbackAuthority: addr(16),
    processor: addr(17), circuitId: 7n, circuitDigest: CIRCUIT_DIGEST, backendDigest: BACKEND_DIGEST,
    ruleId: RULE_ID, programDigest: sha256(compiled.binary), sessionNonce: digest(100),
    issuedAt: NOW, expiresAt: NOW + 600n, options: [0n, 250000n, 600000n, 1000000n],
  };
}
export async function approvals(s = fixture()) {
  return Promise.all(accounts.map(async (account, party) => {
    const dtlsFingerprint = digest(party + 200);
    return { party, dtlsFingerprint, signature: await account.signTypedData(endpointTypedData(s, party, dtlsFingerprint, NOW)) };
  }));
}
export function rpcFor(s = fixture(), overrides = {}) {
  return {
    getBytecode: async () => '0x',
    getChainId: async () => Number(s.chainId),
    getBlock: async ({ blockNumber }) => ({ number: blockNumber, timestamp: NOW, hash: digest(500) }),
    async readContract({ functionName, blockNumber }) {
      if (blockNumber !== BLOCK) throw new Error('Unpinned RPC read');
      if (Object.hasOwn(overrides, functionName)) return overrides[functionName];
      const map = {
        circuitInfo: [12, 5, 0, 39], netlist: hex,
        getJob: { client: s.client, provider: s.provider, paymentToken: s.token, payoutReceiver: zeroAddress,
          evaluator: s.adapter, hook: zeroAddress, status: 1, expiredAt: Number(s.jobExpiresAt),
          budget: s.budget, settledAmount: s.priorSettled },
        platformFeeBP: s.platformFeeBP, evaluatorFeeBP: s.evaluatorFeeBP, platformTreasury: s.platformTreasury,
        core: s.escrow, nonces: s.adapterNonce, feeRecipient: s.feeRecipient, fallbackAuthority: s.fallbackAuthority,
      };
      if (!(functionName in map)) throw new Error('Unsupported contract call');
      return map[functionName];
    },
  };
}
