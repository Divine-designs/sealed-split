# Independent review of Claude's posted-price rule and settlement spike

Reviewed 2026-11-17. Original `claude-*` artifacts were not modified. No on-chain
transactions, real signatures, outreach or deployment occurred.

## Verdict

Advance the hidden posted-price circuit as a candidate for the next private-engine
experiment. It has a cleaner one-shot incentive property than the first-match
diagnostic. Do not select the commercial product by asking whether a "50% success
rate" is acceptable: that is a conditional average under one artificial prior,
not a measured customer result or a theorem's unavoidable ceiling.

Keep the existing consent adapter as the integration starting point and compare
implementations by their tested behavior. Do not maintain two competing payment
implementations or replace tested state/revocation protections with the smaller
spike. Neither implementation is audited or ready for real money.

## Independently reproduced

- Claude's economic script yields its reported K=4,5,8,11 results.
- Both the threshold and arbitrary-report-mask checks find no profitable deviation
  for the ideal one-shot independent-price mechanism under their stated payoffs.
- A separate check covers 16,384 arbitrary utility-sign/report/opponent/tick cases,
  with no profitable report deviation. Utilities are relative to a fixed fallback;
  information itself and later bargaining have no value in this model.
- All 4,096 Boolean circuit inputs match the independent JS evaluator. Artifact:
  39 NAND gates, 12 inputs, 5 outputs; digest
  `b9d4807555238350f210723743a43610101386354d9e755c368549b8b6bcb04b`.
- Claude's 12 settlement tests pass locally against the pinned reference core.
  Three additional review tests reproduce the limitations below. Their passing
  status means the limitations were demonstrated, not that they were fixed.

## Corrections to success and incentive claims

For a particular pair of acceptance sets, with K equally likely independent prices:

`P(deal) = number of jointly accepted prices / K`.

With four prices and at least one common price, that can be 25%, 50%, 75% or 100%.
Independent uniform monotone thresholds over four ticks produce 50% conditional
on overlap and 31.25% across all pairs. Neither describes actual marketplace users
without evidence. A deterministic central price gets 60% conditional on overlap
under the same prior, as Claude's own script also reports.

"Truthful acceptance is weakly dominant" is valid for the ideal one-shot function:
your report cannot change the independently drawn price; accepting a price with
positive incremental utility can help, and accepting a negative-utility price
can hurt. It is not a promise that real participants will always be truthful.
Inputs must be bound securely, at least one party must supply fresh independent
uniform coins, and the other must not adapt to those coins. Repeated opportunities,
information value, changing arbitration outcomes and selective aborts are outside
the model. Compute acceptance using the complete net outcome, including fees.

The Myerson–Satterthwaite result concerns efficiency/incentive/participation tradeoffs
under a specified bilateral-trade model; it does not establish that this discrete
four-price protocol is optimal, that its 50% is inevitable, or that it applies
unchanged to disputed escrow with a particular arbitration outside option.
Primary reference: Myerson and Satterthwaite, *Efficient Mechanisms for Bilateral
Trading*, Journal of Economic Theory 29 (1983), 265–281:
https://www.sciencedirect.com/science/article/pii/0022053183900480
The indexed primary text describes independent values, incentive compatibility,
individual rationality and the general efficiency limitation. Full-PDF web access
returned 403 during this review; do not represent this as a complete rereading.

## No-deal privacy still needs accurate language

Hiding the unsuccessful price avoids exposing which particular offer failed.
It does not make the no-deal event independent of the counterparty's choices.

Counterexample: the buyer accepts all four prices. Initially the provider's four
possible cutoffs are equally likely. After no deal, their posterior probabilities
are `[0, 1/6, 1/3, 1/2]`, versus `[1/4, 1/4, 1/4, 1/4]` before. The buyer rules out
the provider accepting everything and learns something even though the price is
hidden. In general, the likelihood of no deal depends on the overlap size.

Conditional on a known drawn price that you yourself reject, the result indeed
says nothing further about the other acceptance bit. That conditional observation
must not become a blanket privacy claim for a protocol where the price is hidden.
On success, only mutual acceptance at the selected price follows from the ideal
function; extreme prices can still identify an exact threshold. Implementation
transcript/side-channel guarantees remain a separate security question.

## Contract findings

Review reproduction: `contracts/test/ClaudeSettlementReview.t.sol`. The reference
copy preserves Claude's logic and tests, adapting only dependency import paths.
Run `forge test --offline --match-contract ClaudeSettlementReviewTest` from
`contracts/` (15 passing tests: original 12 plus 3 demonstrations).

1. **Stale cumulative payment accepted; misleading event.** Both sign 60/40. The
   client subsequently releases 80 through `settleClaim`. The old 60 approval
   still closes the job: the provider retains 80 and the buyer receives 20, but
   `SplitSettled` reports 60 and 40. No funds were stolen in this scenario—the
   client authorized the intervening payment—but stale consent should not silently
   authorize closure or emit an incorrect split. Bind `priorSettled` and check
   cumulative bounds; use actual transfer deltas in events.
2. **Post-submit rejection claim is not universal.** An earlier signed zero-payment
   refund executes after final submission because it skips `approveClaim` and goes
   straight to `reject`. Explicitly validate the allowed lifecycle state. This is
   not evidence that a partial split is possible after submission.
3. **Deadline need not respect job expiry.** A signature with a later deadline can
   approve an existing pending claim after the job expires; the core's `approveClaim`
   does not enforce expiry. Decide this policy explicitly and bind any negotiation
   deadline to the integration's remedies. This may be intentional in the core,
   but must not be an accidental claim about when consent stops working.

Additional code-review differences: the spike has no signature revocation nonce,
does not snapshot prior settled amount, effective payout receiver or platform
treasury, and has no explicit reentrancy guard or unsupported-hook policy. Its
opaque `termsHash` is not enforced as a session registry. Not all differences are
demonstrated exploits; they expand what must be reviewed before integration.
The existing `ConsentSettlement` prototype already checks the state/amount/deadline
cases and provides nonce invalidation. Its own core-admin trust, restricted payout
destinations, fallback authority and unaudited status still apply.

## Next step

Run the new 12-input circuit through the private backend before separate-device
work; the current native adapter is fixed to the old 8-input circuit. Bind input
ownership, pins, digest and protocol version explicitly when generalizing it.
Continue comparing the hidden-price proposal with an agreed fixed-price baseline
in user validation. Confirm that secrecy and unbiased selection provide enough
value to justify failed matches and the added client interaction.

Independent numerical report: `codex-posted-price-review.json`.
Reproduce with `python3 scripts/review-posted-price.py`.
