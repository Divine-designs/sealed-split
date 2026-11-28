# Independent review of the token trade, 28 November 2026

A separate reviewer read `contracts/src/SealedSwap.sol`, `src/trade.mjs`, `browser/trade.*` and
`browser/link-run.mjs` before anything was deployed. It was told to find weak spots, not to confirm
the work. This is what it found and what was done. The fixes have not been re-read by the reviewer.

| # | Finding | Severity | What was done |
|---|---|---|---|
| 1 | The invited person saw only a token's name and a shortened address. The name comes from the token's own contract, so a worthless token called "USD₮0" at a look-alike address would have passed, and the page said the addresses were "read from the chain". | Blocked mainnet | Full addresses on the invitation and before signing. A token counts as known only if its address is on the page's own short list for X Layer; any other token gets a warning naming its address. Names with spaces, hidden or direction-changing characters, or a leading digit are refused. The false sentence is gone. |
| 2 | A signature stayed usable for 30 minutes with no way to withdraw it; after a second draw the first signed trade could still be run at the old price. | Fix before judges | "Cancel this trade" (the contract already had `cancel`). The time limit is 10 minutes. The page says, before and after signing, until when the other person can complete the trade alone. "Start another trade" refuses while a signature is still usable. Contract test added. |
| 3 | An account that carries code (EIP-7702, which some wallets set up) was refused by the contract although the page showed "Signed, checked". The record contract already on X Layer has the same flaw. | Fix before judges | Both contracts now accept a person's own key first and ask ERC-1271 only after. Tests for both. The record contract needs a second deployment; the first stays on chain unused. |
| 4 | The page did not check that the drawn price was one its own user ticked. | Fix before judges | Checked; a mismatch stops the flow. |
| 5 | After a dropped connection the page said "Nothing was learned". One side can see the result and then leave. | Fix before judges | The trade page says the other person may have seen the result and to count the attempt as used. |
| 6 | "Sent, waiting" could show when nothing was sent. | Minor | Set only after the wallet returns; the other side's note is accepted only once both signatures exist; it lapses after 90 seconds. |
| 7 | "Their wallet … connected" was shown with a tick although the address was only claimed. | Minor | "named by them" until their signature proves it. |
| 8 | The time limit used each computer's own clock; no "expired" state. | Minor | Time comes from the chain; an expired trade and a refused time limit are both stated. |
| 9 | Both people could send the swap at once, or one twice. | Minor | The button is disabled while a send is in flight; the page keeps checking and no longer asks for another press. |
| 10 | A malformed message could stall the page silently. | Minor | Type checks, one reader at a time, the screen always repaints. |
| 11 | Wording: pay-token shortcuts shown off X Layer, "USDT" for a token called USD₮0, "exactly" when an older larger allowance exists, no mention that the two browsers see each other's network address. | Minor | All four changed. Transactions now carry the chain id, and the wallet's account is re-checked before each approval, signature and send. |
| 12 | No test pinned the trade's fingerprint in both JavaScript and Solidity. | Minor | One fixed trade is hashed in both test suites and must give the same value. |

Not changed: tokens that take a fee on transfer or change balances on their own are refused by the
contract (nothing is lost; such tokens cannot be traded here). The swap contract's address comes
from the site's configuration, so whoever controls the site controls where approvals point. The
page logic itself (messages, repainting) is covered by the two-browser run, not by unit tests.

Sound, per the reviewer: tokens move only with both signatures over the full terms; no replay; a
third party cannot occupy, cancel or alter a trade; reentrancy; sides and amounts agree for both
roles; no wallet request without a click; no HTML injection; units for 0, 6, 18 and 36 decimals.

After the fixes: `npm test` 129 pass, `forge test --offline` 85 pass, the two-browser run
(`artifacts/claude-try-run/trade-run.mjs`) with a swap and a cancelled trade, and a swap of real
WOKB for real USD₮0 on a fork of X Layer (`artifacts/claude-try-run/real-tokens-on-fork.mjs`).
