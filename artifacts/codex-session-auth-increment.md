# Wallet-bound session authentication increment

Historical checkpoint. Account-code routing and the missing circuit read are
corrected in `codex-peer-connection-increment.md`; use that for current status.

Implemented 2026-11-17. No funds, real wallet signatures, deployments, publication,
messages to other people or live RPC queries were used in this increment.

## Implemented

- `src/session.mjs`: EIP-712 endpoint approvals include the complete nested public
  session, role and SHA-256 DTLS certificate fingerprint. The signing domain is
  **Private TapeOut Session**, separate from **Private TapeOut Settlement**.
  Approval to compute does not authorize a payment.
- Session terms bind chain, adapter, escrow, job, buyer/provider, token, payout
  destination, budget, prior payments, adapter nonce, fees/recipients, fallback
  authority, job expiry, four ordered cumulative gross payouts, circuit processor
  and ID, artifact digest, compiled program digest, backend/layout identity, fresh
  nonce and short expiry. Integer inputs reject JS numbers to avoid precision loss.
- Only the selected 39-NAND artifact and its canonical single-instance Bristol
  binary are accepted. Six inputs belong to each party, with five public output
  bits. A mutable caller-supplied digest cannot select an arbitrary program.
- `src/session-chain.mjs` checks the reference core and adapter at one numbered
  block. Wrong evaluator, hooks, final submission, changed payments/nonce/fees,
  payout destination, parties, token or expiry reject the attempt. The RPC chain,
  block freshness and block hash before/after the reads are checked. This still
  trusts the RPC; it is not a state proof or a cure for core admin/upgrade trust.
- EOA verification uses viem with the settlement contract's canonical 65-byte,
  low-s signature constraints. Deployed ERC1271 wallets use `isValidSignature` at
  the same block. Counterfactual ERC6492 signatures are not supported here.
- WebRTC SDP validation requires one data-only media section and signed SHA-256
  fingerprints, rejecting weak, conflicting or substituted fingerprints. It is
  a **validation component**, not an implemented or tested WebRTC connection.
- Fresh session nonces and each participant's two private coin bits use WebCrypto.
  The local integration harness generates private bits only after authentication.
- An atomic in-memory attempt store prevents concurrent reuse within one process.
  No invalid approval or stale job consumes the attempt. Expiry is rechecked after
  asynchronous verification. A production persistent store is still required.
- The application rejects a fallback authority equal to either participant's
  address. This does not establish that a differently addressed evaluator is
  independent, nor change the fallback's trusted complete/reject powers.

## Validation

`npm test`: **28 tests passed**, including 13 new session test groups. Those cover
real synthetic-key ECDSA signatures, mutation of every public field, wrong roles,
endpoint substitution, stale job states, concurrent replay, RPC mismatch/reorg,
program/layout substitution, expiry during verification, and signature encoding.
ERC1271 and chain responses in these tests are mocked; no real smart-wallet or
live-contract compatibility claim follows from them.

`npm run session:check`: **4 sessions / 8 WASM workers passed**, with synthetic
signed sessions, fresh local coin shares, simulated chain responses and in-memory
transport. Both parties' outputs match the independent oracle. The harness knows
both synthetic inputs and is not a production relay. See `session-wasm-report.json`.

`npm run session:build`: session module compiles for the browser as ESM. This does
not validate wallet prompts, IndexedDB, DTLS or any browser/device execution.
The earlier standalone browser engine harness remains available separately.

The current Solidity contract was not changed in this increment; its previous
32 active-adapter / 59 total test results remain the contract evidence.

## Dependency provenance

`viem@2.57.2` is an exact dependency with a transitive npm lockfile. Registry access
through npm failed; curl tarball downloads were incomplete. For this local run,
16 matching installed packages were copied from the existing another-workspace workspace
without modifying that workspace or running install scripts. The versions and
installed-tree hash are in `session-dependency-provenance.json`; **these local
copies have not been verified against registry tarball integrity**.

A normal clean environment should use `npm ci --ignore-scripts`. The alternative
`npm run session:prepare` verifies every locked tarball's SHA-512 and safely
extracts without install scripts; it has not completed a clean download here.
Before release, clean-install and rebuild; do not call the current copied tree
an independently verified dependency supply chain.

## Remaining work and boundaries

1. Bind actual WebRTC certificates to both signed approvals and gate all MPC
   traffic on that handshake. Validate two independently loaded browser pages.
   The SDP checker alone is not a secure channel. No relay or wallet UI is wired.
2. Add persistent atomic attempt storage and clear retry consent. Clearing local
   storage or negotiating a newly signed session is not prevented. Neither the
   store nor signature binding prevents probing, selective abort or refusal to pay.
3. Read the selected processor/circuit bytes and metadata from chain, compare
   them with the pinned artifact before presenting a session for signature.
   The current schema binds the circuit address/ID but does not read that circuit.
4. Build visible session-term review, wallet interaction, pending-claim handling
   and the separate payout signature flow. Recheck current state and expiry before
   computation, before payout signing and before sending a settlement transaction.
5. Neither the engine nor the integration is audited. Do not claim operator-blind
   production security, fair output delivery, automatic settlement or no leakage.

Claude's latest demand file was read. It proposes larger human/business escrow
rather than tiny agent jobs, but its sources/figures are explicitly not independently
reopened. No new market-size or willingness-to-pay claim is made here. No generic
agent marketplace or alternative payment contract was added.

## Primary technical references

- EIP-712 typed structured data; replay protection is an application responsibility:
  https://eips.ethereum.org/EIPS/eip-712
- viem typed-data recovery (EOA) and contract-aware verification documentation:
  https://viem.sh/docs/utilities/recoverTypedDataAddress
  https://viem.sh/docs/actions/public/verifyTypedData
- W3C WebRTC certificate fingerprints and transport authentication:
  https://www.w3.org/TR/webrtc/#dom-rtcdtlsfingerprint
