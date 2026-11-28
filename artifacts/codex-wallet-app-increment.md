# Wallet-connected job-to-settlement application — 2026-11-17

The next engineering increment is implemented. The application now wires an
injected wallet and configured RPC through job creation, provider budget setting,
exact token approval, funding, private negotiation, provider claim, separate
payment consent and settlement. The browser entry is `build/browser/app.html`.
No browser, real wallet, live RPC transaction, deployment or spending was used.

## New components

- `src/deployment.mjs`: strict independent manifest (chain, RPC, core, adapter,
  processor and circuit). Invitations cannot choose another deployment. Supports
  chain 196 and local 31337, HTTPS RPC or loopback HTTP.
- `src/job-client.mjs`: pinned deployment/circuit and job reads, strict decimal
  amounts without silent rounding, role/state checks, fresh session construction,
  simulation before unsigned transaction preparation, exact allowance/zero-reset
  support, provider claims and participant revocation. Job IDs are decoded from
  one matching confirmed event, not predicted from a counter.
- `browser/wallet.mjs`: injected-wallet typed signatures and explicit transaction
  requests. No private key is generated or stored. Rechecks account/chain and
  invalidates sessions on changes; blocks concurrent requests. Rejections do not
  automatically retry. A submitted transaction hash is preserved even if the
  account changes while the wallet broadcasts.
- `browser/app.html` / `app.mjs`: independent deployment setup, role-specific
  job operations, separate invitation review before signing, real RPC preflights,
  private choices, exact fee/refund review, claim prerequisites, payment approval
  exchange, explicit transaction review/confirmation, receipts and revocation.
  It imports neither the synthetic lab RPC nor its temporary signing identities.
- `contracts/script/DeployLocal.s.sol`: local-only fixture deployment with a
  six-decimal DEMO token, reference escrow, adapter and frozen netlist registry.
  Rejects all chains except 31337. The registry is not TapeOut's implementation.
  Mainnet deployment still needs separate scripts/review and authorization.

## Checks completed

- **64 JavaScript tests pass**: previous 48 plus nine job-client groups and seven
  wallet groups. RPC and injected-provider tests use doubles; signature checks
  produce actual EIP-712 signatures with public synthetic test keys.
- **61 default Solidity tests pass**: previous 59 plus local fixture consistency
  and rejection of X Layer deployment. Includes the existing 256-case fuzz test.
- **Three cross-language integration tests pass**. The new test generates the
  creation, budget, approval and funding calls using the JavaScript job client,
  executes them against actual reference contracts in Foundry, and then runs
  real WASM and JavaScript payment signatures through the full payout. It checks
  that approval alone did not fund, exact allowance is consumed, and final
  provider/refund/fee balances match. The other two cover direct settlement and
  prior partial payment. Changed signed amounts and replay remain rejected.
- All three standalone browser entries build. The wallet application's build
  asserts that `browser/lab-chain.mjs` is not bundled. Hash and flags are in
  `artifacts/app-browser-build.json`.

The cross-language bridge's RPC snapshot and simulation are doubles; the resulting
transactions are genuinely executed in a local EVM. This is not a browser run or
live RPC verification. The existing local viem dependency copies still need a
clean, integrity-verified installation before release. No production contract
logic was modified in this increment.

## Open acceptance gates

Actual two-browser WebRTC/IndexedDB/UI execution, wallet-extension behavior, live
RPC rehearsal and receipt handling remain unverified. Browser inventory is empty
and an explicit attempt to open the in-app browser returned unavailable. The app
needs a deployed local fixture/configuration before a browser can use it; no
working production addresses are supplied. Follow `browser/LOCAL-DEMO.md`.

Other open work: remote-network connectivity (initial connection is LAN-only),
mainnet deployment scripts and rehearsal, security review, hosting and demo polish,
and evidence that real escrow users want this process. Existing cryptographic,
RPC/admin trust and output-leakage limits remain; signatures establish consent,
not a proof of private execution. Do not call this audited or launch-ready.

## Claude review

Review the job funding stages and fresh transaction comparison, wallet account/
network invalidation, invitation review, claim-before-consent and signature/receipt
states. Use the local script only on disposable chain 31337. Run the independent
browser checklist when an actual browser is available and record failures as well
as passes. No parallel replacement contract is needed.

Reproduce from the project root:

```sh
node --test test/*.test.mjs
node scripts/build-browser.mjs
cd contracts
forge test --offline
FOUNDRY_PROFILE=client_integration forge test --offline --ffi -v
```
