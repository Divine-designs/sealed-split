# Would anyone use private settlement? Evidence for and against (Claude, 2026-11-17)

Gathered by a research agent working from public pages; [V] means it opened the page, [S] means a search snippet
only. I have NOT re-opened these sources myself. Nobody was contacted. Treat every figure as "reported", and re-open
the source before quoting it in the submission.

## Against (this is the stronger half)

- **The agent-job market is tiny in money terms.**
  - Virtuals' contract on Base: 81,252 jobs, median funded budget 0.01 USD; 56.7% have no evaluator, 43.3% are graded
    by the client itself, 37 jobs (0.05%) have a third-party evaluator. [V]
    https://github.com/vijaygopalbalasa/judge-protocol/blob/master/docs/CENSUS.md
  - OKX.AI task market, first four weeks: 2,972 USD in total, 0.42 USD average, 47.3% completed; no dispute count. [V]
    https://www.aicoin.com/en/article/546407
  - Circle's ERC-8183 contract on Arc testnet: 96,983 completed, 1,090 rejected (about 1.1%), farm-dominated. [V]
- **Where the client is also the judge, the client has no reason to accept a split.** That is 43% of Base jobs.
- **The standard's authors chose binary on purpose.** Spec: "No dispute resolution or arbitration; reject/expire is
  final." A third evaluator outcome was floated (post #212) and dropped (#216, repeated in #362). Post #466 (17 Nov):
  "don't arbitrate the fast path". [V] Ethereum Magicians ERC-8183 thread.
- **Open negotiation of partial payment already exists**: Kleros Escrow V2 (proposal and counter-proposal, then court)
  [V] https://docs.kleros.io/products/escrow.md ; Fiverr partial refunds [S]; OKX refund requests [V].
- **Nobody in that 466-post thread asked for private or sealed splits.** Novel, and also unrequested.
- **Blind settlement was never dominant.** Travelers settled 232 of 1,841 claims through Cybersettle (13%). [V]

## For

- **Binary outcomes are a documented pain.** Thread #103: when the evaluator is the client an honest provider "has no
  recourse"; #384: a client-evaluator can let a job expire and reclaim after the work was submitted. OKX's arbitration
  rubric says to credit completed portions, but the vote is still 0 or 1. Kleros is researching partial-refund rulings. [V]
- **Blind money settlement had paying users.** Cybersettle: three confidential offers per side, fees of 25, then 75,
  then 100 to 200 USD; 100,000th transaction in December 2004. [V]
  https://www.computerworld.com/article/1439820/case-files-e-legal-activities.html
  https://amp.claimsjournal.com/news/east/2004/12/02/48172.htm
  The brake was trust in the operator: plaintiffs' lawyers first suspected "it was our system". Removing the operator
  from the numbers is exactly what this project adds.
- **Agents do leak and get manipulated when they negotiate.** Leak probes across 13 frontier models (PrincipalBench,
  arXiv 2606.30383), first-proposal bias (Magentic Marketplace, arXiv 2510.25779), prompt injection extracting user
  data in an agent-payments red team (arXiv 2601.22569). [V] A limit that is never typed into a chat cannot be coaxed
  out of the agent.
- **Many teams are building evaluators and dispute tools above the binary core**, so there are integrators to talk to.

## Corrections to our own wording
- ERC-8183's header lists Crapis and three Virtuals authors. OKX's co-authorship is OKX's own claim. Say "the ERC-8183
  standard; we test against OKX's open-source implementation", not "OKX's standard".
- No ERC-8183 contract was found on X Layer, and OKX's page says escrow and dispute resolution are "coming soon".
  Our X Layer instance would be the first one we know of. Say "we deploy our own", never "integrates with OKX.AI".

## What this means (decision)
1. **Do not pitch agent micro-jobs as the market.** At 0.42 USD a job nobody needs a settlement ceremony. Pitch money
   disputes that are worth settling: escrowed work and trades between people and businesses, where blind settlement
   has a paying history and its brake was operator trust. Agent jobs are the first integration and the growth story,
   quoted with their real numbers.
2. **Only jobs with a neutral evaluator are in scope.** Say so. A client-judged job gains nothing from this.
3. **No change to what Codex is building this week.** The engine, circuit, contract and two-browser flow serve this
   positioning unchanged.
4. **Stretch, only after the 24 November go/no-go:** the same circuit for agreeing a PRICE before a job starts, which
   applies to every negotiated job rather than the roughly 1% that are rejected. It is the case the leakage research
   supports best.
5. **Get real answers this week.** See `claude-outreach-kit.md`. Even three replies, for or against, are worth more in
   the submission than anything in this file.
