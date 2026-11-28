#!/usr/bin/env bash
# Disposable local chain (31337) + Codex's local fixture deployment. Public anvil dev keys, local only.
set -u
export PATH=$HOME/.foundry-v1.8.3/bin:$PATH
anvil --port 8545 --block-time 1 --silent > anvil.log 2>&1 & echo $! > anvil.pid
for i in $(seq 1 40); do [ "$(cast chain-id --rpc-url http://127.0.0.1:8545 2>/dev/null)" = "31337" ] && break; sleep 0.25; done
export LOCAL_DEPLOYER_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
export LOCAL_BUYER=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
export LOCAL_PROVIDER=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
(cd "${LAB:-$(cd "$(dirname "$0")/../.." && pwd)}/contracts" && FOUNDRY_BROADCAST="$PWD/../../../../private/tmp/unused" FOUNDRY_BROADCAST="$OLDPWD/broadcast" forge script script/DeployLocal.s.sol:DeployLocal --offline --rpc-url http://127.0.0.1:8545 --broadcast) > deploy.log 2>&1
echo "deploy exit: $?"
