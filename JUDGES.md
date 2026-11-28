# Sealed Split: evidence for judges

Every claim this project makes, and where to check it. The story the claims belong to is in the
[README](README.md#the-story).

## Check it yourself in two minutes

```sh
npm ci --ignore-scripts
npm run verify
```

`npm run verify` reads X Layer mainnet and sends nothing. It needs no wallet and no key. On 29 November 2026 it
printed **24/24 checks passed**. Three of the checks compare each contract's code on chain with this repository's
build; they are skipped, and say so, unless the contracts have been built first (`npm run settlement:prepare`, then
`forge build` in `contracts/`, Foundry 1.8.3).

## Claims and where to check them

| # | Claim | Check | Code | On chain |
|---|---|---|---|---|
| 1 | A TapeOut circuit can be run on two private inputs | `npm test` (`test/bristol.test.mjs`, `test/packages.test.mjs`): the converted circuit gives the same outputs as the plain one. In the app: "Check a deal" → "A circuit already on X Layer". | `src/bristol.mjs`, `browser/engine.mjs` | Works on circuits already there, not only ours: circuit 1 on the same processor was run privately and matched the chain's `eval` (one input) |
| 2 | Circuits 7, 8, 9 and 10 on X Layer are exactly the circuits this repository builds | `npm run verify`: four "byte for byte" checks | `src/circuits.mjs`, `artifacts/claude-posted-price-4.tapnet.hex` | D02, D04, D05, D06 |
| 3 | X Layer's own evaluation of the settlement circuit agrees with its specification on every possible input | `npm run verify`: "all 4,096 inputs" | `src/packages.mjs` | Circuit 7 |
| 4 | The story's numbers give the stated answers on the public circuit | `npm run verify`: two "story" checks | `src/circuits.mjs` | Circuit 8 |
| 5 | The contracts on chain are the code in this repository | `npm run verify`: three "is the code in" checks | `contracts/src/` | D12, D14, D15 |
| 6 | A swap moves both tokens or neither, and only on terms both people signed | `forge test --offline` in `contracts/`: 14 tests in `SealedSwap.t.sol` (one signature, changed terms, replay, expiry, cancel, a token that takes a fee, a token that tries a second trade from inside a transfer) | `contracts/src/SealedSwap.sol` | D15 |
| 7 | The swap contract has no owner and holds no tokens | `npm run verify`: "has no owner and holds no tokens" | `contracts/src/SealedSwap.sol` (no owner, no fee, no upgrade path) | D15 |
| 8 | The trade page asks a wallet for nothing until a price is agreed | `artifacts/claude-try-run/run-chain.sh` with `DRIVER=trade-run.mjs`: prints the wallet requests made before the result, an empty list on both sides | `browser/trade.mjs` | |
| 9 | A real WOKB for USD₮0 swap works through the page, including wrapping OKB | `artifacts/claude-try-run/run-fork.sh`: two Chrome processes on a copy of X Layer | `browser/trade.mjs`, `src/trade.mjs` | On a copy of X Layer, not mainnet; see "Not yet run" |
| 10 | A record stores a fingerprint, two addresses and a time, and nothing else; it needs both signatures | `forge test --offline`: `DealRecord.t.sol` | `contracts/src/DealRecord.sol`, `src/deal-record.mjs` | D14 |
| 11 | A settlement pays only the split both sides signed; otherwise the judge decides as before | `forge test --offline`: `ConsentSettlement.t.sol` and the three review test files, against OKX's ERC-8183 escrow source | `contracts/src/ConsentSettlement.sol` | D08, D12 |
| 12 | The invitation link carries the terms and never anyone's numbers | `npm test` (`test/invite-channel.test.mjs`, `test/invitation-review.test.mjs`) | `browser/invite-channel.mjs`, `server/mailbox.mjs` | Nothing about a check is sent to the chain |
| 13 | Private inputs do not reach the other browser in readable form | Not something a transaction can show. It rests on the garbled-circuit engine, `emp-wasm` 0.3.2, which we did not write; the build checks its published fingerprint. | `browser/engine.mjs`, `scripts/prepare-browser.py` | |
| 14 | The work was reviewed by a reviewer told to find faults, and the faults were fixed | Read the two reports: 15 findings and 12 findings, each with what was done | `artifacts/claude-independent-review-2026-11-28.md`, `artifacts/claude-trade-review-2026-11-28.md` | The second review is why D14 replaced D13 |

Test counts on 29 November: `npm test` 129 pass; `forge test --offline` 85 pass.

## Chain record

X Layer mainnet, chain 196. All sent by the deployment address `0x17930A854237d72B95d313a2310bF28caAD37119`
to TapeOut processor `0xb00f10bb4b2f32c561bf90e205e543d0a2395971` or as contract creations. The same list, in plain
text, is `deployments/transactions.txt`, and `npm run verify` confirms each one succeeded.

| ID | What | Transaction | Gas |
|---|---|---|---|
| D01 | Buy the 39 transistors the settlement circuit needs | [0xea84463c…](https://www.oklink.com/xlayer/tx/0xea84463c4400e695351f81df27463655ab5ec841fb7b2e8d801295557dbefd5f) | 77,129,356 |
| D02 | Circuit **7**: the settlement rule, 39 gates | [0x674d94ce…](https://www.oklink.com/xlayer/tx/0x674d94ce2d231fb77cd5feec83fad142e9ff3fee0635e2dbf12fb3d8c34d9071) | 77,129,361 |
| D03 | Buy the 1,582 transistors for the three deal-check circuits | [0x808daf78…](https://www.oklink.com/xlayer/tx/0x808daf78fdf6e1901b9a36a6017ead8404d6fdeb5b03a1c42bb67e951df4b82e) | 77,129,372 |
| D04 | Circuit **8**: deal check for a freelance project or a job offer, 789 gates | [0x2c1954e5…](https://www.oklink.com/xlayer/tx/0x2c1954e5f5c42cae442721601fae3f46ffea8fca43255222dc918270fa663fba) | 77,129,380 |
| D05 | Circuit **9**: deal check for a token trade, 789 gates | [0x7ca6b4df…](https://www.oklink.com/xlayer/tx/0x7ca6b4dfc84f2fb49aa076d7a26dead1653570727d96cf9ea53157c1bc4ab39d) | 77,129,389 |
| D06 | Circuit **10**: "do we both want to go ahead?", 4 gates | [0xa69f5fdd…](https://www.oklink.com/xlayer/tx/0xa69f5fddd0a658b7e45a035bfd26d441cae3b20b2c8c34513d4b34e187fd7f77) | 77,129,399 |
| D07 | Escrow code (OKX's ERC-8183 source) | [0x0bbc05a9…](https://www.oklink.com/xlayer/tx/0x0bbc05a9c4d098e880bcb977946e20a2f335d5186a92fc5f23eb2f6004364a68) | 77,129,408 |
| D08 | Escrow `0xB2Db91F46db518BEE0a66489A72a5EdD81247a5c` | [0x80bb20cf…](https://www.oklink.com/xlayer/tx/0x80bb20cffcfce419966e3b001cf3c54852578a6a6089c92965ff4615c6f41fc6) | 77,129,412 |
| D09 | Escrow accepts USD₮0 | [0xa8114d1a…](https://www.oklink.com/xlayer/tx/0xa8114d1ae746b4d98ee56629127c193fb237b9804c74aa1b5e352dc49789e58c) | 77,129,417 |
| D10 | Escrow platform fee set to 1% | [0x368589d1…](https://www.oklink.com/xlayer/tx/0x368589d17eb4ba692018144b310a2702a3e13f1a4fdfd644a459cb05f7c55989) | 77,129,422 |
| D11 | Escrow judge fee set to 1% | [0x8abf3d1a…](https://www.oklink.com/xlayer/tx/0x8abf3d1ad809f765a3850658c4b7027a3ada5ca6ceabb71e4dbc639d8d023a19) | 77,129,427 |
| D12 | Settlement contract `0x4C77fcA933B1805CF4BAC90507caFa5fe5C2Cc34` | [0x8ae37ea1…](https://www.oklink.com/xlayer/tx/0x8ae37ea1b17f58159c811516a8d619bfdaa65be89433b6a274c15d8725fa6c79) | 77,129,431 |
| D13 | First record contract `0xF67151f227625C8d190cF4b50Cb06184EA635D36` (replaced, never used) | [0x5e409381…](https://www.oklink.com/xlayer/tx/0x5e409381162c59900199f92572d2bcaa1bd8dbae77524e2f9fa87120b4a09a12) | 77,129,436 |
| D14 | Record contract `0x57Bad500C5252a25CE4948c72919765892c148B6` | [0x3dc9a338…](https://www.oklink.com/xlayer/tx/0x3dc9a33876c095a0201e7160af28782b4a65391c087145dde0ae1b79bad100fc) | 77,137,319 |
| D15 | Swap contract `0x4EE1A567c4a7fd37b4D04628127A86f2330291Ae` | [0x83ce5fa8…](https://www.oklink.com/xlayer/tx/0x83ce5fa8fb7ed0e1cd357e44ea869883816b260c77f94f637d2b33b280aeab0a) | 77,137,324 |

Total cost of everything above: about 0.0084 OKB, of which 0.0081 OKB was TapeOut's own fees for transistors and
tape-outs.

## Not yet run

Stated here so nobody has to find out by asking.

| What | Status |
|---|---|
| A token trade on mainnet with two real wallet extensions | Not yet. Run on a copy of X Layer with the real tokens and test wallets (claim 9). |
| A job funded, settled and paid on mainnet | Not yet. Run on a copy of X Layer with the real TapeOut processor and USD₮0. |
| A deal-check result signed and recorded on mainnet | Not yet. Run on a local chain with test wallets. |
| The site at a public address | Not yet. It runs from this repository (`npm run preview`). |
| Two people on two different networks | Not yet. Every run so far was two browsers on one machine. |
| A second look at the fixes by the reviewer | Not done. |

## What we do not claim

- That the answer reveals nothing. A "yes" tells you the other side's limits are on your side of yours, and trying
  again with other numbers tells you more.
- That both people always see the result. One side can learn it and close the page first.
- That a number someone types is true. Nothing verifies it; it is their own limit.
- That the trade page is a better way to do an ordinary swap. A DEX is faster. It is for a price two people are
  negotiating.
- That anyone has asked for this. Demand is untested.
- That this plugs into OKX's existing marketplace. It works with escrow jobs set up to use our settlement contract.
