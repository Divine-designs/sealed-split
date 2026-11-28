"""Open haggling versus the private step, on the same cases. Exact enumeration, no sampling.

Menu: K ordered payouts to the provider (tick 0 lowest). The provider accepts every tick >= s, the buyer every
tick <= b. All K*K pairs (s, b) are weighted equally. A deal "exists" when s <= b.

PROCESSES
  open     Open proposal and counter-proposal with HONEST CONCESSION (a stylised model, not observed behaviour):
           the two sides alternate; each proposes its best tick it has not yet proposed and concedes one tick at a
           time, never past its own limit; the other side accepts the first proposal it finds acceptable. If a side
           has nothing left to propose it says so. Averaged over who speaks first.
  fixed    Private yes/no on ONE public price chosen in advance (the best single tick for this prior).
  private  The hidden posted-price step: one tick drawn independently of both inputs; deal iff both accept it;
           the tick is not shown when there is no deal.
  private3 The private step repeated up to three times with fresh consent and a fresh draw, stopping at a deal.

A party's knowledge is computed, not argued: it is the set of opponent limits that would have produced exactly the
transcript that party saw, given its own limit.
"""
import sys, math
from fractions import Fraction as F
from collections import defaultdict
K = int(sys.argv[1]) if len(sys.argv) > 1 else 4

def open_transcripts(s, b, first):
    """-> [(prob, transcript, deal_tick or None)]; deterministic, so one entry."""
    nb, np_ = 0, K - 1            # next proposals: buyer climbs from 0, provider descends from K-1
    t = []; turn = first
    while True:
        if turn == "B":
            if nb > b:                                  # buyer has nothing left it would pay
                t.append(("B", "stop"))
                if np_ < s: return [(F(1), tuple(t), None)]   # provider is also out
            else:
                t.append(("B", nb))
                if nb >= s: return [(F(1), tuple(t), nb)]     # provider accepts
                nb += 1
        else:
            if np_ < s:
                t.append(("P", "stop"))
                if nb > b: return [(F(1), tuple(t), None)]
            else:
                t.append(("P", np_))
                if np_ <= b: return [(F(1), tuple(t), np_)]
                np_ -= 1
        turn = "P" if turn == "B" else "B"
        if len(t) > 4 * K + 4: raise RuntimeError("no termination")

def fixed_transcripts(s, b, tick):
    yes_p, yes_b = s <= tick, tick <= b
    deal = tick if (yes_p and yes_b) else None
    # each side sees: its own answer and the deal bit (the price is public)
    return [(F(1), ("fixed", tick, deal is not None), deal)]

def private_transcripts(s, b, attempts):
    """outcomes: deal at r on attempt j, or `attempts` no-deals. Returns [(prob, (j, r) or None)]"""
    p = F(max(0, b - s + 1), K); out = []; miss = F(1)
    for j in range(1, attempts + 1):
        for r in range(max(s, 0), b + 1):
            out.append((miss * F(1, K), (j, r), r))
        miss *= (1 - p)
    out.append((miss, ("no deal", attempts), None))
    return [o for o in out if o[0]]

def run(name):
    views = {"P": defaultdict(lambda: defaultdict(F)), "B": defaultdict(lambda: defaultdict(F))}
    exist = F(0); reached = F(0); msgs = F(0); surplus_p = F(0); surplus_b = F(0)
    lies = None
    best_tick = max(range(K), key=lambda r: sum(1 for s in range(K) for b in range(K) if s <= r <= b))
    for s in range(K):
        for b in range(K):
            w = F(1, K * K)
            if name == "open":
                outs = [(q / 2, ("first=" + f,) + tr, d) for f in "BP" for q, tr, d in open_transcripts(s, b, f)]
            elif name == "fixed":
                outs = fixed_transcripts(s, b, best_tick)
            else:
                outs = private_transcripts(s, b, 3 if name == "private3" else 1)
            for q, tr, d in outs:
                if s <= b:
                    exist += w * q
                    if d is not None: reached += w * q; surplus_p += w * q * (d - s); surplus_b += w * q * (b - d)
                if name == "open": msgs += w * q * (len(tr) - 1)
                elif name == "fixed": msgs += w * q
                else: msgs += w * q * (tr[0] if d is not None else tr[1])
                # what each side sees. In `fixed`, a side that said no learns nothing from the deal bit.
                if name == "fixed":
                    vp = ("fixed", best_tick, d is not None) if s <= best_tick else ("fixed", best_tick, "said no")
                    vb = ("fixed", best_tick, d is not None) if best_tick <= b else ("fixed", best_tick, "said no")
                else:
                    vp = vb = tr
                views["P"][(s, vp, d)][b] += w * q
                views["B"][(b, vb, d)][s] += w * q
    def pinned(me, when):
        tot = hit = F(0)
        for (own, tr, d), dist in views[me].items():
            m = sum(dist.values())
            other_ok = [o for o, v in dist.items() if v]
            is_deal = d is not None
            # "no deal exists" cases only, for the no-deal column
            if when == "deal" and is_deal: tot += m; hit += m if len(other_ok) == 1 else 0
            if when == "nodeal_exists_not":
                for o, v in dist.items():
                    s_, b_ = (own, o) if me == "P" else (o, own)
                    if s_ > b_ and not is_deal: tot += v; hit += v if len(other_ok) == 1 else 0
        return float(hit / tot) if tot else float("nan")
    return dict(name=name, reached=float(reached / exist), msgs=float(msgs),
                p_pins_on_deal=pinned("P", "deal"), b_pins_on_deal=pinned("B", "deal"),
                p_pins_no_overlap=pinned("P", "nodeal_exists_not"), b_pins_no_overlap=pinned("B", "nodeal_exists_not"),
                share_p=float(surplus_p / (surplus_p + surplus_b)) if surplus_p + surplus_b else float("nan"),
                best_tick=best_tick)

print(f"K = {K} payout options; all {K*K} pairs of limits weighted equally; a deal exists in {K*(K+1)//2} of them\n")
hdr = ["process", "deal reached when one exists", "avg steps", "provider pins buyer's limit (on a deal)", "buyer pins provider's limit (on a deal)",
       "limits pinned when NO deal exists (prov / buyer)", "provider's share of the gain"]
print(" | ".join(hdr))
for n in ("open", "fixed", "private", "private3"):
    r = run(n)
    print(f"{n} | {r['reached']*100:.1f}% | {r['msgs']:.2f} | {r['p_pins_on_deal']*100:.1f}% | {r['b_pins_on_deal']*100:.1f}% | "
          f"{r['p_pins_no_overlap']*100:.1f}% / {r['b_pins_no_overlap']*100:.1f}% | {r['share_p']*100:.1f}%")
print("\nfixed price used: tick", run("fixed")["best_tick"])
