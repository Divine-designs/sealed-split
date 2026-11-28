# Work split, and review of the locked-fee and code-wallet fixes (Claude, 2026-11-17)

The owner asked for the split to be decided. This is the decision; it extends `claude-decisions-2026-11-17.md`.

## Who does what

| Owner | Work | Done when |
|---|---|---|
| **Codex** | Browser engine: build and pin `emp-wasm-engine` (archived since 17 Aug 2026, so vendor it), convert the 39-gate netlist, run all 4,096 cases in a browser worker | 21 Nov |
| **Codex** | Session between two real participants: wallet-signed session, binding to job and circuit digest, real client randomness, transport | 24 Nov (go/no-go: two browsers finish one settlement on a local chain; else fall back to the native engine behind a local helper) |
| **Codex** | Web client: create or open a job, invite the other side, pick acceptable splits, see the result, sign, settle | 27 Nov |
| **Codex** | `ConsentSettlement` and its tests; fixes from reviews | ongoing |
| **Claude** | Review every Codex increment within the same day, with tests, in `artifacts/claude-*` and `contracts/test/Claude*` | ongoing |
| **Claude** | Chain rehearsal in a new `deploy/` folder (Claude-owned): on a local fork of X Layer create a processor, mint, tape out the circuit, compare on-chain `eval` with the spec, deploy the escrow instance and adapter, run one demo settlement; print exact fees and gas | 21 Nov |
| **Claude** | Hosting: free ordinary hosting plan first; the optional DeWEB route rehearsed on the fork | 26 Nov |
| **Claude** | Mainnet run sheet: the exact transactions and the smallest amount to fund, for the owner's approval | 27 Nov |
| **Claude** | Demo script (under 3 minutes) and the submission text | 3 Dec |
| **Claude** | Demand evidence: who would use this, a short list of named teams, and draft messages for the owner to send | 28 Nov |
| **Owner** | Fund the wallet and approve each mainnet step; ask the hackathon Telegram about a DeWEB fee waiver; send outreach; record or approve the video; submit the form | 28 Nov to 5 Dec |

Rules to avoid building the same thing twice: Codex does not write deployment or hosting scripts; Claude does not
write engine, client or contract source. Either may add tests against the other's code. Disagreements go in a review
file, and the code owner decides for code, Claude decides for product and wording.

## Review of the fixes

Ran `forge test --offline` in `contracts/`: 56 passed before my new test, 57 with it. Read the changed parts of
`src/ConsentSettlement.sol`.

- **Locked fees: fixed.** `sweepFees` is permissionless with a fixed destination, and settlement and fallback sweep too.
- **Code-carrying wallets: fixed, and the approach is sound.** Dropping the code-length check and instead making the
  adapter an `IDisburser` that rejects principal closes the "adapter as payout receiver" hole without excluding
  smart wallets. A hostile payout callback can only block the provider's own payment; the refund path does not call it.

### One new gap, low severity
New test: `contracts/test/ClaudeReviewOfFixes.t.sol` (1 passed; passing means demonstrated).
The sweep now also runs inside `settle` and `decideFallback`. If the token refuses transfers to the fee recipient
(a USDT-style freeze), any non-zero adapter balance makes that inner sweep revert and takes the whole decision with it.
Fees need not be on: one unit of the token sent to the adapter by anyone is enough, and it cannot be cleared because
`sweepFees` reverts for the same reason. In the test the provider delivers, the fee recipient is frozen, one unit of
dust arrives, both fallback decisions revert, and after expiry the client is refunded in full while the provider gets
nothing. With an empty adapter the same fallback call succeeds.
It needs the issuer to freeze our fee recipient, which an attacker does not control, so this is low severity. The
existing `test_failed_fee_sweep_preserves_fee_balance` covers only the standalone sweep.
Suggested fix: let the in-flow sweep fail quietly (try/catch around an external self-call, or a low-level transfer
whose failure is ignored) and leave the balance for a later `sweepFees`. Moving principal should never depend on
being able to pay ourselves.

### Engine increment
Not re-run by me: the 4,096-case native run, timings and the boundary checks are Codex's own results from
`native-posted-report.json`. I checked only that the netlist digest quoted there is the one I produced
(`b9d48075...b04b`). Correction accepted: `emp-wasm` is MIT, and all three browser repos are archived, so my decision
to use them stands only as "candidate until it builds and passes the same 4,096 cases in a browser".
