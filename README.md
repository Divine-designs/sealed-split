# Sealed Split

**Find out if you have a deal before anyone names a number.**

Whoever names a price first loses ground. With Sealed Split, each side types its limits in private and a
TapeOut circuit checks whether every term fits. Both learn the answer, not each other's numbers.

What is new underneath: **TapeOut circuits that run on private inputs.** Every input to a TapeOut circuit is public
today. This project runs the same circuits between two browsers so that neither person's input is ever shown to the
other, to us, or to the chain.

Built for the X Layer × TapeOut Accelerate hackathon. Unaudited prototype.

> **Status, 4 December 2026.** The site is live at **https://sealedsplit.vercel.app**: the deal check runs there
> between two people's browsers with no wallet. The pages are served by Vercel and the message service runs on
> Railway. Four circuits and four contracts are live on X Layer
> mainnet. `npm run verify` checks every claim about them against X Layer, read-only and with no wallet: **24 of 24
> checks passed** on 29 November. Every claim and where to check it: [JUDGES.md](JUDGES.md). Not done yet: a run with
> real wallet extensions on mainnet. The escrow, settlement and trade journeys below were run with test wallets on a
> local chain or on a copy of X Layer.

## The story

One job, two people, and the two moments in it where saying a number out loud costs you. The names are made up.
Part one's numbers are replayed on X Layer's own circuit by `npm run verify`. The demo video follows this story;
its script is in [`docs/video-script.md`](docs/video-script.md).

### 1. "What's your rate?"

Kofi needs a logo. Ada designs them. He has just asked the worst question in freelancing: *what's your rate?*
If she says a number that is too high, she loses the job. Too low, she loses the money. He has the same problem
with his budget. Whoever names a number first loses.

So neither does. Kofi opens "Check a deal", picks the freelance template, types his limits and sends Ada a link.
She types hers. No wallet, no sign-up, no money.

| Term | Kofi types, in private | Ada types, in private |
|---|---|---|
| Project fee (USDT) | the most he would pay: 3,000 | the least she would take: 2,400 |
| Days to deliver | the longest he can wait: 30 | the fewest she needs: 21 |
| Paid upfront (%) | the most he would pay upfront: 30 | the least she needs upfront: 25 |

```mermaid
sequenceDiagram
  actor K as Kofi's browser
  participant M as Message service
  actor A as Ada's browser
  participant X as X Layer
  K->>M: link with the three terms, no numbers
  A->>M: opens the link
  Note over K,A: the two browsers connect directly
  K-->>A: circuit 8, scrambled
  A-->>K: runs it without seeing what anything means
  Note over K,A: both screens say every term fits
  Note over X: circuit 8 is public on X Layer. Nothing about this check is sent there.
```

About two seconds later both screens say **"Every term fits. There is room for a deal."** Kofi still does not know
Ada would have taken 2,400. Ada does not know he would have paid 3,000. Had she needed 50% upfront, both screens
would have said **"Not as things stand. At least one term does not fit"**, without saying which term, and they would
have saved each other the back-and-forth.

**What happened underneath.** That check is a TapeOut circuit, the one taped out as circuit 8 on X Layer. Ask
X Layer to run it and you get the same answer, but your numbers are public to everyone. Here the same circuit runs
between the two browsers, scrambled, and the numbers never leave them.

### 2. The work

Knowing a deal exists, they agree on 2,500 in one message, and Kofi pays it into escrow on X Layer.

### 3. "This isn't what we agreed."

Three weeks later Ada delivers, and Kofi says half of it is missing. The usual next step is a judge who gives one
of them everything. Either of them could walk away with nothing, and they will not work together again.

First they try something else. Kofi puts four splits on the table, and each privately ticks the ones they could
live with.

| Ada is paid | 1,000 | 1,500 | 2,000 | 2,500 |
|---|---|---|---|---|
| Kofi ticks | ✓ | ✓ | ✓ | |
| Ada ticks | | ✓ | ✓ | ✓ |

