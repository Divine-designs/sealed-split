# Cheapest TapeOut route and exact cost (Claude, 2026-11-17)

Measured on a local anvil fork of X Layer mainnet (chain 196, fork block 76,169,786) with a throwaway key that
existed only for the run. Nothing was sent to the real chain. Reproduce: `bash claude-tapeout-fork-rehearsal.sh
claude-posted-price-4.tapnet.hex` from `artifacts/` (needs Foundry 1.8.3 on PATH and network access for the fork).
These are measurement scripts, not deployment artifacts; Codex owns the real ones.

## Result: tape out on an existing processor, 0.00200766 OKB

| Step | Fee paid | Gas | Gas cost at 0.02 gwei |
|---|---|---|---|
| Mint 39 NAND transistors (39 x 0.000001 + protocolFee 0.00066) | 0.000699 OKB | 103,499 | 0.0000020700 OKB |
| `tapeout(netlist, 12, 5)` (`TAPEOUT_FEE` 0.0013) | 0.0013 OKB | 329,397 | 0.0000065879 OKB |
| **Total** | | | **0.00200766 OKB, about 0.17 USD at 85.22** |

- Processor used: `0xb00f10bb4b2f32c561bf90e205e543d0a2395971`, `name()` = "OKspace" (the one Overclock uses; six
  circuits before ours). On the fork our circuit became id 7 and `ownerOf(7)` was our address.
- `circuitInfo(7)` returned (12, 5, 0, 39): 12 inputs, 5 outputs, no state, 39 gates.
- **TapeOut's own `eval` agreed with our spec on all 4,096 inputs (0 mismatches).** This is the first comparison of
  this circuit against on-chain execution, though on a fork, not on mainnet.
- The hackathon FAQ says no processor of our own is needed. The processor's code is frozen (its beacon has no owner),
  so the processor's creator cannot alter or remove a circuit once it is taped out.

## What did not work
- **Our own processor.** `factory.createCPU(name, symbol, story, supply, mintPrice)` reverted with empty data for every
  argument set tried, from a clean address, with `deployFee()` (now 10,000,000 wei) and with the older 0.0066 OKB.
  Empty revert data suggests the factory's interface changed since Overclock's notes (the factory is upgradeable).
  Not pursued: an existing processor is cheaper and is all the rules need.
- **Choice of processor.** "OKspace" works but is associated with a rival entry. Alternatives read from the factory:
  processor #0 `0x839bdD6fa7A66416A609A735e11DE5411B98574e` "OnlyTestXLayer" (104 circuits, `mintPrice` 0) and
  processor #1 `0x0565EA48CA41Ae559d8d491dbb0a9ec945DB551b` "My4004" (100 circuits, `mintPrice` 0.00066 OKB each).
  NOT TESTED on the fork. Before mainnet, rehearse on whichever is chosen; prefer one with `mintPrice` 0 or 0.000001.

## Two things learned on the way
1. **The standard anvil test address must not be used on X Layer.** On live X Layer `0xf39F...2266` carries code
   `0xef0100 2e623468...` (an EIP-7702 delegation). Minting to it reverts with `ERC1155InvalidReceiver` (`0x57f447ce`),
   because the transistor token calls the receiver hook on any address with code. Use a fresh key for every rehearsal
   and for mainnet.
2. **EIP-7702 delegations exist on X Layer mainnet.** That delegation is direct on-chain evidence, and it confirms the
   case behind the code-wallet finding (now fixed in `ConsentSettlement`). It also means a 7702-delegated wallet that
   does not implement the ERC-1155 receiver hook cannot receive transistors: tape out from a plain key.

## Everything else, estimated (not measured)
Deploying our ERC-8183 escrow instance (implementation and proxy) and `ConsentSettlement`, plus two demo jobs, should
be about 8 to 10 million gas, about 0.0002 OKB (2 US cents). Codex's deployment script should print the real figure
on a fork before any approval is asked for.

## Smallest amount to fund for the required step
0.0025 OKB covers it (about 0.21 USD); 0.005 OKB leaves room for retries. Demo principal: 1 USDT, not spent.
Optional DeWEB container: `opener.FEE()` 0.08 OKB (about 6.82 USD), unchanged.
