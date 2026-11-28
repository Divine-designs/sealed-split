# Run sheet: put the circuit on X Layer mainnet (Claude, 2026-11-17)

Status: READY TO REVIEW, NOT APPROVED. Nothing here has been run on mainnet. Each step that sends a transaction needs
the owner's explicit go at that moment. Codex owns the scripted version; this sheet is the checklist and the numbers.

## What it does
Registers the 39-gate posted-price circuit (`artifacts/claude-posted-price-4.tapnet.hex`, digest `b9d48075...b04b`,
12 inputs, 5 outputs) as a TapeOut circuit on X Layer. That gives the two things the hackathon asks circuit projects
for: a processor address and a circuit id.

## Decisions behind it
- **Processor: the existing one at `0xb00f10bb4b2f32c561bf90e205e543d0a2395971` ("OKspace").** It is the only route
  that passed a full fork rehearsal. The event FAQ allows existing processors.
- **Not our own processor.** `createCPU` still exists (selector `0x47f9b5fd`) but is no longer payable: it pulls
  10,000,000 units of an ERC-20 token from the caller (`ERC20InsufficientAllowance(factory, 0, 10000000)` on a
  read-only call against mainnet state). My earlier empty reverts came from attaching OKB to a non-payable function,
  so the interface did not change in the way I suspected. Which token it is was not identified (the lookups timed out).
- **Not processor #0 "OnlyTestXLayer"**: minting reverts "supply cap". **Not processor #1 "My4004"**: 0.00066 OKB per
  transistor, about 0.026 OKB for 39.

## Cost (measured on a fork, block 76,169,786)
| | OKB |
|---|---|
| Mint 39 NAND: 39 x 0.000001 + protocol fee 0.00066 | 0.000699 |
| Tape-out fee | 0.0013 |
| Gas for both (432,896 gas at 0.02 gwei) | 0.0000087 |
| **Total** | **0.00200766** |
Fund the wallet with 0.005 OKB. Re-read the three fees on the day; they are contract values and can change.

## Before sending anything
1. Wallet: a NEW plain key made for this project. Not the standard test key (it carries an EIP-7702 delegation on X
   Layer and cannot receive transistors) and not a smart wallet. `cast code <address>` must print `0x`.
2. Rehearse once more on a fresh fork with that exact address funded on the fork only:
   `bash claude-tapeout-fork-rehearsal.sh claude-posted-price-4.tapnet.hex`
   Expect: circuitInfo (12, 5, 0, 39), owner is us, 0 mismatches on 4,096 inputs.
3. Confirm the file is unchanged: Codex's `circuitDigest` of it must be
   `0xb9d4807555238350f210723743a43610101386354d9e755c368549b8b6bcb04b`.
4. Read live: `mintPrice()` and `protocolFee()` on the processor's `transistors()`, `TAPEOUT_FEE()` on the processor,
   and the wallet balance. Stop if the total differs from the table by more than a few percent.

## The two transactions (owner's go required for each)
1. `transistors.mint(0, 39)` with value `39 * mintPrice + protocolFee`.
   Check after: `balanceOf(wallet, 0)` is 39.
2. `processor.tapeout(<netlist bytes>, 12, 5)` with value `TAPEOUT_FEE`.
   Check after: read the new id from `nextId()`; `ownerOf(id)` is the wallet; `circuitInfo(id)` is (12, 5, 0, 39);
   `netlist(id)` equals the file byte for byte.

## After
- Run the 4,096-input comparison against mainnet `eval` (read-only) and save the result.
- Record processor address, circuit id, both transaction hashes and the block in `HANDOFF.md`, copied from the
  explorer, never typed from memory.
- The client then pins (processor, circuit id) and compares `netlist(id)` with its bundled copy before every session.

## If something goes wrong
- Mint reverts `ERC1155InvalidReceiver`: the wallet has code. Use a plain key.
- Mint reverts "supply cap": that processor's transistors are sold out. Stop and pick another processor, rehearse first.
- Tape-out reverts with a netlist reason: stop; the file differs from the rehearsed one.
- A failed transaction costs only its gas. Nothing here can lose more than the amounts in the table.
