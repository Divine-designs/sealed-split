# Selection rule and consent-to-payment (Claude, 2026-11-17)

Covers the two problems named after the native experiment. Nothing was deployed, signed with a real key or sent
on chain. Everything here is new `claude-*` files in `artifacts/`; no existing file was changed.

## 1. Selection rule

### Method
`claude-mechanism-analysis.py` enumerates every pair of thresholds exactly (fractions, no sampling). K ordered ticks,
the provider accepts every tick >= s, the buyer every tick <= b, types uniform and independent. A deal at tick r is
worth r - s + 1/2 to the provider and b - r + 1/2 to the buyer; no deal is worth 0. Run: `python3 claude-mechanism-analysis.py`.

### Result for K = 4 (other sizes in the script output; same ordering at K = 5, 8, 11)

| Rule | Deal reached when one exists | Provider pins buyer's limit exactly (on a deal) | Buyer pins provider's limit exactly (on a deal) | Bits of uncertainty left (provider / buyer, of 2.00) | Does lying pay? |
|---|---|---|---|---|---|
| first common tick (current diagnostic) | 100% | 10% | 100% | 1.34 / 0.42 | yes, +0.750 |
| middle common tick | 100% | 20% | 60% | 0.92 / 0.67 | yes, +0.375 |
| uniform over common ticks | 100% | 20.8% | 20.8% | 1.10 / 1.10 | yes, +0.250 |
| **posted price** (tick drawn independently of both inputs) | **50%** | 20% | 20% | **1.66 / 1.66** | **no: truth is dominant** |

"Lying pays" is the best expected gain from misreporting against a truthful, uniformly distributed opponent; for the
posted rule the script also checks the stronger property that truth is weakly best against every opponent report.
`claude-mechanism-mask-check.py` repeats that for arbitrary 4-bit masks and every drawn tick: 0 violations.

### What the posted-price rule is
A tick r is drawn independently of both private inputs. There is a deal at r iff both accept r. On no deal, r is not
shown. Consequences, all of which follow from r not depending on the inputs:
- Reporting your true acceptable set is a dominant strategy (it cannot change r, only whether you take it).
- A deal at r reveals only what any deal at r must reveal: the other side accepts r.
- A party that would not have accepted r learns nothing. A party that would have learns only "no deal", without r.
- The 20% "pins exactly" figure is the edge case where the drawn tick is the last one the other side could accept
  (for example a deal at the top tick). No rule that announces a deal at that tick can avoid it.

### The cost, stated plainly
It fails about half the time even when a deal exists (50% at K = 4, 41.7% at K = 8). This is not a defect to engineer
away: for two-sided private values no rule is at once always-successful, truthful, budget-balanced and voluntary
(Myerson and Satterthwaite, 1983; cited from memory, not re-read). The three always-successful rules above pay for
it with lying incentives and larger leaks. A fixed public price at the best single tick does better than a uniform
draw (60% at K = 4 and 5, 55.6% at K = 8) and keeps truthfulness, but someone has to choose it and both must accept
that choice before entering inputs. A second round at a fresh tick is possible only with fresh consent from both, and
each round reveals up to one more yes/no; waiting for a better draw then becomes a strategy, so truthfulness is lost.

### The circuit
`claude-posted-price-circuit.py` builds it; `claude-posted-price-4.tapnet.hex` is the raw TAP-02 netlist (same `0x`
hex convention as `selector-4.tapnet.hex`); `claude-posted-price-4.json` has the pins.
- 39 NAND gates, 273 bytes, nIn = 12, nOut = 5.
- Inputs: `A0..A3 a0 a1 B0..B3 b0 b1`. A/B are acceptance bits; a/b are two private coin bits per side.
- Tick: `r = (a0 xor b0) + 2*(a1 xor b1)`, uniform if either side's coins are uniform.
- Outputs: `[deal, tick0, tick1, tick2, tick3]`, one-hot only on a deal, all zero otherwise (same shape as the selector).
- Checked on all 4,096 inputs against the spec in Python, and again with this lab's own `validateCircuit` and
  `evaluatePlain` (`node claude-posted-price-crosscheck.mjs claude-posted-price-4.tapnet.hex`): 0 mismatches.
  `circuitDigest`: `b9d4807555238350f210723743a43610101386354d9e755c368549b8b6bcb04b`.
- NOT done: run through the native EMP backend; taped out; compared with an on-chain `eval`.

## 2. Consent to payment

`claude-SettlementEvaluator.t.sol` (contract and tests in one file). Drop into `okx/base-contracts` at commit
`142e669` under `test/`, run `forge test --match-contract SettlementEvaluatorTest`. Result here: 12 passed, 0 failed
(one test first failed because of an ordering mistake in the test itself, a signature computed after `expectRevert`;
fixed and extended, the contract was not changed).

Design: an ERC-8183 evaluator that offers one extra exit. Both parties sign one EIP-712 `Settlement` that binds job id,
client, provider, token, budget, provider amount, deliverable, a `termsHash` for the off-chain session (circuit digest,
tick list and order, nonce), the escrow's two fee rates as seen at signing, and a deadline. The domain binds chain id
and this contract. `settle` checks all of it, then `approveClaim` and `reject` in one transaction. With no agreement a
fixed arbiter decides all-or-nothing. Signatures are checked with OpenZeppelin `SignatureChecker`, so contract wallets work.

| Tested | Result |
|---|---|
| Signed 60/40 split | provider 60, client 40, escrow empty, job closed |
| With 1% platform and 2% evaluator fee | client refund exactly 40; provider 58.2; fees swept to the fee recipient |
| 0% and 100% splits | both valid |
| One signature only, either side refusing, a stranger signing | revert, funds and job untouched |
| Amount changed after signing | revert |
| On-chain claim differs from signed amount | revert |
| Expired consent | revert |
| Replay on another job, on another evaluator contract, or twice | revert |
| Escrow fee changed after signing | revert |
| After final submission | revert (no split possible) |
| No agreement | arbiter completes or rejects in full; nobody else can |

Limits:
- Either party can still refuse to sign after seeing the result. Nothing moves, but the refuser has learned the other
  side accepted that tick. Having the circuit release pre-signed consents would narrow this; not built.
- The provider must post a claim for the agreed amount first, a separate transaction that makes the amount public.
- The settlement amount is public on chain. Private negotiation is not private settlement.
- The signatures prove consent to a split, not that the private computation ran or ran honestly.
- Spike code: unaudited, mock token, no fuzzing, no live deployment, no real arbiter.
