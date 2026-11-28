"""Posted-price rule, 4 ticks, arbitrary 4-bit masks: is the truthful mask weakly best against EVERY opponent mask
and every drawn tick? Also: success rate of a fixed public price versus a uniformly drawn one."""
from fractions import Fraction as F
K = 4
def truth_mask(me, t): return [1 if (i >= t if me == "P" else i <= t) else 0 for i in range(K)]
def value(me, t, r): return (r - t + F(1, 2)) if me == "P" else (t - r + F(1, 2))
violations = 0
for me in "PB":
    for t in range(K):
        tm = truth_mask(me, t)
        for opp in range(16):
            om = [(opp >> i) & 1 for i in range(K)]
            for rep in range(16):
                rm = [(rep >> i) & 1 for i in range(K)]
                for r in range(K):   # dominance per drawn tick, the strongest form
                    u_rep = value(me, t, r) if (rm[r] and om[r]) else 0
                    u_tru = value(me, t, r) if (tm[r] and om[r]) else 0
                    violations += u_rep > u_tru
print("cases where some other mask beats the truthful one (any opponent mask, any tick):", violations)
for K in (4, 5, 8):
    ov = [(s, b) for s in range(K) for b in range(K) if s <= b]
    uni = sum(F(b - s + 1, K) for s, b in ov) / len(ov)
    best = max(range(K), key=lambda r: sum(s <= r <= b for s, b in ov))
    fixed = F(sum(s <= best <= b for s, b in ov), len(ov))
    print(f"K={K}: deal reached when one exists: uniform draw {float(uni)*100:.1f}% | one fixed public price (tick {best}) {float(fixed)*100:.1f}%")
