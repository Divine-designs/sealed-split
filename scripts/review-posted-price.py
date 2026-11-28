"""Exact independent checks of posted-price success, inference and incentives.

Checks intended function only, not malicious-secure execution or commercial demand.
"""
from fractions import Fraction as F
from pathlib import Path
import json

K = 4
pairs = [(s, b) for s in range(K) for b in range(K) if s <= b]
rates = [F(b - s + 1, K) for s, b in pairs]
conditional = sum(rates) / len(rates)
unconditional = sum(rates) / (K * K)
assert conditional == F(1, 2)
assert unconditional == F(5, 16)
assert sorted(set(rates)) == [F(1, 4), F(1, 2), F(3, 4), F(1)]

# Buyer accepts every tick. Provider cutoffs s=0..3 are initially equally likely.
# A no-deal outcome rules out s=0 entirely, even though the price remains hidden.
likelihood = [F(s, K) for s in range(K)]
posterior = [p / sum(likelihood) for p in likelihood]
assert posterior == [F(0), F(1, 6), F(1, 3), F(1, 2)]

# A public central tick beats uniform drawing in this same illustrative prior.
fixed = [F(sum(s <= tick <= b for s, b in pairs), len(pairs)) for tick in range(K)]
assert max(fixed) == F(3, 5)

# General arbitrary positive/negative utilities on four outcomes; truth means
# accepting exactly the positive ones. One independent draw; no signaling value.
checks = 0
for utility_mask in range(16):
    for other_mask in range(16):
        for report_mask in range(16):
            for tick in range(K):
                utility = 1 if utility_mask >> tick & 1 else -1
                truthful = utility if utility_mask >> tick & 1 and other_mask >> tick & 1 else 0
                reported = utility if report_mask >> tick & 1 and other_mask >> tick & 1 else 0
                assert reported <= truthful
                checks += 1

report = {
    'status': 'Independent ideal-function analysis; not a live success forecast',
    'packages': K,
    'assumptions': ['independent uniform monotone cutoffs s,b in 0..3',
                    'uniform tick independent of reports', 'single round',
                    'utilities relative to fixed fallback; no information value or future bargaining'],
    'conditionalSuccessGivenOverlap': str(conditional),
    'unconditionalSuccessUnderSamePrior': str(unconditional),
    'possibleSuccessRatesForAnOverlappingPair': [str(p) for p in sorted(set(rates))],
    'bestFixedPriceConditionalSuccessUnderSamePrior': str(max(fixed)),
    'noDealCounterexample': {'ownAcceptance': 'all four', 'otherPossibleCutoffs': [0,1,2,3],
                            'uniformPrior': ['1/4'] * 4, 'posteriorAfterNoDeal': [str(p) for p in posterior]},
    'truthfulnessChecks': checks,
    'claim': 'Truthful acceptance is weakly dominant in the stated ideal one-shot payoff model, not a guarantee of honest real-world behavior.',
}
out = Path(__file__).resolve().parents[1] / 'artifacts/codex-posted-price-review.json'
out.write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report, indent=2))
