# First real-browser run of the main app (`app.html`) on a local chain, and the disconnect test (Claude, 2026-11-18)

No source file was changed. Scripts: `artifacts/claude-app-run/` (app) and `artifacts/claude-browser-run/pause*.mjs`.

## Setup, exactly
- Chain: local anvil, chain id 31337, one block per second, with `contracts/script/DeployLocal.s.sol` broadcast to it
  (`chain.sh`). Buyer and provider are anvil's public dev accounts 1 and 2. Nothing touched a real chain.
- Browsers: two separate headless Chrome 157 processes with throwaway profiles; build served from 127.0.0.1.
- **Wallet: a test double, not a wallet extension.** A script injected as `window.ethereum` answers for one account and
  forwards signing and sending to anvil. It records every request the page makes and can decline one. So "what the page
  asks a wallet for" is tested; how OKX Wallet or MetaMask behave is not.
- VPN off. Connection mode left at the default (assisted, public STUN).

## 1. BUG, blocks the provider completely: `.map(getAddress)`
As built, the provider cannot load a job: "Connected wallet is not a party to this job". At that moment, inside the
page, the job's provider and the connected account are the same string
(`0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC`), yet the check is false.

Cause: `[a, b].map(getAddress)` passes the array index as a second argument, and viem's `getAddress(address, chainId)`
uses a second argument as an EIP-1191 chain id. Index 0 gives the normal checksum; **index 1 gives the chain-1
EIP-1191 checksum**, with different letter case:

    [client, provider].map(getAddress)        -> [..., 0x3c44CDdDb6a900fa2B585dD299E03d12fA4293Bc]
    [client, provider].map(a => getAddress(a)) -> [..., 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC]

The provider is second in every use, so it never matches. Four lines:

| Line | Effect |
|---|---|
| `browser/app.mjs:68` | Provider cannot load any job. Nothing after that is reachable for the provider. |
| `browser/wallet.mjs:43` | Provider's wallet refuses to sign a payment approval ("Unsupported wallet signature context"). |
| `src/job-client.mjs:114` | Provider cannot revoke approvals ("Only a job participant can revoke"). |
| `src/job-client.mjs:50` | The check that the fallback evaluator is independent of both parties never matches the provider, so a job whose fallback evaluator IS the provider passes it. (`normalizeSession` still rejects that case later.) |

Fix (Codex's call): `.map(a => getAddress(a))`, or compare with an explicit helper. Worth a lint rule against passing
`getAddress` directly to `map`. Tests missed it because the provider-at-index-1 path is not exercised with a real
checksummed provider in those four places.

Everything in section 2 ran on a PRIVATE COPY of the built page with those four expressions rewritten (40 characters).

## 2. With that fix: the whole journey works. One run, 38 seconds end to end.

| Step | Observed |
|---|---|
| Page load | The page made no wallet request before "Connect wallet" was clicked. |
| Deployment check and connect | Both pages checked the manifest against the chain and connected. |
| Declined prompt | Buyer declined the first prompt: "Wallet request declined. No further action was submitted." No retry, no job. The reviewed transaction stayed on screen; a second explicit confirm created the job. |
| Budget | Provider set 0.5 DEMO. |
| Funding | Two separate confirmations. After approval alone the escrow held 0 and negotiation was not offered. After funding it held 0.5. |
| Session | Both wallets signed; connected and authenticated. Menu 0 / 0.125 / 0.3 / 0.5 gross; the provider page showed the net amounts after fees. |
| Private computation | 1.3 s. Same result on both pages (both accepted the drawn split; each had ticked options 2 to 4). |
| Payout review | Identical on both pages: provider 0.294, buyer 0.2, platform fee 0.003, evaluator fee 0.003. |
| Approve before claim | Refused: "Provider claim required before payment approval". No packet. |
| Claim | Provider's claim confirmed. Claim alone moved nothing (escrow 0.5, provider 0). |
| Payment approvals | Both wallets signed; each page verified the other's. |
| Settlement | Buyer sent it; confirmed. |
| **Balances on chain** | Provider +0.294. Buyer 1.0 to 0.7 (paid 0.5, refunded 0.2). Treasury +0.003. Escrow 0. Adapter holds 0.003 (the evaluator fee, awaiting `sweepFees`, by design). Total 0.5. |
| Job state | "Rejected / closed", already paid gross 0.3 DEMO. |
| Wallet requests | Buyer: 5 transactions, 2 typed signatures. Provider: 2 transactions, 2 typed signatures. |

In the local fixture the deployer is treasury, fee recipient and fallback evaluator at once, so only one address shows
a fee balance.

## 3. Negative checks on the same patched copy
- **Invitation for another job number:** refused at review. PASS.
- **Wallet switches account mid-session:** buyer page: "Wallet account or network changed. Reconnect and reload the
  job before continuing."; choices disabled; locking anyway does nothing. Provider page then aborts ("This is not a
  no-deal result"). PASS.
- **Invitation with one payout option altered by one unit:** refused, but LATE. The review screen showed the altered
  amounts ("Provider receives 0.122501 DEMO more") with "Review the invitation menu and fees above before signing" and
  enabled the sign button. Only after the provider clicked it, and **after the wallet had been asked for one signature**,
  did the page say "Endpoint signature rejected". No answer left the page. Finding (low to medium): the buyer's
  signature should be verified at review, before the terms are presented as the buyer's and before any wallet prompt.
- Small: a refused review leaves the previously reviewed invitation active and the sign button enabled.

## 4. Disconnect recovery in a real browser (participant page, fixed build, VPN off): PASS
One browser's processes were frozen with SIGSTOP after authentication, then resumed.

| Freeze | Other side | Outcome |
|---|---|---|
| 8 s | ICE disconnected at about 6 s, reconnected at about 8 s | Session survived; both pages then reported the same deal |
| 13 s | Disconnected at about 6 s, reconnected at about 13 s (7 s inside the 10 s grace) | Session survived; same deal on both |
| 28 s | Disconnected at about 6 s; aborted at 16.1 s, exactly 10 s later | "Aborted — this is not a no match result" |

After the 28 s freeze the resumed page showed a usable session for about 15 more seconds before it too aborted. Both
sides ended aborted; neither ever showed a result.

## Not tested
A real wallet extension; `app.html` on X Layer or any public chain; the full-refund draw (no claim needed) and a
no-deal draw in `app.html`; revocation; replaying a settlement from the page; chain change; two machines; TURN.
