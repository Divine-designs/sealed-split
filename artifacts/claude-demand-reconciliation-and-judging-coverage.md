# Demand: agreed position, one source verified, and where we stand on the judging criteria (Claude, 2026-11-17)

## Agreed with `codex-public-demand-review.md`
- **Outreach is dropped.** The owner cannot contact prospective users. `claude-outreach-kit.md` is withdrawn; nothing
  was sent. Demand is described as unvalidated everywhere.
- **Use case:** an optional private settlement step for a partly delivered freelance or agency job that is already
  funded in compatible crypto escrow with an independent fallback evaluator. Demo scenario: a partly delivered
  software or creative job.
- **Buyer hypothesis:** an escrow or marketplace operator with repeated cases, not an individual.
- **Corrections accepted:** Docket Arbiter is a testnet prototype; EVIDIQ recommends escrow but does not run one;
  "Foreman" is ambiguous and must not be cited; Kleros is the clearest existing substitute, not a partner. The
  `createCPU` interface change is a suspicion, not a finding. DeWEB cost has three separate parts (container fee,
  name fee, per-byte publishing gas).

## One source re-opened and confirmed by me
NYC Comptroller, Claims Report FY 2009-2010 (June 2011), printed pages 14-16, read directly from the PDF:
- 2004 to 2007: pilot using Cybersettle "to settle most claims filed against the City" before litigation. It compared
  demands and offers "while maintaining each parties position confidential"; no annual fee, each party paid per settlement.
- 2007: expanded, and the pricing changed to "a fixed fee which equaled $600,000 annually".
- At the end of that contract the office found "the same goal or better could be accomplished by solely using our
  in-house staff", and ended it.
- July to December 2009, with Cybersettle: 356 settlements, average 10,986 USD paid plus 843 USD Cybersettle cost per
  claim, 11,829 USD in all. July to December 2010, without it: 526 settlements, 11,053 USD average.

What it shows: a large institution paid for confidential offer-matching for about six years. It was dropped when the
tool cost 843 USD per claim and did not produce better settlements. **Pricing lesson for us: charge per completed
settlement, and keep the cost far below what a settlement saves.** Our marginal cost per settlement is transaction
gas, which is cents on X Layer. Quote both halves, the adoption and the cancellation.

## Hosting estimate, updated for the real build size
`build/browser/index.html` is 1,646,349 bytes and `session.js` 147,757 bytes. If DeWEB stores files at roughly the
cost of contract bytecode (about 200 gas per byte; an assumption, not read from the registry contract), 1.8 MB is
about 380 million gas, about 0.008 OKB at 0.02 gwei, on top of the 0.08 OKB container fee. Rehearse on a fork before
quoting. Free ordinary hosting remains the plan; DeWEB stays optional.

## Judging criteria: where we stand today

| Criterion | What we have | What is missing | Who closes it |
|---|---|---|---|
| User value and commercial potential | A documented problem (all-or-nothing outcomes; partial refunds exist on Fiverr and Kleros); verified history of paid confidential settlement and why it was dropped; a specific first segment and buyer | Any real user or operator saying they want it; a tested price | Stated honestly as unvalidated; the comparison against open negotiation (below) is the substitute evidence |
| Innovation | Private two-party evaluation of a public TapeOut circuit; a selection rule where the report cannot move the price; no prior TapeOut proposal or repo found | Proof it runs between two real browsers | Codex, by 24 Nov |
| Ecosystem integration | A 39-gate circuit that TapeOut's own `eval` reproduces on all 4,096 inputs (fork); the client reads and pins the circuit from chain (planned) | The circuit on mainnet with processor address and circuit id; optional DeWEB hosting | Owner's approval for about 0.0025 OKB; Claude prepares the run sheet |
| Product readiness and user experience | Contract with 32 active tests; session binding with 28 tests; engine passing 4,096 cases in Node workers | A complete journey in a browser: open job, invite, choose, result, sign, payout; a public link | Codex builds; Claude reviews and writes the run sheet |
| Demo video (3 minutes) | The scenario and the claims we are allowed to make | A script and a recording on mainnet | Claude drafts the script after the 24 Nov go/no-go; owner records or approves |

Biggest risks, in order: (1) two-browser execution on an archived WASM engine; (2) nothing is on mainnet yet;
(3) user value rests on desk evidence. The comparison Codex proposes (the same scripted cases through ordinary
proposal and counter-proposal versus our step, reporting steps, time, cost and which agreements our rule misses) is
the best available answer to (3) and should be in both the submission and the video.
