# Independent review before mainnet, and what was done (Claude, 2026-11-28)

A separate reviewer with no part in writing the code read everything added on 28 November (the deal check page, the
question circuits, the record contract and its client, the landing wallet button) at commit `2878263`. It was told to
find weak spots, not to confirm the work. It reported 15 findings. Two would have been permanent on mainnet.

| # | Finding | Severity given | What was done |
|---|---|---|---|
| 1 | The link failed if the second person took over 90 seconds: the connection timer started when the link was made | Blocks mainnet | Fixed. The link now carries only the terms; connection details are exchanged when the second person clicks, so they are seconds old. Driven with a 130-second wait: completes. |
| 2 | Anyone who learned a fingerprint could record it first under their own wallets and lock the real pair out for good | Blocks mainnet | Fixed in the contract. A record is keyed by the fingerprint together with the ordered pair. Test: another pair recording the same fingerprint neither blocks nor replaces the real pair. |
| 3 | The page said "Signed" for any text the other side sent and "Recorded" for any pair | Fix before judges | Fixed. A signature is checked against the other wallet when it arrives; "Recorded" is looked up under exactly this pair. |
| 4 | A signer who closed the page had no file, while the other could record a week later | Fix before judges | Fixed. The record file is offered the moment you sign. Signatures carry a deadline one hour ahead and the contract refuses them after it. |
| 5 | "A no stays hidden" was backwards | Fix before judges | Reworded: if you say yes and they say no, they never learn you said yes. |
| 6 | "1,5" was read as 15 | Fix before judges | Fixed. Only digits, or digits grouped in threes, are accepted; anything else is refused with a reason. |
| 7 | The second person signed terms whose rule they were never shown | Fix before judges | Each term's rule is now printed in words chosen by the page; the join page also shows what the other side was asked; the other wallet's short address is shown before signing. |
| 8 | The wallet's network was checked once | Fix before judges | Re-read before signing and before sending; the page offers to switch and to add X Layer. The settlement app's Connect does the same. |
| 9 | The message service held 64 invitations, never freed used ones, and behind a proxy everyone shares one rate limit | Fix before judges | Partly. Capacity raised to 256. Rooms are still freed only on expiry, and the shared limit still needs per-visitor limiting at the proxy when we host. |
| 10 | Control messages: unbounded queue, repeated polling that greyed out the page, two different record files if both pressed send, a network error reported as a bad signature, no notice when the other person left | Minor | Fixed: queue capped at 16, one poll outside the busy state, the file no longer carries a transaction hash so both files are identical, network errors are named, a notice appears when the other page closes. Not changed: connection details are gathered for at most five seconds with no later updates. |
| 11 | A record file with the wrong number of answer bits was accepted by the checker; hidden direction-changing characters were allowed in terms | Minor | Fixed: the answer length must match the circuit; those characters are refused. Whitespace-only edits to a file still check out, since they do not change its meaning. |
| 12 | Wording claimed more than the code supports ("the answer and nothing else", "never touches a wallet", "any circuit") | Fix before judges | Reworded in the README and on the page. New stated limits: each side sees the other's network address; one side can see the answer and leave; extreme inputs can probe one term; circuit size limits. |
| 13 | The build step could corrupt a page when a dependency contained `$&`, and had already altered one error message in the app | Minor | Fixed: the replacement is a function. The built pages contain no stray placeholder. |
| 14 | The app's confirmation for approve and fund showed no amount | Minor | The job price is now in both. Left as is: the price confirmation reads the form field, and "paid elsewhere" is inferred from amounts. |
| 15 | No test for a contract wallet; long signatures dropped; no content security policy | Minor | Contract-wallet test added to the contract. The page supports ordinary wallets only and says so. No content security policy yet. |

The reviewer also confirmed: private answers go only into the engine, never into the link, a message, the record file,
a URL or a log; nothing typed by one person is rendered as HTML on the other's page; the circuit builder agreed with
the plain rule on 30,784 cases; signatures cannot be replayed on another contract, chain or pair.

## Found while fixing
- **VPN.** With a VPN adding 0.3 to 1 second per round trip, a deal check took 25 to 75 seconds instead of about two,
  and the settlement draw hit its two-minute limit and stopped. The limit is now three minutes (the most the existing
  code allows) and both pages say slow links take longer. This is a property of the method: it needs roughly 100 to 240
  round trips.
- **Background tabs.** Browsers slow the timers of a tab that is not in front. The page that waits for the reply now
  times its waiting from a worker. Not separately measured, because the VPN was on during that run.

## After the fixes
121 automated tests and 70 contract tests pass. With the VPN off: the settlement journey settles in 52 seconds, a
two-browser deal check completes about 2.5 seconds after the second click, and the sign-and-record flow passes with
eight altered-record cases rejected. The deployment was rehearsed again on a fork with the corrected contract.

## Still open
- Never run with a real wallet extension, between two networks, or on mainnet.
- No relay for the direct connection, and no later updates to connection details.
- The message service limits above; no content security policy.
- Wallets with an EIP-7702 delegation have not been tried with the record contract.
- The fixes were reviewed by their author only. The reviewer has not seen them.
