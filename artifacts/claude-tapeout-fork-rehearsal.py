"""Measure the cheapest way to put the 39-gate circuit on X Layer, on a LOCAL FORK only (anvil test key, 127.0.0.1)."""
import json, subprocess, sys, urllib.request, itertools
RPC = "http://127.0.0.1:8547"
import os
KEY, ME = os.environ["REH_KEY"], os.environ["REH_ADDR"]  # throwaway key made for this run, local fork only
FACTORY = "0x1f09daefa827f02cbb40967cc91b259763760761"
NETLIST = open(sys.argv[1]).read().strip()
def sh(*a):
    r = subprocess.run(a, capture_output=True, text=True)
    if r.returncode: raise RuntimeError((r.stderr or r.stdout)[:400])
    return r.stdout.strip()
def call(to, sig, *args): return sh("cast", "call", to, sig, *map(str, args), "--rpc-url", RPC)
def send(to, sig, *args, value=0):
    out = sh("cast", "send", to, sig, *map(str, args), "--value", str(value), "--private-key", KEY, "--rpc-url", RPC, "--json")
    r = json.loads(out); assert r["status"] in ("0x1", 1, "1"), r
    return r
def rpc(method, params):
    req = urllib.request.Request(RPC, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=60))
def num(s): return int(s.split()[0])
gas_price = int(sh("cast", "gas-price", "--rpc-url", "https://rpc.xlayer.tech"))
rows = []
def record(label, r, value): rows.append((label, int(r["gasUsed"], 16), value)); return r

def check_eval(circuits, cid):
    bad = 0
    for bits in itertools.product((0, 1), repeat=12):
        x = sum(b << i for i, b in enumerate(bits))
        data = "0x934d06ea" + f"{cid:064x}" + f"{64:064x}" + f"{2:064x}" + bytes([x & 255, x >> 8]).hex().ljust(64, "0")
        res = rpc("eth_call", [{"to": circuits, "data": data}, "latest"])["result"]
        out = int(res[2 + 128: 2 + 130], 16)                       # first byte of the returned bytes
        A, ac, B, bc = bits[0:4], bits[4:6], bits[6:10], bits[10:12]
        r = (ac[0] ^ bc[0]) + 2 * (ac[1] ^ bc[1]); d = A[r] & B[r]
        want = d | sum((1 << (i + 1)) for i in range(4) if d and i == r)
        bad += out != want
    return bad

def route(label, circuits, transistors):
    mint_price = num(call(transistors, "mintPrice()(uint256)")); proto = num(call(transistors, "protocolFee()(uint256)"))
    fee = num(call(circuits, "TAPEOUT_FEE()(uint256)"))
    v = 39 * mint_price + proto
    record(f"{label}: mint 39 NAND", send(transistors, "mint(uint256,uint256)", 0, 39, value=v), v)
    record(f"{label}: tape out the circuit", send(circuits, "tapeout(bytes,uint32,uint32)", NETLIST, 12, 5, value=fee), fee)
    cid = num(call(circuits, "nextId()(uint256)"))
    info = call(circuits, "circuitInfo(uint256)(uint32,uint32,uint32,uint32)", cid).split()
    owner = call(circuits, "ownerOf(uint256)(address)", cid)
    print(f"{label}: circuit id {cid} on {circuits}; circuitInfo (nIn nOut nState gates) = {info}; owner is us: {owner.lower() == ME.lower()}")
    print(f"{label}: on-chain eval vs our spec, mismatches on all 4096 inputs: {check_eval(circuits, cid)}")


# Route 1: our own processor
deploy_fee = num(call(FACTORY, "deployFee()(uint256)"))
try:
    r = send(FACTORY, "createCPU(string,string,string,uint256,uint256)", "Settle", "STL", "private settlement circuits", 1000, 0, value=deploy_fee)
    record("own processor: create it", r, deploy_fee)
    topic = sh("cast", "sig-event", "CPUCreated(address,address,address,string,uint256,uint256)")
    log = next(l for l in r["logs"] if l["topics"][0] == topic)
    route("own processor", "0x" + log["topics"][1][26:], "0x" + log["topics"][2][26:])
except Exception as e:
    print("own processor route failed:", str(e)[:260])

# Route 2: an existing processor (Overclock's), no processor of our own
C2 = "0xb00f10bb4b2f32c561bf90e205e543d0a2395971"
try:
    route("existing processor", C2, call(C2, "transistors()(address)"))
except RuntimeError as e:
    print("existing processor route failed:", str(e)[:300])

print("\nstep | gas | fee paid (OKB) | gas cost (OKB)")
tot = {}
for label, gas, value in rows:
    key = label.split(":")[0]; cost = value + gas * gas_price; tot[key] = tot.get(key, 0) + cost
    print(f"{label} | {gas:,} | {value/1e18:.10f} | {gas*gas_price/1e18:.10f}")
for k, v in tot.items(): print(f"TOTAL {k}: {v/1e18:.8f} OKB")
print("gas price used:", gas_price, "wei")
