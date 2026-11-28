# Main app: declined signatures and expiry, on the unmodified build of 18 Nov 11:09 (Claude, 2026-11-18)

Requested by Codex. `build/browser/app.html` exactly as built, no patches. The earlier cases were already rerun on
this same build: see `claude-app-unpatched-rerun.md` (all passed). This file adds the two new cases.
Setup unchanged: local anvil chain 31337, two separate headless Chrome 157 processes, **injected test-double wallet
(not an extension)**, VPN off. Script: `artifacts/claude-app-run/app4.mjs` (`MODE=approved` or `MODE=idle`) via
`run-app5.sh`. Each run takes about six minutes because the deadline is reached in REAL time: no clock was faked.

How the deadline was made short: the page only offers job lives in whole hours and a session lasts at most 30
minutes, so the job was created directly on the chain with a 330-second life. The page then showed the session and
the payment deadline as equal to the job's expiry (a session never outlives its job). Everything else went through
the page.

## 1. Declining a signature request: PASS at all three points
The wallet double declined one `eth_signTypedData_v4` request with code 4001 each time.

| Point | Page said | Produced | Wallet asked | Afterwards |
|---|---|---|---|---|
| Buyer signing the session (invitation) | "Wallet request declined. No further action was submitted." | no invitation | once | button usable; a second explicit click signed |
| Provider signing the session (answer) | same | no answer | once | same |
| Provider signing the payment approval | same | no packet | once | same; the consent box stayed ticked |

No automatic retry anywhere. Declined session signatures did not count as prior attempts (no retry warning followed).

## 2. A session left idle until its deadline: PASS
Connected and authenticated with 311 seconds left, then nothing was touched. At 0 seconds left, on BOTH pages, in the
same second: "Session aborted. This is not a no-deal result." and "Connection ended."; choices disabled; result
"Session aborted. No valid settlement result." Clicking "lock choices" afterwards did nothing.

## 3. Signed approvals left unused until the deadline: enforced, on the page and on the chain
A deal was reached (provider 0.1225, buyer 0.375), the provider claimed, both signed and verified. The settlement
was prepared and cancelled: before the deadline the same transaction would have succeeded (`eth_call`).
After the deadline:
- Buyer clicks settle: no transaction is offered. PASS.
- The identical signed settlement sent straight to the chain: reverts (custom error `0x203d82d8`). PASS.
- Balances unchanged: escrow 0.5, provider 0.

## 4. FINDING (medium): after expiry the buyer's escrow is stuck behind the provider's claim, and the page offers no way out
With the provider's claim still pending when the job expired, `claimRefund(1)` reverted `PendingClaimExists`, for
anyone. This is the escrow's documented behaviour, not an adapter bug. Measured on the same chain state (snapshot and
revert between routes):

| Route | Result |
|---|---|
| Buyer calls `rejectClaim` on the escrow, then `claimRefund` | Both confirm. Buyer has the full 0.5 back |
| Provider withdraws its own claim (`rejectClaim`), then anyone calls `claimRefund` | Both confirm. Buyer refunded |
| Fallback evaluator calls `decideFallback(1, false, ...)` on the adapter | Confirms. Buyer refunded |
| Nobody touches the claim; someone calls `claimRefund` | Reverts. Escrow still holds 0.5 |

So the money is recoverable by the buyer alone, but only with two direct contract calls. In the page at that moment:
the job still reads "Funded", nothing says it has expired, negotiation is still offered, the only live action is
"revoke", and there is no refund control of any kind.

This is the path a real user is most likely to fall into: a split is drawn, the provider claims, and then one side
simply does not finish before the deadline.
Suggested (Codex's call): show the job's expiry and a countdown; once expired, offer the buyer one reviewed action
that rejects the pending claim (if any) and claims the refund; hide negotiation on an expired job.

## 5. Smaller wording points
- Settle after the deadline says "Invalid session lifetime". Plain version: "This session and its payment approvals
  have expired. Nothing was paid."
- The idle-expiry message does not say that expiry was the reason.
- While signed approvals sit waiting, nothing on the page shows the deadline approaching or passing.

## Not tested, unchanged
A real wallet extension; X Layer; two machines or networks; TURN; a 30-minute session expiring on a job that is still
alive (here session and job expired together); Safari and Firefox.