```mermaid
flowchart TB
  T["Both tick in private<br/>(circuit 7 on X Layer, the settlement rule)"] --> D{{"One of the four splits is drawn.<br/>Did both tick it?"}}
  D -- "yes, 2,000 was drawn" --> S["Both sign that split"]
  S --> P["The escrow pays on X Layer:<br/>2,000 to Ada less fees, 500 back to Kofi.<br/>The judge is never asked"]
  D -- "no" --> N["Neither learns which split was drawn<br/>or what the other ticked.<br/>The judge decides, exactly as before"]
```

2,000 was drawn, and both had ticked it. Both signed, and the escrow paid: 2,000 to Ada less the escrow's fees,
500 back to Kofi. Neither of them could steer the draw: it comes from two coin flips on each side, mixed together.
Kofi never learned that Ada would have settled for 1,500, and she never learned he would not have paid in full.

### The same circuit, another use

Circuit 7 also settles a token trade. One person puts four prices on the table, each privately ticks the ones they
would accept, and if the drawn price is one both ticked, a single transaction swaps the two tokens, or nothing
moves. This is for a price two people are already negotiating. For an ordinary swap at the market price, a DEX is
faster.

### Where each part has been run

| Part | Run where | Result |
|---|---|---|
| The check (part 1) | Two separate Chrome processes joined by a link; and the same numbers on circuit 8 through X Layer's own `eval` | Same answer on both pages in about 1.5 seconds; X Layer agrees, for both endings |
| Escrow and settlement (parts 2 and 3) | Two Chrome processes on a copy of X Layer with the real TapeOut processor and USD₮0, test wallets, at a small amount: a 0.50 job | Provider +0.49, buyer −0.50, fees 0.005 + 0.005. The story's 2,500 and its splits are an example, not a recorded run. |
| The token trade | Two Chrome processes on a copy of X Layer with the real WOKB, USD₮0 and swap contract code, test wallets | 0.01 WOKB one way, 0.84 USD₮0 the other, one transaction |
| Any of them with real wallet extensions on mainnet | **Not yet** | |

## On X Layer (chain 196)

