#!/usr/bin/env bash
set -u
export PATH=$HOME/.foundry-v1.8.3/bin:$PATH
BIN="$1"; WEB=8765; DIR=${SERVE_DIR:-/Users/you/Desktop/private-tapeout-lab/build/browser}
bash chain.sh > /dev/null || { echo "chain setup failed"; exit 1; }
PA=$(mktemp -d "$PWD/profileA.XXXXXX"); PB=$(mktemp -d "$PWD/profileB.XXXXXX")
python3 -m http.server $WEB --bind 127.0.0.1 --directory "$DIR" > server.log 2>&1 & SPID=$!
"$BIN" --headless=new --remote-debugging-port=9333 --user-data-dir="$PA" --no-first-run --no-default-browser-check --disable-extensions about:blank > chromeA.log 2>&1 & CA=$!
"$BIN" --headless=new --remote-debugging-port=9334 --user-data-dir="$PB" --no-first-run --no-default-browser-check --disable-extensions about:blank > chromeB.log 2>&1 & CB=$!
trap "kill $CA $CB $SPID $(cat anvil.pid) 2>/dev/null; sleep 0.5; rm -rf '$PA' '$PB'" EXIT
for port in 9333 9334; do for i in $(seq 1 60); do curl -s -m 1 http://127.0.0.1:$port/json/version > /dev/null && break; sleep 0.25; done; done
node app-neg.mjs 9333 9334 http://127.0.0.1:$WEB/app.html
