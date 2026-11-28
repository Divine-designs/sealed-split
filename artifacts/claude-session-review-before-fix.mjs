// Claude's review of the session-authentication increment (2026-11-17). No source file is modified.
// A passing test here means the limitation was DEMONSTRATED, not fixed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyEndpoint } from '../src/session.mjs';
import { fixture, approvals, rpcFor, NOW, BLOCK } from './fixtures/session.mjs';

// FINDING. src/session.mjs says it mirrors the settlement contract's signature rule. It does not.
//   Contract (OpenZeppelin SignatureChecker 5.6.1, pinned in .research/settlement-deps):
//       signer has code  -> ERC-1271 ONLY;   signer has no code -> ECDSA.
//   Session check (verifyEndpoint):
//       try ECDSA first, whatever the signer is; it never asks whether the signer has code.
// So for a participant whose address carries code that does not answer ERC-1271 for a plain key signature
// (for example an EOA with an EIP-7702 delegation; such delegations exist on X Layer mainnet), the session is
// AUTHORISED here, the private computation runs and its result is revealed, and then the same key's settlement
// signature is REJECTED on chain (contracts/test/ConsentSettlement.t.sol,
// test_code_without_valid_1271_does_not_bypass_provider_signature). The split can never be paid.
test('review: an endpoint approval is accepted by ECDSA without ever checking whether the signer has code', async () => {
  const s = fixture();
  const signed = await approvals(s);
  const asked = [];
  const rpc = {
    ...rpcFor(s),
    // What a code-carrying, non-ERC-1271 participant looks like to a client that bothers to look:
    getCode: async (...a) => { asked.push(['getCode', a]); return '0xef0100' + '11'.repeat(20); },
    getBytecode: async (...a) => { asked.push(['getBytecode', a]); return '0xef0100' + '11'.repeat(20); },
    readContract: async (call) => { asked.push(['readContract', call.functionName]); throw new Error('no isValidSignature here'); },
  };
  const provider = await verifyEndpoint(s, signed[1], rpc, { now: NOW, blockNumber: BLOCK });
  assert.equal(provider.participant, s.provider);          // the session accepts the provider...
  assert.deepEqual(asked, []);                             // ...having asked the chain nothing about that address
});
