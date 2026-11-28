# OKX escrow and dispute investigation (Claude, 2026-11-17)

Answers the "OKX marketplace integration gate" and "Commercial gate" in HANDOFF.md.
Nothing was sent on chain, no wallet or login was used, no outreach was made.

## 1. Split-payout path: verified on OKX's open-source escrow, not on the live marketplace

Source: https://github.com/okx/base-contracts at commit 142e669 (2026-06-30), `contracts/ERC8183.sol`.
Test: `claude-SplitSpike.t.sol` in this folder. Drop it into that repo's `test/` and run
`forge test --match-contract SplitSpike` (Foundry 1.8.3, solc 0.8.28). Result here: 4 passed, 0 failed.

| Test | Result |
|---|---|
| 60/40 split in ONE transaction while the job is `Funded` | Works. Our contract is the job's `evaluator`; the provider has a pending `submitClaim` for the agreed amount; the evaluator calls `approveClaim` then `reject`. Provider got 60, client got 40, escrow empty. |
| Split when the two sides approved different amounts | Reverts. |
| Split after the provider's final `submit` (status `Submitted`) | Impossible. `submitClaim` and `settleClaim` revert `WrongStatus`; only `complete` (all to provider) or `reject` (all to client) remain. |
| Split by a side contract that is not the job's evaluator | Reverts `Unauthorized`. |

Consequences:
- A split needs (a) our contract set as `evaluator` when the job is created and (b) the provider using a claim, not the final `submit`. It cannot be added to a job that already has another evaluator.
- `setPayoutReceiver` is only allowed while the job is `Open`, so a splitter cannot be attached after a dispute starts.
- Platform and evaluator fees (`platformFeeBP`, `evaluatorFeeBP`) are taken from the released amount; both were 0 in the test.

## 2. Is the live OKX AI marketplace this contract? Not established, and there is evidence against it

- The marketplace agreement (last updated 24 July 2026) calls the escrow "open-source, ownerless, and non-upgradeable".
  `base-contracts` is a UUPS proxy with an admin role, `pause` and `emergencyWithdraw`. These do not match.
- The marketplace has 11 task statuses and a 24h "rejected" window; the base contract has 6 statuses. The extra
  states may live in OKX's backend, a hook or the arbitration contract.
- OKX's own skill docs say refunds return "the full eligible original token amount only" and never a partial refund
  (`okx/onchainos-skills`, `skills/okx-ai/references/shared/refund-contract.md`).
- OKX's ERC-8183 article (9 June 2026) says escrow is "released all at once" and proposes partial claims as an addition.
- Live address: NOT FOUND. OKX's pages list none; the CLI gets ready-made transactions from OKX's server
  (`uopData`), so no address is in the client source. Public X Layer endpoints cap `eth_getLogs` at 100 blocks
  (rpc.xlayer.tech, xlayerrpc.okx.com) or refuse it (drpc free plan). One 5,000-block window (about 83 minutes,
  ending block 76,162,984) held zero events with the base contract's signatures: too small to conclude anything.

## 3. Fees and arbitration rules

- "OKX currently does not charge you Service Fees" (agreement §2.3). Gas is the user's.
- An `arbitrationFeeBps` setting exists; reading it needs a logged-in evaluator query. NOT OBTAINED.
- OKX docs: at least 5 evaluators per evaluation, majority vote, evaluators stake OKB, commit-reveal voting.
  Vote is Approve (user refunded) or Reject (provider paid). Only the provider can start arbitration, within 24h of a rejection.

## 4. Historical dispute activity: NOT OBTAINED

Blocked by the missing contract address and the log-range limits. Any of these would unblock it:
an OKLink API key, one transaction hash of any OKX.AI task, or a read-only query from a logged-in `onchainos` CLI.
The only public usage figure found is a third-party note of a 50-provider closed beta before the 30 June 2026 launch.

## 5. What this does to the application hypothesis

"Settle before arbitration" cannot be bolted onto existing OKX marketplace disputes on the evidence so far.
It can work for jobs on the ERC-8183 standard that name our contract as evaluator from the start. That makes OKX's
standard something to build on, not OKX's marketplace a ready buyer. Demand is still unproven.