| What | Where |
|---|---|
| TapeOut processor | `0xb00f10bb4b2f32c561bf90e205e543d0a2395971` ("OKspace", an existing processor) |
| Settlement circuit | circuit **7**: 39 gates, 12 inputs, 5 outputs |
| Deal check, three numbers (freelance project, job offer) | circuit **8**: 789 gates, 120 inputs, 1 output |
| Deal check, token trade | circuit **9**: 789 gates, 120 inputs, 1 output |
| "Do we both want to go ahead?" | circuit **10**: 4 gates, 2 inputs, 1 output |
| Escrow (OKX's ERC-8183 source, our instance) | `0xB2Db91F46db518BEE0a66489A72a5EdD81247a5c` |
| Settlement contract | `0x4C77fcA933B1805CF4BAC90507caFa5fe5C2Cc34` |
| Record contract | `0x57Bad500C5252a25CE4948c72919765892c148B6` |
| Swap contract (token trade) | `0x4EE1A567c4a7fd37b4D04628127A86f2330291Ae`: no owner, no fee, holds no tokens |
| Payment token allowed in the escrow | USD₮0 `0x779Ded0c9e1022225f8E0630b35a9b54bE713736` |

Deployed in blocks 77,129,356 to 77,129,436 by `0x17930A854237d72B95d313a2310bF28caAD37119`, with the swap contract and the
current record contract added in blocks 77,137,319 and 77,137,324; every transaction hash is in
`deployments/transactions.txt`, and the file the site serves is `deployments/xlayer.json`. After deployment each circuit
was read back from the chain and matched its file byte for byte, and X Layer's own `eval` of circuit 7 matched the
specification on all 4,096 inputs. `npm run verify` repeats all of this, read-only and without a wallet, and also compares
each contract's deployed code with this repository's build.

The first record contract, `0xF67151f227625C8d190cF4b50Cb06184EA635D36`, is still on chain and no longer used: it refused
a person's own signature when their account carries code (EIP-7702). Nothing was ever recorded in it.

Things to know about this deployment: the deploying address owns the escrow (which is upgradeable by its owner),
receives the 1% platform fee and the 1% judge's fee, and is the judge on jobs opened through the app. That is fine
for a demonstration and would not be for real customers. The deal-check circuits on chain are the "only whether
everything fits" versions; choosing "which terms fit" or writing your own terms builds a different circuit in the
browser that is not on chain.

## What it does

| Page | What two people do | Needs |
|---|---|---|
| **Check a deal** (`try.html`) | Check several terms at once: fee, deadline, upfront payment. Each types their own limits. Both learn whether everything fits. | Nothing. No wallet, no money. |
| **Trade two tokens** (`trade.html`) | One person puts four prices on the table. Each privately ticks the prices they would accept. The settlement circuit draws one. If both ticked it, each allows the swap contract to take their side and signs the same trade, and one transaction moves both tokens or neither. | Nothing for the draw. A wallet and the two tokens for the swap. |
| **Settle a disputed job** (`app.html`) | With payment already in escrow, each privately ticks the splits they would accept. One split is drawn. If both ticked it, both sign and the escrow pays. If not, the judge named on the job decides as before. | A wallet on X Layer and a funded job. |

After a check, the two people can make the answer permanent: each signs it with a wallet and one fingerprint goes on
X Layer. The chain then shows that those two wallets signed the same result, and when. It does not show the terms, the
answer or any number. Each person gets a small record file as soon as they sign, and anyone they give it to can check
it against the chain. Signatures stop working after an hour, so nobody can hold one and record it much later.

Checking a deal comes with templates for a freelance project, a token trade and a job offer, and people can
write their own terms: up to six numbers or yes-or-no points. They choose whether a "no" shows which term was the
problem or only that something did not fit.

## Why this needs TapeOut, and what it adds to TapeOut

A TapeOut circuit is pure logic: public, permanent, with no memory to write and nothing it can call. TapeOut's
whitepaper points to that as the reason you can safely run a stranger's circuit.

The same property has a second use that TapeOut does not have today. **Every input to a TapeOut circuit is public**,
so a circuit cannot be used for anything with a private number in it. Because a circuit is pure logic, two browsers
can run it on scrambled inputs, a method called garbled circuits. One browser scrambles the circuit, the other runs it
without seeing what anything means, and only the answer is unscrambled. An ordinary smart contract cannot be run this
way.

So this project gives TapeOut circuits private inputs:

- It works on **NAND-only circuits already on X Layer**, not only ours. Give the page a processor address and a
  circuit number; it reads the circuit from the chain (`circuitInfo`, `netlist`) and runs it on two private inputs.
  The page takes circuits of up to 64 inputs, 64 outputs and 5,000 gates.
- Every deal check **is** a TapeOut circuit. The terms compile to a NAND netlist in TAP-02 format, the same bytes in
  both browsers, ready to be taped out.
- The settlement rule is a 39-gate circuit. Before it is trusted, the app reads it from its processor and compares it.

In a scan of 88 public repositories for this hackathon on 28 November, none ran a circuit on private inputs, and one
states in its README that TapeOut has "no shielded inputs" (`artifacts/claude-field-scan-2026-11-28.md`). That scan
sees only public repositories that name the hackathon.

## How it compares

| | What you give up | What Sealed Split does instead |
|---|---|---|
| Haggling in a chat | Someone names a number first, and the other side anchors on it | Both learn only whether there is room for a deal |
| Telling a broker or a mutual friend your limit | You must trust them not to pass it on | Nobody receives the numbers, including us |
| A DEX | Nothing, for an ordinary swap. It is faster and needs no second person. | Not a replacement. The trade page is for a price two people are negotiating, such as a large or unlisted amount. |
| An escrow with a judge | The judge gives one side everything, and decides after a dispute has already gone sour | A private attempt at a split first. If it misses, the judge decides as before. |
| A TapeOut circuit as it is today | Every input is public, so it cannot hold a private number | The same circuit, read from the same processor, run on inputs that stay private |

What this does not have and others do: it works for two people, not a crowd; both must be online at the same time;
and nobody is matched with anybody. You bring the other person.

## How privacy works

- **Method:** garbled circuits (authenticated garbling), from the open-source `emp-wasm` 0.3.2 engine, pinned and
  checked against its published fingerprint on every build. We did not write the cryptography.
- **Where it runs:** inside the two people's browsers, over a direct encrypted connection (WebRTC).
- **The invitation:** one link. It carries the terms, never the numbers. A small message service passes the encrypted
  connection details between the two browsers and sees only ciphertext.
- **On chain:** the public circuit and, in the settlement app, the escrowed payment. Private inputs never go on chain.
- **No privacy network, no zero-knowledge proofs, no secure hardware, no middleman.**

## What has been checked

| Check | Result |
|---|---|
| Every claim about X Layer, against X Layer (`npm run verify`, read-only, no wallet) | 24 of 24 on 29 November. Circuits 7 to 10 byte for byte, the story's numbers on circuit 8, X Layer's own `eval` against the specification, each contract's deployed code against this repository's build, the tokens, and all deployment transactions. It prints a score and names anything that does not match. |
| Automated tests (`npm test`) | 129 pass |
| Contract tests (`forge test --offline` in `contracts/`) | 85 pass. The record contract accepts a record only with both signatures, bound to the fingerprint, the pair and their order, a deadline, the contract and the chain. A different pair recording the same fingerprint cannot block or replace the real pair. |
| Token trade, two Chrome processes with test wallets on a local chain | A private draw, both approvals, both signatures, one transaction: the seller gave 0.5 and received the agreed price, the buyer the reverse, the contract held nothing. No wallet request before a price was agreed. A second trade was signed by both and then cancelled by one: nothing moved and "Swap now" disappeared on both pages. |
| Swap contract with the real WOKB and USD₮0 on a fork of X Layer | 0.01 WOKB for 0.82 USD₮0 moved in one transaction (146,543 gas); the same trade a second time was refused |
| The trade page itself, two Chrome processes, on a fork of X Layer with real WOKB and USD₮0 (`artifacts/claude-try-run/run-fork.sh`) | A seller holding only OKB was offered "Wrap 0.01 OKB into WOKB", wrapped, allowed, signed; one transaction moved 0.01 WOKB one way and 0.84 USD₮0 the other. Both tokens were recognised from the page's short list (WOKB, USD₮0, Circle's USDC, USDG, bridged USDT), so no warning was shown. A second trade was cancelled after both signed. |
| Swap contract tests (14 of the 85) | Refuses one signature, changed terms, a replay, an expired or cancelled trade, a token that takes a fee, a token that tries to start a second trade from inside a transfer; accepts a person's own key on an account that carries code (EIP-7702) and a contract wallet through ERC-1271; its fingerprint of a trade equals the browser's |
| Independent review of the token trade (28 November) | 12 findings, one that blocked mainnet (a worthless token with a familiar name could pass as the real one); see `artifacts/claude-trade-review-2026-11-28.md` |
| Signing and recording a result, two Chrome processes with test wallets on a local chain | Both sign, one transaction stores the record, both hold the same record file, and the file checks out against the chain. Changing the answer, the terms, the salt or either wallet in the file makes the check fail. |
| A second person who takes over two minutes to answer the link | The check still completes |
| Independent review of everything added on 28 November | 15 findings, two of which would have been permanent on mainnet; see `artifacts/claude-independent-review-2026-11-28.md` for each finding and what was done |
| Deployment to X Layer mainnet | Rehearsed on a fork, then run once: four circuits taped out and read back identical to their files, the contracts deployed, 12,668,588 gas and 0.008141 OKB in TapeOut fees (0.0084 OKB in all). The app's own deployment check passes against mainnet. |
| Settlement circuit on mainnet against its specification | X Layer's `eval` of circuit 7 agrees on all 4,096 inputs |
| Each deal-check template against its plain rule | 4,000 sampled answer pairs each, chosen on and around every boundary |
| Settlement circuit against its specification | All 4,096 inputs in the private engine. On 17 November, TapeOut's own `eval` on a fork of X Layer also matched on all 4,096; that comparison has not been rerun since. |
| A circuit that already exists on X Layer mainnet (circuit 1 on processor `0xb00f…5971`, 140 gates) | The private run returned the same nine output bits as the chain's own `eval` for the same input. One circuit, one input. |
| Deal check between two separate Chrome processes joined by a link | Correct answers on both pages in about 1.5 seconds |
| Settlement journey in two browsers on a local chain | Job opened, funded, private draw, both approvals, payment; also no-deal, a second attempt behind a warning, declined signatures, cancelled approvals, an expired job refunded, message-service outage and restart |
| Settlement journey on a fork of X Layer with the real TapeOut processor and USD₮0 | Completed: provider +0.49, buyer −0.50, fees 0.005 + 0.005 |
| Fresh clone | Installs, builds and passes the tests with no path outside the repository |

