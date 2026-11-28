"""Repeating the private step: does it pay to turn down an acceptable price and wait for a better draw?
Provider with true limit s plays reported limits (a1..an), one per attempt; the buyer is truthful with a uniform
limit. A deal at tick r is worth r - s + 1/2 to the provider; no deal is worth 0; waiting costs nothing in this model
(which flatters waiting: in reality a retry needs the other side's fresh consent and the job's clock is running)."""
import sys, itertools
from fractions import Fraction as F
K = int(sys.argv[1]) if len(sys.argv) > 1 else 4
def eu(s, reports):
    tot = F(0)
    for b in range(K):
        alive = F(1)
        for a in reports:
            ok = [r for r in range(K) if a <= r <= b]
            for r in ok: tot += F(1, K) * alive * F(1, K) * (r - s + F(1, 2))
            alive *= (1 - F(len(ok), K))
    return tot
for n in (1, 2, 3):
    worst = (F(0), None)
    for s in range(K):
        truthful = eu(s, (s,) * n)
        best = max(itertools.product(range(K + 1), repeat=n), key=lambda rep: eu(s, rep))
        gain = eu(s, best) - truthful
        if gain > worst[0]: worst = (gain, (s, best, float(truthful), float(eu(s, best))))
    if worst[1]:
        s, best, t, e = worst[1]
        print(f"up to {n} attempt(s): waiting pays. Largest gain {float(worst[0]):.4f} ({float(worst[0])/t*100:.0f}% more than honest play): true limit {s}, plays limits {best}")
    else:
        print(f"up to {n} attempt(s): no strategy beats honest play")
