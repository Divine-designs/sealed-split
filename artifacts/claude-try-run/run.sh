#!/usr/bin/env bash
set -u
BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; LAB=${LAB:-$(cd "$(dirname "$0")/../.." && pwd)}; cd "$(dirname "$0")"
echo '{"version":1,"chainId":"31337","rpcUrl":"http://127.0.0.1:8545","escrow":"0x1111111111111111111111111111111111111111","adapter":"0x2222222222222222222222222222222222222222","processor":"0x3333333333333333333333333333333333333333","circuitId":"1"}' > dep.json
(cd "$LAB" && exec node scripts/preview-server.mjs --deployment "$OLDPWD/dep.json" --port 4175) > preview.log 2>&1 & SPID=$!
PA=$(mktemp -d "$PWD/pA.XXXXXX"); PB=$(mktemp -d "$PWD/pB.XXXXXX")
"$BIN" --headless=new --remote-debugging-port=9333 --user-data-dir="$PA" --no-first-run --disable-extensions about:blank > cA.log 2>&1 & CA=$!
"$BIN" --headless=new --remote-debugging-port=9334 --user-data-dir="$PB" --no-first-run --disable-extensions about:blank > cB.log 2>&1 & CB=$!
trap "kill $CA $CB $SPID 2>/dev/null; sleep 0.5; rm -rf '$PA' '$PB'" EXIT
for port in 9333 9334; do for i in $(seq 1 60); do curl -s -m 1 http://127.0.0.1:$port/json/version > /dev/null && break; sleep 0.25; done; done
for i in $(seq 1 40); do curl -s -m 1 -o /dev/null http://127.0.0.1:4175/try.html && break; sleep 0.25; done
node try.mjs http://127.0.0.1:4175/
