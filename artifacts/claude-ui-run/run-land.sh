#!/usr/bin/env bash
set -u
BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; LAB=${LAB:-$(cd "$(dirname "$0")/../.." && pwd)}
cat > /dev/null <<X
X
echo '{"version":1,"chainId":"31337","rpcUrl":"http://127.0.0.1:8545","escrow":"0x1111111111111111111111111111111111111111","adapter":"0x2222222222222222222222222222222222222222","processor":"0x3333333333333333333333333333333333333333","circuitId":"1"}' > land-deployment.json
(cd "$LAB" && node scripts/preview-server.mjs --deployment "$OLDPWD/land-deployment.json" --port 4174) > preview.log 2>&1 & SPID=$!
PA=$(mktemp -d "$PWD/profileL.XXXXXX")
"$BIN" --headless=new --remote-debugging-port=9333 --user-data-dir="$PA" --no-first-run --no-default-browser-check --disable-extensions --window-size=1440,900 about:blank > chromeL.log 2>&1 & CA=$!
trap "pkill -f scripts/preview-server.mjs 2>/dev/null; kill $CA $SPID 2>/dev/null; sleep 0.5; rm -rf '$PA'" EXIT
for i in $(seq 1 60); do curl -s -m 1 http://127.0.0.1:9333/json/version > /dev/null && break; sleep 0.25; done
for i in $(seq 1 40); do curl -s -m 1 -o /dev/null http://127.0.0.1:4174/ && break; sleep 0.25; done
node land.mjs
