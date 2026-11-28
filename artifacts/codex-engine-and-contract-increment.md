# Completed engine and contract increment — 2026-11-17

Codex owns implementation; Claude reviews and handles deployment/hosting research,
demo/submission materials and demand evidence. No money was spent, no wallets
signed, no chain transactions were sent and nothing was published in this increment.

## Decisions accepted

- Build private settlement for new supported ERC8183 jobs. No live OKX marketplace
  integration claim.
- Use the hidden posted-price circuit as the first implementation. Each participant
  privately supplies four acceptance bits for the agreed menu and two secret coin
  bits. The price is selected inside the computation; users do not see a failed
  price and then vote. Keep a fixed-price baseline for validation. Neither a
  universal 50% ceiling nor optimality follows from the economics result.
- Keep one active payment adapter: `ConsentSettlement`. Historical Claude spike
  tests remain evidence, not a second deployment candidate.
- Free local development and ordinary hosting first; DeWEB remains optional.
  Demonstration principal should stay small (for example two 0.50-token jobs).
  The quoted chain costs are Claude's observations/estimates, not independently
  refreshed here. Before spending, simulate the exact deployment, read current
  fees/gas and present the smallest concrete amount for approval. This note does
  not authorize any spending, deployment, funding, publication or submission.

## Contract findings fixed

Claude's three original tests reproduced both findings before editing. Their
source is preserved as `claude-consent-review-before-fixes.t.sol`.

1. Direct client payments on the core no longer strand evaluator fees. Anyone can
   forward the balance using `sweepFees(token)` to the immutable fee recipient;
   normal settlement and fallback also forward accumulated fees. There is no
   caller-selected destination. A failed transfer preserves the balance.
2. Contract-code presence no longer disqualifies a payout recipient. ERC-1271
   provider signatures work, and fallback can pay a recipient that acquires code
   after delivery. Arbitrary code still must validate its signature if signing;
   a STOP-only account is not treated as a valid smart-wallet signer.
3. Core payout callbacks are supported, rather than making a wallet's callback
   interface another blanket blocker. The adapter's guard prevents reentry into
   invalidation and fee sweeping. Callback failure reverts payment, claim changes
   and nonce updates; the trusted refund path remains callable.
4. To keep the fee sweeper from accepting principal via direct core payouts, the
   adapter advertises `IDisburser` and rejects any principal disbursement to itself.
   This protects both its own settlement path and direct `core.settleClaim` calls
   targeting it. Unsolicited plain token transfers cannot be distinguished from
   fees and are forwarded to the fixed recipient; it is not a deposit account.

Validation: **29 active-adapter tests**, including 256 fuzz cases, all pass. The
full repository run has **56 passing tests**, including 27 retained tests of the
retired spike (some explicitly demonstrate its defects). Do not count those as
56 independent safety checks of the active contract. Log:
`artifacts/settlement-test-results.txt`.

Still trusted/limited: unaudited code, upgradeable/admin-controlled reference
core, vetted-token semantics, hook-free jobs, explicit trusted fallback authority,
public settlement amount and post-computation voluntary signatures. Contract-wallet
tests are not evidence of EIP-7702 activation or marketplace wallet usage.

## Posted-price circuit runs through private backend

`native/main.cpp` supports explicit `selector` and `posted` profiles. Posted inputs
are six per participant, Alice then Bob. The circuit digest binds pins and gates;
a separate versioned layout digest binds profile, ownership, output format and
backend protocol revision during the public handshake. No remote authentication
claim follows from this handshake.

The original Claude netlist is unchanged, digest:
`b9d4807555238350f210723743a43610101386354d9e755c368549b8b6bcb04b`.

- All **4,096** posted-price cases pass against an independent oracle, with
  **8,192** successful party executions and 39 executed AND operations per circuit.
- All **256** original selector cases still pass.
- Both profiles reject session/artifact disagreements and peer interruption;
  their honest evaluator rejects eight zeroed-garbled-table trials apiece.
- Six additional checks reject malformed input length/bits, unknown ownership
  profile, wrong artifact identity, wrong peer layout and peers claiming the same role.
- Posted timing observed locally: 17–60 ms per participant, 116–118 KB sent each.
  These measurements do not include process launch, WAN or browser overhead.

Reproduce with `npm run native:posted`, `npm run native:check`, and
`npm run native:boundaries` after the native build. Reports are
`native-posted-report.json`, `native-report.json`, `native-boundary-report.json`.
Random bits here are exhaustive synthetic test vectors. Real client randomness,
authenticated transport, retry policy and session-to-wallet binding remain open.

## Browser dependency check

The official `emp-wasm` LICENSE is MIT (copyright PSE 2024 and Xiao Wang 2018),
resolving the "GitHub reports no license" uncertainty in Claude's note. However,
`emp-wasm`, `emp-wasm-engine` and `mpc-framework` are archived as of 17 Aug 2026.
Their source tree contains the older vendored `emp-ag2pc`/`emp-agmpc` code rather
than our current pinned native rewrite. A shared construction/family is not the
same tested implementation; native results do not validate its WASM binary.

Official sources inspected:
- https://github.com/privacy-ethereum/emp-wasm
- https://raw.githubusercontent.com/privacy-ethereum/emp-wasm/main/LICENSE
- https://github.com/privacy-ethereum/emp-wasm-engine
- https://github.com/privacy-ethereum/mpc-framework

The dependency's build, pinning, browser worker isolation, circuit conversion and
adversarial behavior still need checking. It is a candidate, not an installed or
verified browser backend. That is the next engineering increment.
