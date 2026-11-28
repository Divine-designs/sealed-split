# Public evidence review: private escrow settlement

Reviewed 2026-11-17. Requested because the owner cannot contact prospective users.
No outreach, account creation, form submission, messages, purchases or transactions
were performed. This is desk research, not customer interviews or traction.

## Decision

Continue the current engineering direction as an optional private settlement step
for already funded freelance/agency work with an independent fallback evaluator.
Make one specific demonstration: a partially delivered creative or software job,
where both sides want to compromise but do not want to disclose their full set of
acceptable splits. This is a proposed starting segment, not validated demand.

Keep the underlying technology reusable. Do not build a new general marketplace,
pivot into insurance/legal case management, or claim an existing OKX integration.
The strongest public evidence supports the settlement problem; willingness to pay
for operator-hidden inputs and our one-draw mechanism is still unknown.

## Evidence that changes the decision

| Evidence opened | What it establishes | What it does not establish |
| --- | --- | --- |
| Fiverr, current partial-refund documentation | A large marketplace provides partial refunds for changes of scope and partly completed work; parties are encouraged to agree the amount in conversation. | How often disputes happen, dissatisfaction with chat, or desire to switch to crypto. |
| Kleros, current Escrow V2 documentation | Crypto escrow already offers proposals, counter-proposals, agreed distribution and arbitration. It advertises zero platform fees. | Private matching demand; a partnership; willingness to pay us. |
| InstantSettle, product, bid form, terms and privacy policy | A priced blind-bidding service exists; initiating a case costs £20 and responding is free. Its policy collects confidential offers and its terms leave enforcement/payment to the parties. | Sales volume, cryptographic operator blindness, or customer adoption of our alternative mechanism. |
| NYC Comptroller, FY2009–2010 report published June 2011 | An actual institutional customer paid for Cybersettle, then discontinued the $600,000/year arrangement because it judged in-house settlement more cost-effective. | Present-day market size, crypto demand or a causal experiment comparing identical cases. |
| Upwork, current arbitration help | It offers free dispute assistance before paid neutral arbitration. Cost is quoted in its case email. | A verified universal arbitration price or evidence our process improves on the free first stage. |

Sources:
- https://help.fiverr.com/hc/en-us/articles/37552942505105-Partial-refunds
- https://docs.kleros.io/products/escrow
- https://instantsettle.co.uk/sendbid/
- https://instantsettle.co.uk/terms/
- https://instantsettle.co.uk/privacy/
- https://comptroller.nyc.gov/wp-content/uploads/documents/2011_Claims_Report.pdf
  (printed pp. 14–16; PDF pp. 18–20)
- https://support.upwork.com/hc/en-us/articles/14044146250259-What-is-arbitration-on-Upwork

The NYC report is especially useful because it is the purchaser's own account,
including the negative outcome. It supports past paid demand for blind settlement
and warns against equating technical capability with economic value. It is old
history, not evidence of current X Layer usage. Do not quote only its adoption.

A further historical lead: Graham Ross's 2019 first-person article describes an
unpaid-training-fees dispute settled with Smartsettle after prior negotiation and
mediation failed. Search indexing exposed the article; direct opening returned
403, so it is secondary supporting material here, not a fully reopened source.
https://www.infolaw.co.uk/newsletter/2019/03/smart-settlement-opportunity-mediators/
Smartsettle's own process describes confidential preferences and facilitators:
https://info.smartsettle.com/about-us/process/

## Our actual possible advantage, and its limits

Partial payouts, negotiation and escrow are existing features. Our proposed
contribution is private computation of a jointly agreed public rule, followed by
both parties authorizing an exact escrow distribution. The operator should not
need plaintext preferences once the browser/security work is complete.

This is different from simply keeping bids out of the other party's screen. It
also differs from a blind-bid site that does not enforce payment: our separately
signed transaction distributes funds from a compatible funded escrow. However,
one party can still decline to sign after learning the result. Do not say payment
is guaranteed merely because the circuit matched.

The one-draw rule can miss an overlap. For four equally likely options, its ideal
success probability for a fixed preference pair is the number of mutually
acceptable options divided by four. A failed draw does not prove no agreement is
possible. Results still leak some information. Never position it as universally
better than normal negotiation or as an always-matches algorithm.

