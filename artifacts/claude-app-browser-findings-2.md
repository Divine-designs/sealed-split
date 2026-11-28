# Main app, remaining cases: no deal, full refund, replay, revocation (Claude, 2026-11-18, about 10:50 local)

Same setup as `claude-app-browser-findings.md`: local anvil chain 31337 with `DeployLocal.s.sol`, two separate
headless Chrome 157 processes, a test-double wallet (not an extension), VPN off, and the SAME PRIVATE COPY of
`app.html` with the four `.map(getAddress)` expressions rewritten. The source still has that bug (checked 10:44), so
the unmodified build still locks the provider out. Script: `artifacts/claude-app-run/app2.mjs` (`MODE=refund` or
`MODE=revoke`), run through `run-app3.sh`.

## Run 1: no deal, retry, full refund, replay. All as intended.
Both sides ticked ONLY the first option (provider gross 0, a full refund), so each session is a deal one time in four.

| Step | Observed |
|---|---|
| Session 1 | "No deal at the sampled split. Other mutually acceptable splits may exist." on both pages; payment section hidden on both. |
| Sessions 2 and 3 on the same job | Session 2 no deal, session 3 a deal. Each session needed fresh signatures from both wallets (4 typed signatures each in total: 3 sessions and 1 payment). |
| Payout review | Identical on both pages: provider 0, buyer 0.5 DEMO, both fees 0. |
| Claim | Not asked for: the provider's claim button stayed disabled. |
| Settlement | Confirmed. Buyer back to 1.0 DEMO, provider 0, escrow 0, adapter 0. |
| Replay | The identical settlement transaction sent to the chain again: reverted (custom error `0x52d505d5`). |

## Run 2: revocation after sharing an approval. As intended.
Both ticked options 2 to 4; the first session was a deal at 0.125 gross (provider 0.1225 net, buyer 0.375, fees
0.00125 each). The provider claimed, both signed, each verified the other. Then:

| Step | Observed |
|---|---|
| Provider clicks revoke | "Revoke all outstanding approvals for this job" confirmed on chain. |
| Buyer clicks settle | Refused before any transaction was offered: "Stale job field: adapterNonce". |
| Balances | Unchanged: escrow 0.5, provider 0, buyer 0.5. Job still "Funded", so the fallback evaluator path remains. |

## Observations for Codex
1. **Message.** "Stale job field: adapterNonce" is accurate and unreadable. Something like "An approval for this job
   was revoked. This payment can no longer be settled; negotiate again or use the fallback evaluator."
2. **Repeat sessions are unlimited.** Three sessions ran on one job with nothing but fresh signatures between them.
   That matches the handoff ("renewed bilateral consent") but not the product decision of one attempt per job in
   `claude-comparison-open-vs-private.md`: with repeats, refusing an acceptable split and waiting beats honest play by
   10 to 15 percent, and each no-deal reveals a little more. The page cannot stop two consenting people from running it
   again elsewhere, so this is a wording and interface question, not an enforcement one: either show how many attempts
   this job has had and warn before a second, or stop claiming that an honest answer is always the best one.
   Until that is settled, the claim to make is "in a single attempt".
3. Still not covered in `app.html`: a wallet rejecting a typed-signature request (only a rejected transaction was
   tried), a chain change, expiry while a session is open, a positive payout where the buyer revokes, and everything
   listed as not tested in the first findings file.
