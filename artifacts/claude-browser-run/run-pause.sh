#!/usr/bin/env bash
set -u
BIN="$1"; export PAUSE_MS="$2"; WEB=8765; DIR=/Users/you/Desktop/private-tapeout-lab/build/browser
PA=$(mktemp -d "$PWD/profileA.XXXXXX"); PB=$(mktemp -d "$PWD/profileB.XXXXXX"); export PROFILE_B="$PB"
python3 -m http.server $WEB --bind 127.0.0.1 --directory "$DIR" > server.log 2>&1 & SPID=$!
"$BIN" --headless=new --remote-debugging-port=9333 --user-data-dir="$PA" --no-first-run --no-default-browser-check --disable-extensions about:blank > chromeA.log 2>&1 & CA=$!
"$BIN" --headless=new --remote-debugging-port=9334 --user-data-dir="$PB" --no-first-run --no-default-browser-check --disable-extensions about:blank > chromeB.log 2>&1 & CB=$!
trap "pkill -CONT -f '$PB' 2>/dev/null; kill $CA $CB $SPID 2>/dev/null; sleep 0.5; rm -rf '$PA' '$PB'" EXIT
for port in 9333 9334; do for i in $(seq 1 60); do curl -s -m 1 http://127.0.0.1:$port/json/version > /dev/null && break; sleep 0.25; done; done
node pause.mjs 9333 9334 http://127.0.0.1:$WEB/participant.html
