"""Build the 'posted price' rule for 4 ticks as a NAND-only TAP-02 netlist and check it on all 4,096 inputs.

Inputs (12), in pin order:  A0..A3  a0 a1   B0..B3  b0 b1
  A_i / B_i : 1 if the provider / buyer accepts tick i        (private)
  a0 a1 / b0 b1 : each side's two private coin bits
Tick drawn: r = (a0 xor b0) + 2*(a1 xor b1)   -> uniform if EITHER side's coins are uniform
Outputs (5): [deal, tick0, tick1, tick2, tick3]; deal = A_r and B_r; one-hot r only on a deal, all zero otherwise.
"""
import itertools, json, sys
gates = []
def nand(a, b): gates.append((a, b)); return 2 + 12 + len(gates) - 1
def NOT(x): return nand(x, x)
def AND(x, y): return NOT(nand(x, y))
def XOR(x, y): t = nand(x, y); return nand(nand(x, t), nand(y, t))
A = [2, 3, 4, 5]; a = [6, 7]; B = [8, 9, 10, 11]; b = [12, 13]
r0, r1 = XOR(a[0], b[0]), XOR(a[1], b[1]); n0, n1 = NOT(r0), NOT(r1)
sel = [AND(n1, n0), AND(n1, r0), AND(r1, n0), AND(r1, r0)]
ab = [AND(A[i], B[i]) for i in range(4)]
n = [nand(sel[i], ab[i]) for i in range(4)]            # n_i = NOT(tick i is the deal)
deal = nand(AND(n[0], n[1]), AND(n[2], n[3]))          # must be the 5th-from-last signal
outs = [NOT(n[i]) for i in range(4)]                   # the last four signals
netlist = b"".join(bytes([0]) + x.to_bytes(3, "big") + y.to_bytes(3, "big") for x, y in gates)

def run(bits):
    s = [0, 1] + list(bits)
    for x, y in gates: s.append(1 - (s[x] & s[y]))
    return s[-5:]
def spec(bits):
    Am, ac, Bm, bc = bits[0:4], bits[4:6], bits[6:10], bits[10:12]
    r = (ac[0] ^ bc[0]) + 2 * (ac[1] ^ bc[1]); d = Am[r] & Bm[r]
    return [d] + [1 if (d and i == r) else 0 for i in range(4)]
bad = sum(run(bits) != spec(bits) for bits in itertools.product((0, 1), repeat=12))
# no-deal output never depends on the drawn tick; the tick is uniform for any fixed coins of one side
nodeal_ok = all(run(bits) == [0, 0, 0, 0, 0] for bits in itertools.product((0, 1), repeat=12) if spec(bits)[0] == 0)
uniform_ok = all(sorted(((ac[0] ^ c0) + 2 * (ac[1] ^ c1)) for c0 in (0, 1) for c1 in (0, 1)) == [0, 1, 2, 3] for ac in itertools.product((0, 1), repeat=2))
print("gates:", len(gates), "| netlist bytes:", len(netlist), "| mismatches vs spec on 4096 inputs:", bad)
print("no-deal output is always all-zero:", nodeal_ok, "| tick uniform whenever one side's coins are uniform:", uniform_ok)
open("posted-price-4.tapnet.hex", "w").write("0x" + netlist.hex() + "\n")
json.dump({"rule": "posted-price", "ticks": 4, "nIn": 12, "nOut": 5, "gates": len(gates), "bytes": len(netlist),
           "inputOrder": ["A0", "A1", "A2", "A3", "a0", "a1", "B0", "B1", "B2", "B3", "b0", "b1"],
           "outputOrder": ["deal", "tick0", "tick1", "tick2", "tick3"], "exhaustiveMismatches": bad}, open("posted-price-4.json", "w"), indent=1)
