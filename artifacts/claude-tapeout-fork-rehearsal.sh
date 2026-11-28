#!/usr/bin/env bash
set -u
anvil --fork-url https://rpc.xlayer.tech --port 8547 --silent > anvil.log 2>&1 & APID=$!
trap "kill $APID 2>/dev/null" EXIT
L=http://127.0.0.1:8547
for i in $(seq 1 40); do [ "$(cast chain-id --rpc-url $L 2>/dev/null)" = "196" ] && break; sleep 0.5; done
export REH_KEY=0x$(python3 -I -c "import secrets; print(secrets.token_hex(32))")     # throwaway, never leaves this run
export REH_ADDR=$(cast wallet address --private-key $REH_KEY)
cast rpc anvil_setBalance $REH_ADDR 0xde0b6b3a7640000 --rpc-url $L > /dev/null       # 1 OKB, on the fork only
echo "fork block $(cast block-number --rpc-url $L); throwaway address code: '$(cast code $REH_ADDR --rpc-url $L)'"
python3 -I rehearse.py "$1" 2>&1 | tail -18