All browser runs were headless Chrome on one machine with an injected test wallet backed by local test accounts.
The settlement contract has not changed since 18 November; the record contract was added on 28 November.

## Trust and limits

**What you rely on, and on whom.**

- **The cryptography is not ours.** It is the open-source `emp-wasm` 0.3.2 engine, pinned and checked against its
  published fingerprint on every build. If it is wrong, the privacy is wrong.
- **We serve the page.** Whoever controls the site controls the code your browser runs and the contract addresses it
  points approvals at. Nothing in this project protects you from a tampered page.
- **The swap contract and the record contract have no owner.** Nobody can pause, change or drain them, us included.
  `npm run verify` checks that the code on chain is the code in this repository.
- **The escrow has an owner: the address that deployed it.** That address can upgrade the escrow, receives the two
  1% fees and is the judge on jobs opened through the app. Fine for a demonstration, not for real customers.
- **The message service sees only ciphertext.** It can refuse to pass messages, which stops a check; it cannot read one.
- **Two reviews, both by a separate AI reviewer told to find faults, not by an audit firm.** Their findings and what
  was done are in `artifacts/claude-independent-review-2026-11-28.md` and `artifacts/claude-trade-review-2026-11-28.md`.
  The fixes were not re-read by the reviewer.

**Limits.**

