# Open haggling versus the private step, on the same cases (Claude, 2026-11-17)

Purpose: the substitute for user evidence we agreed on. It is a MODEL COMPARISON, not user data. Reproduce:
`python3 claude-comparison-open-vs-private.py 4` and `python3 claude-comparison-waiting-incentive.py 4` (also run
with 8). Everything is exact enumeration over all pairs of limits; nothing is sampled.

## Setup
Four ordered payouts. The provider accepts every payout at or above its limit, the buyer every payout at or below its
limit. All 16 pairs of limits are weighted equally; a deal exists in 10 of them. A side "pins" the other's limit when
only one limit is consistent with everything that side saw; this is computed from the transcripts, not argued.

Processes:
- **open**: proposal and counter-proposal with honest concession. Each side starts at its best payout, concedes one
  step at a time, never past its limit, and accepts the first acceptable proposal. Averaged over who speaks first.
- **fixed**: both privately answer yes or no to one public price chosen in advance.
- **private**: our step. One payout drawn independently of both answers; deal only if both accept it; the payout is
  not shown when there is no deal.
- **private x3**: our step repeated up to three times with fresh consent and a fresh draw.

## Result (four payouts)

| Process | Deal reached when one exists | Average steps | A side pins the other's limit after a deal | Both limits pinned when no deal exists | Provider's share of the gain |
|---|---|---|---|---|---|
| open (honest concession) | 100% | 3.12 | 55% | 100% | 50% |
| fixed public price (payout 1) | 60% | 1 | 0% | 16.7% provider / 0% buyer | 33.3% |
| **private, one draw** | **50%** | **1** | **20%** | **0%** | **50%** |
| private, up to three draws | 79.1% | 2.26 | 21.1% | 0% | 50% |

With eight payouts the pattern is the same: open 100% reached and 100% of limits pinned on failure; private one draw
41.7% reached, 6.7% pinned on a deal, 0% on failure; three draws 70.4%.

Cross-checks: the one-draw row reproduces the 50% and 20% from `claude-mechanism-analysis.py`; the three-draw 79.1%
matches a hand calculation, (1 - 134/640).

## What it shows, and what it does not
- **Shown, and structural:** in open bargaining every position a side states is seen by the other side, including in
  negotiations that fail. Under honest concession a failed open negotiation ends with each side knowing the other's
  limit exactly, and those limits are then on the table in front of the judge. The private step never pins a limit
  when no deal exists.
- **Shown:** the price of that privacy is deals missed. One draw finds half of the available deals in this model.
- **Shown:** a fixed public price finds more deals than one random draw (60% against 50%) and keeps answers private,
  but whoever picks the price tilts the outcome (the provider keeps 33% of the gain at payout 1), and a side that
  said yes can learn the other's limit from a refusal.
- **NOT shown:** how real people haggle. Honest concession is the kindest possible model of open bargaining for
  reaching deals and the harshest for leaking limits. Real negotiators bluff and hold back, so real open bargaining
  reaches fewer deals than 100% and leaks less than this. The direction of the comparison is structural; the sizes
  are not measurements.
- **NOT shown:** that anyone values the privacy enough to accept the missed deals. That is still unvalidated.

## Repeating the step: measured, and not enabled
With one attempt, no reporting strategy beats honest play. With repeats it pays to refuse an acceptable payout and
wait: the best deviation gains 10% over honest play with two attempts and 15% with three (four payouts; 9% and 15%
with eight), in a model where waiting is free, which flatters waiting.

**Decision: the product offers one attempt per job.** That keeps the one claim we can state without qualification:
your answer cannot move the price and cannot be improved by lying. A retry is a later option, to be offered only
with a visible warning that it weakens that claim.

## Working name
**Sealed Split** (working name; the owner can change it). A web search found no product or protocol with that name;
that is not a trademark check. "Common Ground" was rejected because a web3 community app already uses it.
