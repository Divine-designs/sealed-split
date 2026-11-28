#!/usr/bin/env bash
# The trade page in two browsers against a local copy of X Layer: real WOKB and USD₮0, the rehearsed
# swap contract, test wallets. Nothing is sent to the real chain.
set -u
export PATH=$HOME/.foundry-v1.8.3/bin:$PATH
BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; export LAB=${LAB:-$(cd "$(dirname "$0")/../.." && pwd)}; cd "$(dirname "$0")"
F="$PWD/fork"; rm -rf "$F"; mkdir -p "$F/out" shots
anvil --fork-url https://rpc.xlayer.tech --port 8547 --auto-impersonate --silent > "$F/anvil.log" 2>&1 & AP=$!
for i in $(seq 1 60); do [ "$(cast chain-id --rpc-url http://127.0.0.1:8547 2>/dev/null)" = "196" ] && break; sleep 0.5; done
[ -f "$LAB/deployments/.xlayer-state" ] && cp "$LAB/deployments/.xlayer-state" "$F/state"
(cd "$LAB" && RPC=http://127.0.0.1:8547 PUBLIC_RPC=http://127.0.0.1:8547 UNLOCKED_FROM=0x17930A854237d72B95d313a2310bF28caAD37119 STATE="$F/state" OUT="$F/out" CONFIRM=yes scripts/deploy-xlayer.sh) > "$F/deploy.log" 2>&1 || { echo "deployment on the copy failed"; tail -3 "$F/deploy.log"; kill $AP; exit 1; }
cp "$F/out/xlayer.json" local-deployment.json; touch deploy.log
node fund-fork.mjs http://127.0.0.1:8547 0x70997970C51812dc3A010C7d01b50e0d17dc79C8 || { kill $AP; exit 1; }
(cd "$LAB" && exec node scripts/preview-server.mjs --deployment "$OLDPWD/local-deployment.json" --port 4175) > preview.log 2>&1 & SPID=$!
PA=$(mktemp -d "$PWD/pA.XXXXXX"); PB=$(mktemp -d "$PWD/pB.XXXXXX")
"$BIN" --headless=new --remote-debugging-port=9333 --user-data-dir="$PA" --no-first-run --disable-extensions about:blank > cA.log 2>&1 & CA=$!
"$BIN" --headless=new --remote-debugging-port=9334 --user-data-dir="$PB" --no-first-run --disable-extensions about:blank > cB.log 2>&1 & CB=$!
trap "kill $CA $CB $SPID $AP 2>/dev/null; sleep 0.5; rm -rf '$PA' '$PB'" EXIT
for port in 9333 9334; do for i in $(seq 1 60); do curl -s -m 1 http://127.0.0.1:$port/json/version > /dev/null && break; sleep 0.25; done; done
for i in $(seq 1 40); do curl -s -m 1 -o /dev/null http://127.0.0.1:4175/trade.html && break; sleep 0.25; done
RPC=http://127.0.0.1:8547 CHAIN_HEX=0xc4 SELL_TOKEN=0xe538905cf8410324e03A5A23C1c177a474D59b2b PAY_TOKEN=0x779Ded0c9e1022225f8E0630b35a9b54bE713736 SELL_DEC=18 SELL_AMT=0.01 PRICES=0.80,0.82,0.84,0.86 KNOWN=1 node trade-run.mjs http://127.0.0.1:4175/
