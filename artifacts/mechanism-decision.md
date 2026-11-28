# Negotiation rule review — 2026-11-17

Decision: do not ship the current first-match rule as a promise to conceal both
reservation prices. Continue the payment authorization work independently of the
final negotiation policy. No replacement has yet passed all product gates.

`mechanism-analysis.json` is a reproducible exhaustive analysis of five ordered
payment packages, six possible buyer cutoffs and six provider cutoffs (including
accepting nothing). It studies information in the intended output only.

| Rule | Buyer views revealing provider cutoff | Provider views revealing buyer cutoff |
|---|---:|---:|
| Lowest common payout | 15 of 15 successful views | 1 of 5 |
| Center-first public priority | 4 of 8 | 4 of 8 |
| Hidden random common choice, hypothetical | 5 of 15 | 5 of 15 |

These denominators count distinct `(own cutoff, selected option)` observations.
They are not equally likely, and ratios are not estimated real-world privacy-loss
rates. Different rules have different reachable observations. The randomized
row records possibilities only, not posterior probabilities or a working protocol.

Center-first means public order `[2,1,3,0,4]`, with an explicitly buyer-favoring
tie-break. It trades some disclosures and bargaining advantage between parties;
it does not establish fairness. A hidden random choice is worth analyzing, but
must keep its coins private: revealing the priority permutation after selection
reveals why earlier options were not chosen. Even without revealed coins, output
probabilities change beliefs, and boundary outputs can identify a cutoff exactly.
Selective aborts and repeated attempts require their own treatment.

An honest product claim can say: "The computation exposes the agreed result
rather than publishing your full submitted preference list. The result can still
reveal information about what you would accept." Do not say "nothing is revealed
on no deal", "nobody learns your limit", or "operators can never see inputs" before
client distribution, authentication and telemetry behavior have been reviewed.

Multiple non-price terms could make private package matching more useful, but
they also introduce off-chain performance obligations. Do not add promises such
as future revisions or IP delivery and describe the token transfer as enforcing
them. Real user interviews are still needed to pick the package set and assess
whether privacy changes settlement behavior enough to justify integration.