- **A token trade needs a counterparty you already have.** There is no list of offers and no matching.
- **A trade's draw can miss.** If you both ticked two of the four prices, one draw gives a deal half the time.
- **A signed trade can be completed by the other person for up to ten minutes.** The page says until when, and has a
  cancel button. Tokens that take a fee on transfer cannot be traded here; the contract refuses them.
- **Two people only.** No votes, no auctions with many bidders.
- **Pure-logic circuits only.** Circuits with memory (latches) or references to other circuits are refused, and the
  page says why.
- **The answer tells you something.** A "yes" means the other side's limits are on your side of yours. Checking again
  with different numbers reveals more, and someone can type an extreme number on purpose to turn the answer into a test
  of one term.
- **Each of you sees the other's network address.** The two browsers connect directly.
- **No guarantee that both see the answer.** As in any two-party computation, one side can learn the answer and close
  the page before the other does.
- **Slow links are slow.** About two seconds on a normal connection; up to a minute or more through a VPN with a long
  delay. The settlement draw gives up after three minutes.
- **A number is whatever the person types.** Nothing verifies it. That suits a limit, which is your own choice, and
  does not suit a fact such as a balance.
- **A deal check by link has no wallet check.** Whoever holds the link is the other person. Signing the result afterwards
  ties it to two wallets.
- **A record proves two wallets signed a result.** It does not prove the result was computed honestly, and it is not a
  contract between the two people. The two wallet addresses and the time are public. Signing works with ordinary
  wallets; contract wallets are not supported on the page yet.
- **The message service is small.** It holds at most 256 open invitations in memory and loses them on restart.
- **Settlement does not guarantee a deal.** One draw can miss a split both would have taken. On a single attempt your
  ticks cannot change which split is drawn; repeated attempts change that and reveal more, so the app warns first.
- **Not a drop-in for the live OKX marketplace.** It works with escrow jobs set up to use our settlement contract from
  the start.
- **Unaudited.** We serve the page, so nothing here protects you from us serving a tampered one.
- **Not yet tried** with a real wallet extension or between two different networks. No job has been run on mainnet yet. The direct
  connection uses a public STUN server and no relay, so some networks will block it.
- **Demand is untested.** No customer has asked for this.

## Run it

Requires Node.js 22 or later.

```sh
npm ci --ignore-scripts
npm run browser:prepare      # fetches the pinned engine and checks its fingerprint
npm run browser:build        # writes build/browser/{index,try,trade,app}.html
npm test
```

To look at the pages, start the preview server with a deployment file and open `http://127.0.0.1:4174/`:

```sh
npm run preview -- --deployment path/to/deployment.json
```

