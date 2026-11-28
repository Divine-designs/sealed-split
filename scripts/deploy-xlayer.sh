#!/usr/bin/env bash
# Put Sealed Split on X Layer: the settlement circuit and the deal-check circuits on a TapeOut
# processor, then the escrow, the settlement contract, the record contract and the swap contract.
#
# The same script is used for a rehearsal on a local fork and for the real chain. It never prints a
# key. It stops before sending anything unless CONFIRM=yes, and it can be run again after a failure:
# finished steps are remembered in the state file and skipped.
#
#   Rehearsal:  RPC=http://127.0.0.1:8545 UNLOCKED_FROM=0x... STATE=/tmp/x.state OUT=/tmp/x CONFIRM=yes scripts/deploy-xlayer.sh
#   Real chain: KEYSTORE=~/.sealed-split/keystore/deployer PASSWORD_FILE=~/.sealed-split/password CONFIRM=yes scripts/deploy-xlayer.sh
set -euo pipefail
export PATH="$HOME/.foundry-v1.8.3/bin:$PATH"
LAB="$(cd "$(dirname "$0")/.." && pwd)"
RPC="${RPC:-https://rpc.xlayer.tech}"
PUBLIC_RPC="${PUBLIC_RPC:-https://rpc.xlayer.tech}"          # written into the public deployment file
PROC="${PROCESSOR:-0xb00f10bb4b2f32c561bf90e205e543d0a2395971}"   # existing TapeOut processor "OKspace"
USDT="${USDT:-0x779Ded0c9e1022225f8E0630b35a9b54bE713736}"        # USD₮0 on X Layer
OUT="${OUT:-$LAB/deployments}"; STATE="${STATE:-$OUT/.xlayer-state}"
WITH_CHECKS="${WITH_CHECKS:-1}"                              # also tape out the deal-check circuits
BUILD="$LAB/build/settlement-out"
mkdir -p "$OUT"; touch "$STATE"; # shellcheck disable=SC1090
source "$STATE"

if [ -n "${UNLOCKED_FROM:-}" ]; then FROM="$UNLOCKED_FROM"; AUTH=(--from "$FROM" --unlocked)
else : "${KEYSTORE:?set KEYSTORE and PASSWORD_FILE, or UNLOCKED_FROM for a rehearsal}"; : "${PASSWORD_FILE:?set PASSWORD_FILE}"
  FROM="$(cast wallet address --keystore "$KEYSTORE" --password-file "$PASSWORD_FILE")"; AUTH=(--keystore "$KEYSTORE" --password-file "$PASSWORD_FILE"); fi
call() { cast call --rpc-url "$RPC" "$@"; }
num() { call "$@" | awk '{print $1}'; }
remember() { echo "$1=$2" >> "$STATE"; eval "$1=\"$2\""; }
bytecode() { python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))['bytecode']['object'])" "$1"; }
# send <label> <cast send arguments...>: prints one line, leaves the receipt in $RECEIPT
send() { local label="$1"; shift; RECEIPT="$(cast send "${AUTH[@]}" --rpc-url "$RPC" --json "$@")"
  [ "$(echo "$RECEIPT" | python3 -I -c "import json,sys; print(json.load(sys.stdin)['status'])")" = "0x1" ] || { echo "FAILED: $label" >&2; exit 1; }
  echo "  $label: $(echo "$RECEIPT" | python3 -I -c "import json,sys; r=json.load(sys.stdin); print(r['transactionHash'], 'gas', int(r['gasUsed'],16))")"; echo "$label $(echo "$RECEIPT" | python3 -I -c "import json,sys; r=json.load(sys.stdin); print(r['transactionHash'], int(r['gasUsed'],16), int(r['blockNumber'],16))")" >> "$OUT/transactions.txt"; }
