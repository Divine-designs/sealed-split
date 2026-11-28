#!/usr/bin/env bash
# The UNMODIFIED app against a local fork of live X Layer: real TapeOut processor, real USDT contract, throwaway keys.
set -u
export PATH=$HOME/.foundry-v1.8.3/bin:$PATH
BIN="$1"; LAB=/Users/you/Desktop/private-tapeout-lab
bash fork.sh > fork.out 2>&1 || { echo "fork setup failed"; cut -c1-300 fork.out; kill $(cat anvil.pid 2>/dev/null) 2>/dev/null; exit 1; }
(cd "$LAB" && node scripts/preview-server.mjs --deployment "$OLDPWD/fork-deployment.json" --port 4174) > preview.log 2>&1 & SPID=$!
PA=$(mktemp -d "$PWD/profileA.XXXXXX"); PB=$(mktemp -d "$PWD/profileB.XXXXXX")
"$BIN" --headless=new --remote-debugging-port=9333 --user-data-dir="$PA" --no-first-run --no-default-browser-check --disable-extensions about:blank > chromeA.log 2>&1 & CA=$!
"$BIN" --headless=new --remote-debugging-port=9334 --user-data-dir="$PB" --no-first-run --no-default-browser-check --disable-extensions about:blank > chromeB.log 2>&1 & CB=$!
trap "pkill -f scripts/preview-server.mjs 2>/dev/null; kill $CA $CB $SPID $(cat anvil.pid) 2>/dev/null; sleep 0.5; rm -rf '$PA' '$PB'" EXIT
for port in 9333 9334; do for i in $(seq 1 60); do curl -s -m 1 http://127.0.0.1:$port/json/version > /dev/null && break; sleep 0.25; done; done
for i in $(seq 1 40); do curl -s -m 1 -o /dev/null http://127.0.0.1:4174/app.html && break; sleep 0.25; done
node app6.mjs 9333 9334 http://127.0.0.1:4174/app.html