The deal check itself needs no wallet and works with any valid deployment file. Signing a result needs a wallet and a
deployment file that names the record contract. The settlement app needs a
real one: [browser/LOCAL-DEMO.md](browser/LOCAL-DEMO.md) walks through a disposable local chain with Foundry.
Scripts that drive both pages in two real browsers are in `artifacts/claude-try-run/` and `artifacts/claude-ui-run/`.

To host it, `npm run release:prepare` writes `build/hosted-release/`, a small Node service that serves the three pages
and the message service behind an HTTPS proxy. Its `START-HERE.txt` has the settings. The pages can also be served
from one other origin that proxies `/_sealed/` to the service: name that origin in `FRONTEND_ORIGIN` and the service
accepts it, and no other. That is how the live site runs.

## Where data lives

| What | Where | Can it be changed? |
|---|---|---|
| Your private answers | Your browser's memory, for the length of the check | Never stored or sent in readable form |
| The terms of a deal check | In the invitation link; each browser builds the circuit from them and shows its fingerprint | Not on chain |
| The result of a deal check | On the two screens. If both people sign it, a record goes on X Layer (a fingerprint, their two wallet addresses and the time) and each keeps a record file. | The record cannot be changed or removed. It reveals neither the terms nor the answer. |
| The settlement rule (39-gate circuit) | On X Layer, in a TapeOut processor, once taped out | No. A taped-out circuit cannot be altered or removed. |
| A job, its payment, the claim and the payout | On X Layer, in the escrow and settlement contracts | No. They are transactions. |
| The invitation and signed approvals in transit | The message service's memory, encrypted, for at most 30 minutes | Deleted on expiry or restart |
| How many attempts you made on a job | Your browser's local storage | Yes, by clearing the browser, which is why the app does not claim a hard one-attempt limit |

## Where things are

| Path | What |
|---|---|
| `browser/try.*`, `browser/trade.*`, `browser/app.*`, `browser/landing.*` | The four pages |
| `browser/engine.mjs` | Runs one side of the private computation in a Web Worker |
| `src/circuits.mjs` | Turns a list of terms into a TAP-02 NAND circuit |
| `src/bristol.mjs` | Converts any NAND-only TapeOut circuit into the engine's format |
| `src/session.mjs`, `src/settlement.mjs`, `src/job-client.mjs` | Wallet-signed sessions, payment approvals and escrow calls for the settlement app |
| `contracts/` | `ConsentSettlement`, which pays only what both sides signed, tested against OKX's ERC-8183 escrow source; `DealRecord`, which stores a fingerprint both people signed |
| `src/deal-record.mjs` | The fingerprint, the message each wallet signs, and the record file |
| `src/trade.mjs`, `contracts/src/SealedSwap.sol` | The token trade: terms, the draw's inputs and result, the message each wallet signs; and the contract that moves both tokens or neither. No owner, no fee, never holds tokens. |
| `server/` | The message service and the hosted site |
| `test/` | The automated tests |
| `design/` | The design brief and screenshots of every step |
| `docs/video-script.md` | The demo video, shot by shot, with the lines that must stay true |
| `JUDGES.md`, `scripts/verify-xlayer.mjs` | Every claim with where to check it, and the read-only command that checks the on-chain ones |
| `docs/research-notes.md` | The detailed build log: experiments, mechanism findings, evidence plan |
| `artifacts/` | Review notes, measurements and run scripts |

## Licence

MIT, see [LICENSE](LICENSE). It covers everything in this repository, including the three contracts in
`contracts/src/`. Those three files still carry the header they were deployed with (`UNLICENSED`): a contract's
build fingerprint includes its comments, so editing the header would make `npm run verify` report that the code on
chain no longer matches this repository. The header is left alone and this section is the grant.

Code this project uses but does not contain is fetched at build time under its own licence: the `emp-wasm` engine,
OpenZeppelin's contracts and OKX's ERC-8183 escrow source.

The logo is in `design/logo/` (SVG, 256 and 1024 pixel PNG).

## Sources

[TAP-02](https://github.com/TapeOutProtocol/TAPs/blob/main/TAPs/TAP-02.md) ·
[TapeOut whitepaper](https://tapeout.net/TapeOut-Protocol.pdf) ·
[EMP authenticated garbling](https://github.com/emp-toolkit/emp-ag2pc)
