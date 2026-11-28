#!/usr/bin/env bash
# Rehearsal ONLY: a local anvil fork of live X Layer (chain 196). Fresh throwaway keys held by anvil. Nothing is sent to the real chain.
set -u
export PATH=$HOME/.foundry-v1.8.3/bin:$PATH
RPC=http://127.0.0.1:8545; LAB=/Users/you/Desktop/private-tapeout-lab; OUT=$LAB/build/settlement-out
PROC=0xb00f10bb4b2f32c561bf90e205e543d0a2395971; USDT=0x779Ded0c9e1022225f8E0630b35a9b54bE713736
MNEMONIC=$(cast wallet new-mnemonic --words 12 2>/dev/null | awk '/Phrase:/{getline; print}')
[ -z "$MNEMONIC" ] && { echo "could not make a mnemonic"; exit 1; }
anvil --fork-url https://rpc.xlayer.tech --port 8545 --block-time 1 --mnemonic "$MNEMONIC" --silent > anvil.log 2>&1 & echo $! > anvil.pid
for i in $(seq 1 60); do [ "$(cast chain-id --rpc-url $RPC 2>/dev/null)" = "196" ] && break; sleep 0.5; done
[ "$(cast chain-id --rpc-url $RPC 2>/dev/null)" = "196" ] || { echo "fork did not start"; exit 1; }
A=($(cast rpc eth_accounts --rpc-url $RPC | tr -d '[]"' | tr ',' ' ')); DEP=${A[0]}; BUY=${A[1]}; PRO=${A[2]}
echo "fork block: $(cast block-number --rpc-url $RPC) | code at our three throwaway addresses: '$(cast code $DEP --rpc-url $RPC)' '$(cast code $BUY --rpc-url $RPC)' '$(cast code $PRO --rpc-url $RPC)'"
GAS=0; tx(){ local out; out=$(cast send --from $DEP --unlocked --rpc-url $RPC --json "$@" 2>&1) || { echo "TX FAILED ($(echo "$1 $2" | cut -c1-60)): $(echo "$out" | tr '\n' ' ' | sed -E 's/0x[0-9a-fA-F]{200,}/<long hex>/g' | tail -c 400)" >&2; return 1; }; local g; g=$(echo "$out" | python3 -I -c "import json,sys; r=json.load(sys.stdin); print(int(r['gasUsed'],16), r.get('contractAddress') or '')"); GAS=$((GAS + ${g%% *})); LASTGAS=${g%% *}; LASTADDR=${g#* }; }
bc(){ python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))['bytecode']['object'])" "$1"; }
# 1. the circuit, on TapeOut's real processor
T=$(cast call $PROC "transistors()(address)" --rpc-url $RPC); MP=$(cast call $T "mintPrice()(uint256)" --rpc-url $RPC | awk '{print $1}'); PF=$(cast call $T "protocolFee()(uint256)" --rpc-url $RPC | awk '{print $1}'); TF=$(cast call $PROC "TAPEOUT_FEE()(uint256)" --rpc-url $RPC | awk '{print $1}')
tx $T "mint(uint256,uint256)" 0 39 --value $((39*MP+PF)) || exit 1; G_MINT=$LASTGAS
tx $PROC "tapeout(bytes,uint32,uint32)" "$(cat $LAB/artifacts/claude-posted-price-4.tapnet.hex)" 12 5 --value $TF || exit 1; G_TAPE=$LASTGAS
CID=$(cast call $PROC "nextId()(uint256)" --rpc-url $RPC | awk '{print $1}')
echo "circuit id $CID on processor $PROC | fees paid: $(cast from-wei $((39*MP+PF+TF))) OKB | gas: mint $G_MINT, tape-out $G_TAPE"
# 2. the escrow instance and the adapter, from the lab's already compiled artifacts
tx --create $(bc $OUT/ERC8183.sol/ERC8183.json) || exit 1; IMPL=$LASTADDR; G_IMPL=$LASTGAS
INIT=$(cast calldata "initialize(address,address)" $DEP $DEP)
tx --create $(bc $OUT/ERC1967Proxy.sol/ERC1967Proxy.json)$(cast abi-encode "c(address,bytes)" $IMPL $INIT | cut -c3-) || exit 1; CORE=$LASTADDR; G_PROXY=$LASTGAS
tx $CORE "setPaymentTokenAllowed(address,bool)" $USDT true || exit 1; G_CFG=$LASTGAS
tx $CORE "setPlatformFee(uint256,address)" 100 $DEP || exit 1; G_CFG=$((G_CFG+LASTGAS)); tx $CORE "setEvaluatorFee(uint256)" 100 || exit 1; G_CFG=$((G_CFG+LASTGAS))
tx --create $(bc $OUT/ConsentSettlement.sol/ConsentSettlement.json)$(cast abi-encode "c(address,address,address)" $CORE $DEP $DEP | cut -c3-) || exit 1; ADAPTER=$LASTADDR; G_ADAPTER=$LASTGAS
GP=$(cast gas-price --rpc-url https://rpc.xlayer.tech)
echo "escrow $CORE | adapter $ADAPTER | gas: implementation $G_IMPL, proxy $G_PROXY, configuration $G_CFG, adapter $G_ADAPTER"
echo "TOTAL gas for circuit + contracts: $GAS = $(python3 -I -c "print(f'{$GAS*$GP/1e18:.8f}')") OKB at the live gas price ($GP wei)"
# 3. real USDT for the buyer, on the fork only
cast rpc anvil_dealERC20 $BUY $USDT 0x1e8480 --rpc-url $RPC > /dev/null 2>&1
echo "buyer USDT on the fork: $(cast call $USDT "balanceOf(address)(uint256)" $BUY --rpc-url $RPC | awk '{print $1}') (2000000 = 2.0) | symbol $(cast call $USDT "symbol()(string)" --rpc-url $RPC)"
printf '{"adapter":"%s","chainId":"196","circuitId":"%s","escrow":"%s","processor":"%s","rpcUrl":"http://127.0.0.1:8545","version":1}\n' $ADAPTER $CID $CORE $PROC > fork-deployment.json
printf '{"buyer":"%s","provider":"%s","deployer":"%s","token":"%s"}\n' $BUY $PRO $DEP $USDT > fork-env.json
