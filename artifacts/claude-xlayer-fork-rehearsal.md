# The unmodified app against a fork of live X Layer (Claude, 2026-11-18, about 13:10 to 13:50)

Purpose: a free rehearsal of mainnet day. Nothing was sent to the real chain; no real key or fund was used.
Scripts: `artifacts/claude-fork-run/` (`fork.sh` sets the fork up, `run-fork.sh` runs everything, `app6.mjs` drives
the browsers). These are rehearsal scripts, not deployment artifacts.

## Setup, exactly
- `anvil --fork-url https://rpc.xlayer.tech`, chain id 196, one block per second, fork block 76,235,472, started with a
  freshly generated mnemonic so every account is new (checked: no code at any of them on X Layer; the usual anvil
  default accounts are unsafe there).
- On the fork: the 39-gate circuit taped out on TapeOut's REAL processor
  `0xb00f10bb4b2f32c561bf90e205e543d0a2395971`; the escrow (implementation and proxy) and `ConsentSettlement` deployed
  from this repository's already compiled artifacts (`build/settlement-out`); payment token the REAL USD₮0 contract
  `0x779Ded0c9e1022225f8E0630b35a9b54bE713736`, with 2.0 given to the buyer by `anvil_dealERC20`; fees set to 1% + 1%.
- The app: `build/browser/app.html` as built (13:01), served by `scripts/preview-server.mjs` with a chain-196
  manifest; two separate headless Chrome 157 processes; **test-double wallet, not an extension**; VPN off.

## 1. Deployment on the fork: measured cost
| Step | Fee | Gas |
|---|---|---|
| Mint 39 NAND transistors | 0.000699 OKB | 103,499 |
| Tape out the circuit (became circuit 7, owned by us) | 0.0013 OKB | 329,397 |
| Escrow implementation | | 4,403,564 |
| Escrow proxy (initialised) | | 282,069 |
| Allow the token, set two fees | | 164,415 |
| `ConsentSettlement` | | 1,514,330 |
| **Total** | **0.001999 OKB** | **6,797,274 gas = 0.000136 OKB at 0.02 gwei** |

So circuit plus contracts come to about 0.00214 OKB (about 0.18 USD at 85.22). This replaces my earlier estimate.

## 2. The journey: PASS, end to end, on real X Layer state
- The app's deployment and circuit checks passed against TapeOut's real processor: `circuitInfo(7)` and `netlist(7)`
  matched the bundled circuit's digest. This is the first time the app has read a real TapeOut contract.
- Job opened, budget 0.5 set, approval then funding in two confirmations (escrow 0 after approval alone, 0.5 after).
- One invitation link; provider verified buyer and job with zero wallet prompts; answer and both approvals delivered
  automatically; settle locked until each side verified.
- Settlement confirmed: provider +0.49 USD₮0, buyer −0.5, treasury +0.005, adapter holds 0.005, escrow 0.
- The real USD₮0 contract accepted `approve`, `transferFrom` and `transfer` in every step.

## 3. Two things to fix before mainnet
1. **The real token's name is shown as "TOKEN".** Every amount read "0.49 TOKEN". `tokenMetadata` in
   `src/job-client.mjs` only accepts symbols matching `[A-Za-z0-9._-]{1,20}`, and X Layer's main dollar token is
   "USD₮0", with a non-ASCII letter. A user approving a payment should see what they are paying in. Suggest an
   allowlist entry mapping that address to "USDT0", or accepting the symbol with the special letter transliterated,
   and always showing the token's address next to it.
2. **It was slow: 285 s for the journey against 34 s on the local chain.** Most of that is the fork fetching state
   from the public RPC on first use, which mainnet will not have in the same form. But the app does make many reads
   per step (a full deployment and job snapshot before each action), and a real public RPC from a 160 to 200 ms
   connection will be slower than loopback. NOT measured against the live RPC. Measure on mainnet day before quoting
   a duration, and consider showing which check is running.

## 4. Not covered by this rehearsal
A real wallet extension; the live RPC's own latency and rate limits; real fees paid from a real key; the public
hosting of the app and its mailbox service; two networks. Fork behaviour is not proof of mainnet behaviour for
anything that depends on the live sequencer.
