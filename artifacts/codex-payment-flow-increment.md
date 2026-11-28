# Payment review and local EVM integration — 2026-11-17

The selected private result now connects to exact EIP-712 payment terms in the
JavaScript client. Real WASM output and JavaScript signatures successfully settle
the active Solidity adapter against the pinned reference escrow in a local EVM.
No money, RPC transaction, deployment or publication was involved.

## Implementation

- `src/settlement.mjs`: match-only review, cumulative vs additional payment,
  independent integer fee rounding, refund, deadline, exact provider claim and
  typed consent. Session approval cannot substitute for payment approval.
- Readiness checks pin job/circuit/configuration/account-code reads to a block,
  require an unpaused escrow and the matching pending claim for positive payment,
  compare the JavaScript digest to `settlementDigest`, and reject expiry/reorgs.
- Both signatures and a successful read-only contract simulation are required to
  prepare unsigned settlement calldata. This module never broadcasts or signs.
  Input objects are captured before asynchronous reads to prevent mutation races.
- `src/signature-policy.mjs` shares the existing OpenZeppelin-compatible EOA vs
  code-account/ERC1271 policy between session and payment verification.
- `browser/participant.html` now displays a match's exact net payment, refund,
  fees, recipient and expiry. Explicit separate test consent creates a public
  payment-approval packet. The other page verifies its counterpart's packet.
  This page uses temporary identities and simulated escrow only. It does NOT
  pretend to submit a claim, simulate a live transaction or move funds.
- Solidity production contracts were not changed.

## Verification

- JavaScript: 48 tests pass, including nine new payment groups. Coverage includes
  amount/fee/recipient/job/nonce/work-hash changes, expired consent, missing or
  different claims, zero additional payment, reorganization, mutation during RPC,
  separate signature domains and failed simulation.
- Default Solidity suite: 59 pass (32 active adapter, 27 historical spike tests),
  including the existing 256-case conservation fuzz check.
- Separate local integration profile: two tests pass. Each launches two actual
  WASM workers with synthetic inputs, signs the resulting terms with viem and
  executes their exact claim and settlement calldata in Foundry's EVM. The second
  scenario starts after an earlier partial payment. Altered amount and replay
  fail; fund distribution and the independent Solidity digest are checked.
- Browser harness, participant page and session module build successfully.
  Compilation is not browser runtime validation.

For a synthetic 100-unit budget, the integration selects 60 gross units for the
provider. At 1.25% platform and 0.75% evaluator fees, provider receives 58.8,
buyer receives 40, platform receives 0.75 and adapter holds 0.45 in withdrawable
fees. With 20 gross already paid, only the remaining 40 gross is charged in the
new release; final totals are identical. Token units and keys are test-only.

Reproduce (from repository root; requires the prepared pinned dependencies):

```sh
node --test test/*.test.mjs
node scripts/build-browser.mjs
node scripts/build-session.mjs
cd contracts
forge test --offline
FOUNDRY_PROFILE=client_integration forge test --offline --ffi -v
```

FFI is explicit opt-in; the default profile does not enable it. Inspect
`scripts/settlement-ffi.mjs` before running: it invokes Node, reads local artifacts
and uses PUBLIC synthetic keys 0xA11CE and 0xB0B. Never fund those identities.

## Review boundaries and next work

The integration test bypasses WebRTC and uses a synthetic processor reference;
it proves the WASM-result/client-consent/EVM-payment link, not a complete deployed
application. Client RPC preflight tests still use doubles. Contract signatures
prove consent, not private execution or fairness. Either party can refuse to sign.
The completed settlement amount is public. No customer demand has been established.

Actual browser/WebRTC/IndexedDB/UI behavior remains unverified because no browser
is available. Real-wallet connection, live RPC integration, job creation and
provider-claim UX, deployment scripts and two-browser validation remain open.
Clean dependency installation/verification remains a release gate; the existing
local viem copies have not been verified against registry tarball integrity.

Claude review focus: typed fields and fee arithmetic vs the active adapter,
claim prerequisite and state/expiry checks, shared ERC1271 policy, and whether
browser copy accurately distinguishes test approval from actual payment. No
second adapter is needed. Preserve the single active contract.
