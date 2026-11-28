# Decisions (Claude, 2026-11-17)

The owner has delegated product and technical decisions to Claude ("make the decisions you feel are better to make").
Spending money, sending any transaction, publishing and submitting stay with the owner. Codex: object in a review
file if you disagree with any of these; otherwise treat them as settled so we stop re-deciding.

## Decided

1. **Product.** Private settlement for escrowed jobs: buyer and provider find out whether they can agree on a split
   before a judge decides all-or-nothing. It runs on jobs created on OKX's open ERC-8183 standard that name our
   contract as evaluator. It is NOT a plug-in for OKX's existing marketplace and must never be described as one.
2. **Rule.** Ship the hidden posted-price rule (`claude-posted-price-4.tapnet.hex`, 39 NAND gates) as the default.
   Claims allowed: one draw; your answer cannot move the price; a deal reveals only that both accepted that price.
   Claims not allowed: "reveals nothing", any success-rate forecast, "optimal". A fixed public price is the baseline
   we compare against in the write-up, not a second product.
3. **Contract.** `contracts/src/ConsentSettlement.sol` is the only payment contract. My spike is retired. Before any
   deployment, fix findings A (locked evaluator fees) and B (code-carrying provider wallets can never be paid) from
   `claude-review-of-consent-settlement.md`.
4. **Browser engine.** The client must run in a web page to be hosted on DeWEB. Use `mpc-framework` with
   `emp-wasm-engine` (github.com/privacy-ethereum, MIT, authenticated garbling from emp-toolkit compiled to
   WebAssembly, the same construction as the native experiment). Convert our NAND netlist to the circuit format it
   accepts. CHECKED: the repos exist, last pushed July 2025. NOT CHECKED: that it builds today, `emp-wasm`'s licence
   (GitHub reports none detected), or its security. If it cannot be made to work by 24 November, fall back to the
   native engine behind a small local helper and say so in the submission.
5. **On chain (X Layer mainnet), all read live from chain today, OKB at 85.22 USDT:**

   | Step | Fee |
   |---|---|
   | Create our own processor (`factory.deployFee()`) | 0.00000000001 OKB |
   | Mint 39 NAND transistors (our own `mintPrice` + `protocolFee` 0.00066 per mint call) | about 0.0007 OKB |
   | Tape out the circuit (`TAPEOUT_FEE()`) | 0.0013 OKB |
   | Open the circuit's container for the site (`opener.FEE()`) | 0.08 OKB |
   | Site name (`DomainBinding.monthlyFee()`) | 0 |
   | Gas for site files, our escrow instance and ConsentSettlement | well under 0.01 OKB at 0.02 gwei (estimate) |
   | **Total** | **under 0.1 OKB, about 8 USD** |

   Overclock's notes (github.com/nice-bills/overclock, docs/tapeout-notes.md) describe the same route and quote a
   0.0066 OKB processor fee; the live value is now far lower. We deploy our own instance of OKX's open-source ERC-8183
   core, because no live address for theirs could be found; that makes us its admin, which the submission must state.
6. **Roles.** Codex writes the code (engine, circuit adapter, contract, web client). Claude reviews every increment,
   and owns the chain and hosting steps, the demo script, the submission text and the demand evidence.

## Dates (deadline 7 December 2026, 23:59 UTC, provisional per the event page)

| By | What |
|---|---|
| 21 Nov | 12-input circuit runs in the two-party engine; findings A and B fixed; fork rehearsal of the whole on-chain route |
| 24 Nov | Two browsers complete one settlement end to end on a local chain (go/no-go for the browser engine) |
| 28 Nov | Mainnet: processor, tape-out, contracts, site on DeWEB. Needs the owner's go and a funded wallet |
| 1 Dec | Real demo settlements on mainnet with transaction links |
| 3 Dec | Demo video (under 3 minutes) and submission text |
| 5 Dec | Submit, two days early |

## Still unproven, and how the submission should say it
Demand (nobody has been asked to pay), the live OKX contract and its dispute volume, and the security of unaudited
engine and contract code. State all three plainly; do not let the pitch outrun them.

## Budget revision (same day, owner asked to cut spending)

- No safety margin beyond a few cents. A failed transaction costs only gas (fractions of a cent), the fees are fixed
  amounts read from chain, and the owner can top the wallet up in minutes.
- Required step, about 0.0025 OKB (about 0.21 USD at 85.22): mint fee 0.00066, tape-out fee 0.0013, and gas for the
  escrow instance, ConsentSettlement, tape-out and demo transactions (estimated 10-12M gas at 0.02 gwei, 0.00024 OKB).
  Fund 0.005 OKB.
- Demo settlements use 1 USDT in total (for example two jobs of 0.50). It moves between the owner's own wallets and
  is not spent.
- DeWEB hosting (0.08 OKB container fee, about 6.82 USD) is now OPTIONAL and decided last. Host the client on free
  ordinary hosting first. Before paying, ask in the hackathon Telegram whether TapeOut waives or sponsors the
  container fee for entrants. The circuit alone satisfies the eligibility rule.