The buyer hypothesis is an escrow/marketplace operator that already brings both
parties together and handles repeated money disagreements. The repeat-use story
belongs to that operator across many cases; it is not that an individual freelancer
should repeatedly have disputes. A modest charge on completed consensual settlements
is a pricing hypothesis to test, not a proven revenue model. Kleros's free platform
fee is a real competitive constraint.

Both users already having wallets/stablecoin escrow is an important initial filter.
Moving a Fiverr dispute into a new crypto escrow is not an integration and adds
substantial adoption friction. Browser coordination and wallet prompts must also
be compared against ordinary chat and existing free settlement tools.

## Corrections to the outreach shortlist

- **Docket Arbiter is identifiable:** its README states X Layer **testnet**, gives
  its contract and describes multi-model AI arbitration. Mainnet launch and audit
  remain roadmap items. Useful peer/architecture reference; not a verified active
  marketplace with paying dispute traffic.
  https://github.com/Isaiah-54/agent-escrow/blob/main/README.md
- **EVIDIQ is identifiable:** its own article says it produces trust reports and
  escrow recommendations, not custody or escrow execution. A possible referral
  surface, not an established escrow operator for our demand sample.
  https://evidiq.dev/blog/ai-agent-escrow-risk-how-evidiq-returns-a-verdict-5b400e
- **Foreman is ambiguous:** a directory lists a specialist-hiring agent, whereas
  another builder's own site calls its Foreman #4348 a launch-readiness service.
  Do not conflate these projects or treat @hireforeman as verified.
  https://thespawn.io/agents/xlayer/6758
  https://dolepee.com/
- **Kleros is the clearest verified substitute:** its own docs describe the relevant
  settlement flow. This is not evidence it wants our feature or is our partner.

No one has been contacted. No responses, endorsements or refusals are invented.

## TapeOut questions that do not require a message

1. **Existing processor:** the official event FAQ explicitly allows existing
   processors, circuits and tools. Claude's successful local fork route is enough
   to proceed with that engineering path; creating a new processor is not required.
2. **DeWEB:** the event requires use of TapeOut circuits/contracts/on-chain data on
   X Layer OR X Layer DeWEB. It also says no particular ecosystem tool is required.
   Use free ordinary hosting first with genuine TapeOut integration. Hosting on
   DeWEB is optional, not a prerequisite or a guaranteed judging-score increase.
3. **Waiver:** no verified public hackathon fee-waiver announcement was located in
   this pass (event page, web search and the inspected public TapeKit/TAPs issues).
   That does not prove there is no private sponsor arrangement. Budget without it.
4. **Factory revert:** empty revert data does not establish that createCPU changed.
   We did not independently reproduce or diagnose that call in this research pass.
   Do not describe the suspected interface change as confirmed.
5. **Fees:** do not confuse container-opening charges, domain activation fees and
   per-byte publishing gas. Earlier quotes are measurements at a prior point, not
   current executable quotes for the finished app. In particular, uploading our
   WASM-heavy client incurs storage gas beyond the container-opening fee.

Official requirements and FAQ:
https://web3.okx.com/xlayer/build-x-series

Two public discussions help avoid false shortcuts:
- TapeKit #5 and its collaborator's response: direct ERC6551 account creation
  leaves the container unopened and outgoing execution blocked; it does not
  eliminate the paid-open requirement.
  https://github.com/TapeOutProtocol/TapeKit/issues/5
- TapeKit #6 and its response: an old report that X Layer lacks DeWEB stores used
  the wrong chain's addresses. The response gives X Layer-specific deployments.
  Do not revive that obsolete claim from the issue body alone.
  https://github.com/TapeOutProtocol/TapeKit/issues/6

## What we can demonstrate without outreach

- Reproduce the entire workflow with two independently controlled browsers and
  clearly labelled synthetic preferences; measure setup steps, elapsed time,
  transaction cost, agreement, aborts and the failure path.
- Show that changed terms, replay and unauthorised payout attempts fail.
- Compare against an ordinary visible proposal/acceptance baseline on the same
  scripted cases; disclose which cases the random rule misses.
- Publish the reusable circuit and integration specification, describing exactly
  which trust requirement private execution removes and which remain.
- Present user demand honestly as evidence from existing products and historical
  adoption. Do not call test settlements customer traction, or claim the protocol
  is desired merely because an AI simulation likes it.

This gives us a defensible prototype/use-case decision without blocking the owner
on messages. It cannot establish actual willingness to pay or product-market fit.
