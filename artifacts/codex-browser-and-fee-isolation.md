# Browser preparation and fee isolation — 2026-11-17

No spending, live transaction, hosting publication, outreach or real wallet
signature occurred. Codex remains responsible for application code and final
deployment scripts. Claude's fork measurements remain research input to those
scripts; we did not duplicate or independently rerun the fork in this increment.

## Claude's fork result received

Read `claude-tapeout-route-and-cost.md` and the append-only Claude log. It records
the existing-processor route, 39-gate mint/tape-out fees, gas, fork block and all
4,096 comparisons against TapeOut's evaluator. Treat those as Claude's measured
fork results, not a mainnet deployment or an independently refreshed price quote.
The actual chosen processor, current fees, wallet compatibility and total gas
must be rechecked by the final deployment script before funding/approval.

## Fee-freeze finding fixed

Reproduced Claude's freeze-plus-dust test before editing. Original test preserved
at `claude-fee-freeze-review-before-fix.t.sol`.

Removed automatic fee sweeping from `settle` and `decideFallback`. The evaluator
fee is collected separately through the existing permissionless `sweepFees` to
the immutable recipient. This is preferable to swallowing failed transfers in
the settlement transaction: no fee-transfer call or fee-balance read is needed
on the principal path. A frozen fee recipient cannot block settlement by sending
dust to the adapter. Failed fee collection remains retryable after an unfreeze.
The core's own platform-fee and token/recipient restrictions still apply.

Three positive regressions cover settlement with nonzero fees, fallback payment,
and fallback refund when the fee recipient is frozen and adapter dust exists.
**32 active-adapter tests pass**, including the 256-run conservation fuzz test.
There are also 27 retained tests of the retired spike: **59 total**, not 59 distinct
safety checks of the active adapter. Source/provenance and full output are in
`settlement-build-provenance.json` and `settlement-test-results.txt`.

## WebAssembly engine implemented and exercised

Pinned the published `emp-wasm@0.3.2` archive by SHA512 integrity and the used files
by SHA256. Kept its MIT notice. `browser-dependency-lock.json` records the pin.
This is the unmodified published worker/WASM; no C++ rebuild or audit is claimed.

The direct worker API is enough for our existing TapeOut circuit, so the additional
`mpc-framework`/`emp-wasm-engine` circuit-authoring wrappers are not used. The
cryptography is not reimplemented. The general MPC backend path (`mode: 'mpc'`)
is explicit because the dependency itself defaults to it to avoid its documented
specialized 2PC FEQ issue on large circuits.

Implemented:
- Pure NAND-to-Bristol conversion with constants and contiguous final outputs.
- Exhaustive original-vs-converted and batch-layout checks over all 4,096 inputs.
- Binary encoding comparison against the dependency's independent Bristol parser.
- Browser Worker lifecycle/transport adapter with queue limits, role/channel
  checks, timeouts, cancellation, output-shape checks and suppressed raw logs.
- A self-contained browser test page in `build/browser/index.html`, no network,
  wallet, remote relay or account needed. This is a technical harness, not product UI.

**Execution completed in Node:** the exact browser worker source ran through
Node worker_threads on all 4,096 cases. Testing batched 64 independent copies
per session: **64 sessions, 128 worker executions**, about 65.5 seconds overall.
The eight single-copy smoke cases also passed. Five boundary checks cover wrong
input length, nonbinary input, a corrupted transport frame (honest party rejected),
explicit transport cancellation and an invalid channel. Reports:
`wasm-node-report.json`, `wasm-node-boundary-report.json`.

These Node results do not validate browser execution, remote identity, WebRTC,
device isolation, repeat-attempt policy, malicious security or production privacy.
The synthetic harness knows both participants' inputs; each worker gets only its
own inputs. Batch tests are not 4,096 independent sessions.

## Actual browser validation still open

The browser automation inventory is empty and IAB is unavailable. A local
headless Chrome launch failed before a page could be opened; a loopback listener
is also denied in this execution environment. No actual browser pass is claimed.
The owner was asked to open `build/browser/index.html`, click **Run eight cases**,
and return the displayed report. Then run **Run all 4,096 cases** if it succeeds.

Alternatively, a connected controllable browser would allow automated validation.
Do not mark the 21 Nov browser milestone complete based on Node results. Wallet
session binding, authenticated participant transport and the actual product UI
are still subsequent work, not part of this harness.
