"""Compare selection rules for private split settlement by exhaustive enumeration.

Model. K ordered ticks 0..K-1 (provider payout rises with the index). The provider accepts every tick >= s,
the buyer every tick <= b. Types (s, b) are independent and uniform on 0..K-1. A deal at tick r is worth
r - s + 1/2 to the provider and b - r + 1/2 to the buyer; no deal is worth 0 to both (they go to arbitration).
Everything is exact (fractions), nothing is sampled.

Rules, as functions of the REPORTED thresholds (s', b'):
  first   deal at the lowest common tick (the current diagnostic rule)
  mid     deal at the middle common tick, floor((s'+b')/2)
  uniform deal at a tick drawn uniformly from the common ticks
  posted  a tick r is drawn uniformly from ALL K ticks, independently of the reports; deal iff s' <= r <= b'.
          On no deal, r is not shown.
"""
import sys, itertools, math
from fractions import Fraction as F
from collections import defaultdict

def outcomes(rule, s, b, K):
    """-> list of (probability, tick or None)"""
    if rule == "posted":
        ok = [r for r in range(K) if s <= r <= b]
        res = [(F(1, K), r) for r in ok]
        if len(ok) < K: res.append((F(K - len(ok), K), None))
        return res
    if s > b: return [(F(1), None)]
    if rule == "first": return [(F(1), s)]
    if rule == "mid": return [(F(1), (s + b) // 2)]
    if rule == "uniform": return [(F(1, b - s + 1), r) for r in range(s, b + 1)]
    raise ValueError(rule)

def H(ps):
    t = sum(ps); return -sum(float(p / t) * math.log2(float(p / t)) for p in ps if p)

def analyse(rule, K):
    prior = F(1, K * K)
    # efficiency
    overlap = [(s, b) for s in range(K) for b in range(K) if s <= b]
    eff = sum(sum(p for p, r in outcomes(rule, s, b, K) if r is not None) for s, b in overlap) / len(overlap)
    # leakage: for each party, joint over (own type, output) -> distribution over the other's type
    def leak(me):  # me = 'P' learns b, 'B' learns s
        views = defaultdict(lambda: defaultdict(F))
        for s in range(K):
            for b in range(K):
                for p, r in outcomes(rule, s, b, K):
                    own, other = (s, b) if me == "P" else (b, s)
                    views[(own, r)][other] += prior * p
        exact = sum(sum(d.values()) for d in views.values() if len([v for v in d.values() if v]) == 1)
        exact_deal = sum(sum(d.values()) for (own, r), d in views.items() if r is not None and len([v for v in d.values() if v]) == 1)
        p_deal = sum(sum(d.values()) for (own, r), d in views.items() if r is not None)
        ent = sum(float(sum(d.values())) * H(list(d.values())) for d in views.values())
        return float(exact), (float(exact_deal / p_deal) if p_deal else 0.0), ent
    # incentives: best gain from misreporting, (a) in expectation against a truthful uniform opponent,
    # (b) dominant-strategy check: is truth weakly best against EVERY opponent report?
    def u(me, true, s_rep, b_rep):
        tot = F(0)
        for p, r in outcomes(rule, s_rep, b_rep, K):
            if r is not None: tot += p * ((r - true + F(1, 2)) if me == "P" else (true - r + F(1, 2)))
        return tot
    gain = F(0); dominant = True; example = None
    for me in "PB":
        for true in range(K):
            def eu(rep): return sum(u(me, true, rep, o) if me == "P" else u(me, true, o, rep) for o in range(K)) / K
            best = max(range(K), key=eu)
            if eu(best) - eu(true) > gain: gain = eu(best) - eu(true); example = (me, true, best)
            for o in range(K):
                for rep in range(K):
                    a = u(me, true, rep, o) if me == "P" else u(me, true, o, rep)
                    t = u(me, true, true, o) if me == "P" else u(me, true, o, true)
                    if a > t: dominant = False
    return eff, leak("P"), leak("B"), gain, dominant, example

if __name__ == "__main__":
    for K in (4, 5, 8, 11):
        base = math.log2(K)
        print(f"\nK = {K} ticks (prior uncertainty about the other side: {base:.2f} bits)")
        print(f"{'rule':8} {'deal when one exists':>21} {'P pins buyer exactly (on a deal)':>33} {'B pins provider exactly (on a deal)':>36} {'bits left P/B':>15} {'lying pays?':>26}")
        for rule in ("first", "mid", "uniform", "posted"):
            eff, (pe, ped, pent), (be, bed, bent), gain, dom, ex = analyse(rule, K)
            lie = "no (truth is dominant)" if dom else f"yes, +{float(gain):.3f} e.g. {ex}"
            print(f"{rule:8} {float(eff)*100:20.1f}% {ped*100:32.1f}% {bed*100:35.1f}% {pent:7.2f}/{bent:<7.2f} {lie:>26}")