created() { echo "$RECEIPT" | python3 -I -c "import json,sys; print(json.load(sys.stdin)['contractAddress'])"; }
# the id of the circuit NFT minted to us in the last receipt (ERC-721 Transfer from the zero address)
minted_id() { echo "$RECEIPT" | python3 -I -c "
import json,sys; r=json.load(sys.stdin); me=sys.argv[1].lower()[2:]; proc=sys.argv[2].lower()
t='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
ids=[int(l['topics'][3],16) for l in r['logs'] if l['address'].lower()==proc and len(l['topics'])==4 and l['topics'][0]==t and int(l['topics'][1],16)==0 and l['topics'][2].lower().endswith(me)]
assert len(ids)==1, ids; print(ids[0])" "$FROM" "$PROC"; }

echo "== Preflight"
[ "$(cast chain-id --rpc-url "$RPC")" = "196" ] || { echo "RPC is not X Layer (chain 196)"; exit 1; }
[ "$(cast code "$FROM" --rpc-url "$RPC")" = "0x" ] || { echo "The deploying address has code on X Layer. Use a fresh plain key."; exit 1; }
(cd "$LAB/contracts" && forge build --offline > /dev/null 2>&1)
SETTLE_HEX="$(tr -d '\n' < "$LAB/artifacts/claude-posted-price-4.tapnet.hex")"
DIGEST="$(node --input-type=module -e "import { circuitDigest } from '$LAB/src/packages.mjs'; console.log(circuitDigest({ nIn: 12, nOut: 5, netlist: Buffer.from(process.argv[1].slice(2), 'hex') }));" "$SETTLE_HEX")"
[ "$DIGEST" = "0xb9d4807555238350f210723743a43610101386354d9e755c368549b8b6bcb04b" ] || [ "$DIGEST" = "b9d4807555238350f210723743a43610101386354d9e755c368549b8b6bcb04b" ] || { echo "The settlement circuit file is not the reviewed one (digest $DIGEST)"; exit 1; }
[ $(( (${#SETTLE_HEX} - 2) / 14 )) = 39 ] || { echo "The settlement circuit file is not 39 gates"; exit 1; }
node --input-type=module -e "
import { templates, questionCircuit, netlistHex } from '$LAB/src/circuits.mjs';
import { writeFileSync } from 'node:fs';
const seen = new Map();
for (const t of templates) { const c = questionCircuit(t.question), hex = netlistHex(c); if (!seen.has(hex)) seen.set(hex, { ids: [], nIn: c.nIn, nOut: c.nOut, gates: c.gates, hex }); seen.get(hex).ids.push(t.id); }
writeFileSync('$OUT/check-circuits.json', JSON.stringify([...seen.values()].map(c => ({ name: c.ids.join('+'), nIn: c.nIn, nOut: c.nOut, gates: c.gates, hex: c.hex }))));"
T="$(call "$PROC" "transistors()(address)")"; MP="$(num "$T" "mintPrice()(uint256)")"; PF="$(num "$T" "protocolFee()(uint256)")"; TF="$(num "$PROC" "TAPEOUT_FEE()(uint256)")"
CHECKS="$(python3 -I -c "import json,sys; d=json.load(open(sys.argv[1])); print(len(d), sum(c['gates'] for c in d))" "$OUT/check-circuits.json")"; NCHECK="${CHECKS% *}"; GCHECK="${CHECKS#* }"
[ "$WITH_CHECKS" = "1" ] || { NCHECK=0; GCHECK=0; }
FEES=$(python3 -I -c "print((39+$GCHECK)*$MP + (1 + (1 if $NCHECK else 0))*$PF + (1+$NCHECK)*$TF)")
GASNEED=40000000
# On a later run, when every circuit is already taped out, only contracts are left: no TapeOut fees.
LAST="CHECK_ID_$((NCHECK > 0 ? NCHECK - 1 : 0))"
if [ -n "${SETTLE_ID:-}" ] && { [ "$NCHECK" = 0 ] || [ -n "${!LAST:-}" ]; }; then FEES=0; GASNEED=2500000; fi
BAL="$(cast balance "$FROM" --rpc-url "$RPC")"; GP="$(cast gas-price --rpc-url "$RPC")"
echo "  from $FROM | balance $(cast from-wei "$BAL") OKB | gas price $GP wei"
echo "  processor $PROC | per transistor $(cast from-wei "$MP") | per mint call $(cast from-wei "$PF") | per tape-out $(cast from-wei "$TF")"
echo "  circuits: settlement (39 gates)$([ "$NCHECK" = 0 ] || echo " and $NCHECK deal-check circuits ($GCHECK gates)")"
echo "  TapeOut fees still to pay: $(cast from-wei "$FEES") OKB, plus gas"
python3 -I -c "import sys; sys.exit(0 if $BAL >= $FEES + $GASNEED*$GP else 1)" || { echo "Balance is too low for the fees plus gas."; exit 1; }
[ "${CONFIRM:-}" = "yes" ] || { echo "Nothing sent. Run again with CONFIRM=yes to go ahead."; exit 0; }

echo "== Settlement circuit"
if [ -z "${SETTLE_ID:-}" ]; then
  [ -n "${MINTED_SETTLE:-}" ] || { send "mint 39 transistors" "$T" "mint(uint256,uint256)" 0 39 --value $((39*MP+PF)); remember MINTED_SETTLE 1; }
  send "tape out the settlement circuit" "$PROC" "tapeout(bytes,uint32,uint32)" "$SETTLE_HEX" 12 5 --value "$TF"; remember SETTLE_ID "$(minted_id)"
fi
[ "$(call "$PROC" "netlist(uint256)(bytes)" "$SETTLE_ID")" = "$SETTLE_HEX" ] || { echo "The circuit on chain differs from the file"; exit 1; }
echo "  circuit $SETTLE_ID: netlist on chain matches the file; info $(call "$PROC" "circuitInfo(uint256)(uint256,uint256,uint256,uint256)" "$SETTLE_ID" | awk '{printf "%s ", $1}')"

if [ "$NCHECK" != 0 ]; then
  echo "== Deal-check circuits"
  [ -n "${MINTED_CHECKS:-}" ] || { send "mint $GCHECK transistors" "$T" "mint(uint256,uint256)" 0 "$GCHECK" --value $((GCHECK*MP+PF)); remember MINTED_CHECKS 1; }
  for i in $(seq 0 $((NCHECK-1))); do
    read -r NAME NIN NOUT HEX < <(python3 -I -c "import json,sys; c=json.load(open(sys.argv[1]))[int(sys.argv[2])]; print(c['name'], c['nIn'], c['nOut'], c['hex'])" "$OUT/check-circuits.json" "$i")
    VAR="CHECK_ID_$i"
    if [ -z "${!VAR:-}" ]; then send "tape out the $NAME check" "$PROC" "tapeout(bytes,uint32,uint32)" "$HEX" "$NIN" "$NOUT" --value "$TF"; remember "$VAR" "$(minted_id)"; fi
    [ "$(call "$PROC" "netlist(uint256)(bytes)" "${!VAR}")" = "$HEX" ] || { echo "Check circuit $NAME differs on chain"; exit 1; }
    echo "  $NAME: circuit ${!VAR}, netlist on chain matches"
  done
fi

echo "== Contracts"
[ -n "${ESCROW_IMPL:-}" ] || { send "escrow implementation" --create "$(bytecode "$BUILD/ERC8183.sol/ERC8183.json")"; remember ESCROW_IMPL "$(created)"; }
[ -n "${ESCROW:-}" ] || { send "escrow" --create "$(bytecode "$BUILD/ERC1967Proxy.sol/ERC1967Proxy.json")$(cast abi-encode "c(address,bytes)" "$ESCROW_IMPL" "$(cast calldata "initialize(address,address)" "$FROM" "$FROM")" | cut -c3-)"; remember ESCROW "$(created)"; }
[ -n "${CONFIGURED:-}" ] || { send "allow USDT0" "$ESCROW" "setPaymentTokenAllowed(address,bool)" "$USDT" true
  send "platform fee 1%" "$ESCROW" "setPlatformFee(uint256,address)" 100 "$FROM"; send "judge fee 1%" "$ESCROW" "setEvaluatorFee(uint256)" 100; remember CONFIGURED 1; }
[ -n "${ADAPTER:-}" ] || { send "settlement contract" --create "$(bytecode "$BUILD/ConsentSettlement.sol/ConsentSettlement.json")$(cast abi-encode "c(address,address,address)" "$ESCROW" "$FROM" "$FROM" | cut -c3-)"; remember ADAPTER "$(created)"; }
[ -n "${RECORD:-}" ] || { send "record contract" --create "$(bytecode "$BUILD/DealRecord.sol/DealRecord.json")"; remember RECORD "$(created)"; remember RECORD2 "$RECORD"; }
# The record contract of 28 Nov refused a person's own signature when their account carries code
# (EIP-7702, which some wallets now set up). RECORD2 is its replacement; the old one stays on chain, unused.
[ -n "${RECORD2:-}" ] || { send "record contract, second version" --create "$(bytecode "$BUILD/DealRecord.sol/DealRecord.json")"; remember RECORD2 "$(created)"; }
[ -n "${SWAP:-}" ] || { send "swap contract" --create "$(bytecode "$BUILD/SealedSwap.sol/SealedSwap.json")"; remember SWAP "$(created)"; }

echo "== Result"
printf '{"version":1,"chainId":"196","rpcUrl":"%s","escrow":"%s","adapter":"%s","processor":"%s","circuitId":"%s","record":"%s","swap":"%s"}\n' "$PUBLIC_RPC" "$ESCROW" "$ADAPTER" "$PROC" "$SETTLE_ID" "$RECORD2" "$SWAP" > "$OUT/xlayer.json"
cat "$OUT/xlayer.json"
echo "  spent: $(python3 -I -c "print(f'{($BAL - $(cast balance "$FROM" --rpc-url "$RPC"))/1e18:.8f}')") OKB | total gas $(awk '{g+=$(NF-1)} END{print g}' "$OUT/transactions.txt")"
