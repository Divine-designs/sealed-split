#!/usr/bin/env bash
set -u
BIN="$1"; PORT=9333; WEB=8765; DIR=/Users/you/Desktop/private-tapeout-lab/build/browser
PROFILE=$(mktemp -d "$PWD/profile.XXXXXX")
python3 -m http.server $WEB --bind 127.0.0.1 --directory "$DIR" > server.log 2>&1 & SPID=$!
"$BIN" --headless=new --remote-debugging-port=$PORT --user-data-dir="$PROFILE" --no-first-run --no-default-browser-check --disable-extensions about:blank > chrome.log 2>&1 & CPID=$!
trap "kill $CPID $SPID 2>/dev/null; sleep 0.5; rm -rf '$PROFILE'" EXIT
for i in $(seq 1 60); do curl -s -m 1 http://127.0.0.1:$PORT/json/version > /dev/null && break; sleep 0.25; done
node engine.mjs $PORT http://127.0.0.1:$WEB/index.html
