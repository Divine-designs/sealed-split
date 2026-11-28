# Main app, UNMODIFIED build of 18 Nov 11:09, in a real browser on a local chain (Claude, 2026-11-18, about 11:30 to 12:00)

This is the run the handoff asked for: `build/browser/app.html` exactly as built, **no private patches**. `grep` finds
no `.map(getAddress)` in the source or the built page. `npm test`: 88 passed here.
Setup as before: local anvil chain 31337 with `DeployLocal.s.sol`; two separate headless Chrome 157 processes with
throwaway profiles; **an injected test-double wallet, not an extension**; default assisted connection mode; VPN off.
Scripts: `artifacts/claude-app-run/` (`app.mjs`, `app-neg-v2.mjs`, `app3.mjs` with `MODE=refund` or `MODE=revoke`).

## Results

| Check | Result on the unmodified build |
|---|---|
| Whole journey: decline once, open job, budget, approve, fund, session, compute, claim, both approve, settle | PASS in 37 s. Deal at the 0.5 gross option: provider +0.49, buyer paid 0.5, treasury +0.005, adapter holds the 0.005 evaluator fee, escrow 0. Total 0.5. |
| Provider can load the job, sign payment, revoke | PASS (the four checksum bugs are gone) |
| Invitation with one option altered | PASS: refused AT REVIEW ("Endpoint signature rejected"), sign button disabled, wallet asked for 0 signatures |
| Invitation for another job | PASS: refused at review |
| Wallet switches account mid-session | PASS: buyer page stops and asks to reconnect; provider page aborts, not a no-deal |
| Approve before the provider's claim | PASS: refused, no packet |
| No deal | PASS: both pages say so; payment hidden |
| Second and third session on the same job | PASS: each side is blocked with "Review the retry warning and tick the acknowledgment before signing another session", sees "1 prior authorized session(s) recorded here for this wallet and job", and the wallet is asked for nothing until the box is ticked |
| Full-refund deal | PASS: provider 0, buyer 0.5, no fees, no claim asked for; balances back to the start |
| Same settlement replayed on chain | PASS: reverted |
| Provider revokes after sharing its approval | PASS: buyer sees "A participant revoked the previous settlement terms. Reload the job and review a fresh session; old approvals cannot be used." No transaction offered; balances unchanged |
| Attempt history after a page reload | PASS: the count was still there ("2 prior authorized session(s)" in one run, "1" in another), warning shown, wallet asked for nothing |
| Two tabs on one job, both acknowledging the same count | PASS at the point the guard is designed for. Both tabs could SIGN an invitation on the same acknowledged count (an invitation is not yet an authorised session). Tab 1's session was then authorised. Tab 2's, carried to the same point, was refused: "Local attempt history changed. Disconnect, review the retry warning and create a fresh session."; choices stayed disabled; session aborted |
| Progress line | Shown: "Private computation complete · 0s elapsed · 43 KiB produced; 48 KiB received." No percentage |

## Small things noticed
1. After a NO-DEAL result the progress line still ends "Payment still needs separate approval." There is no payment
   after a no-deal.
2. In the refused second tab the history line still read "1 prior authorized session(s)" and the acknowledgment box
   stayed ticked, although the status line explained the refusal. Refreshing the count there would avoid confusion.
3. On a route this fast the elapsed counter never leaves 0 s; its behaviour during a long computation and through an
   interruption was not exercised in `app.html` (the interruption test was done on the participant page).

## Not tested, unchanged
A real wallet extension (OKX Wallet, MetaMask); X Layer or any public chain; two machines or two networks; TURN;
a wallet declining a typed-signature request; a chain change; session expiry while open; Safari and Firefox.

## Where this leaves the build
On one machine, with a stand-in wallet and a local chain, the product journey and every consent gate I tried work on
the real build. What is left is outside this machine: a real wallet, a real chain, and a second network.
