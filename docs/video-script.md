# Demo video script

Limit: 3 minutes. This script runs about 2:50. The voice-over is about 340 words, which is unhurried at that length.
One story, two people, told in order: [README › The story](../README.md#the-story).

**The one idea a judge should remember:** TapeOut circuits can now keep secrets, and here is a use for it that
anyone understands in ten seconds.

## Before recording

Nothing below is optional if the line "everything you saw is live on X Layer mainnet" stays in.

- [ ] A job funded, settled and paid on **mainnet** with two real wallets (two browser profiles, OKX Wallet in each).
- [ ] A token trade on **mainnet** with the same two wallets.
- [ ] The site at a public address, so the address bar does not say `127.0.0.1`.
- [ ] VPN off on the recording machine (a VPN makes the private run 20 to 50 times slower).
- [ ] The story's amounts are 2,500 USDT. Record the chain parts at one ten-thousandth scale (0.25 USD₮0, splits
      0.10 / 0.15 / 0.20 / 0.25) and keep the caption **"Mainnet, at 1/10,000 scale"** on screen for those shots.
- [ ] The settlement draw gives a deal about half the time with these ticks. Record until it hits; do not fake it.
      A missed draw is honest footage too, and one second of it can be shown.

## Shots

| Time | On screen | Voice |
|---|---|---|
| 0:00–0:14 | A chat. Kofi: "Love your work. What's your rate?" Ada starts typing, deletes, starts again. | Kofi needs a logo. Ada designs them. And he has just asked the worst question in freelancing: what's your rate? Too high, she loses the job. Too low, she loses the money. Whoever names a number first, loses. |
| 0:14–0:38 | Two browser windows side by side, labelled Kofi and Ada. Kofi picks "Freelance project", types 3,000 / 30 / 30, copies the link. Ada opens it, types 2,400 / 21 / 25. On each screen the other person's column is black bars. | So they don't. Kofi opens Sealed Split and types his limits: the most he would pay, the longest he can wait. Ada gets a link and types hers. Neither can see the other's numbers. No wallet. No sign-up. |
| 0:38–0:52 | Both screens at once: "Every term fits. There is room for a deal." Hold for two seconds. | Two seconds later, both screens say the same thing: every term fits. There is room for a deal. He still doesn't know she'd take 2,400. She doesn't know he'd pay 3,000. |
| 0:52–1:16 | Circuit 8 on the X Layer explorer. Then a terminal: X Layer's `eval` called directly, the input numbers plainly visible. Then the two browsers again, numbers hidden, same answer. | Here is what just happened. That check is a TapeOut circuit, taped out as circuit 8 on X Layer. It is public and permanent. But until now, so was every input: ask X Layer to run it, and everyone sees your numbers. We run the same circuit between the two browsers, scrambled, so the numbers never leave. Same answer, nothing revealed. And it works on other people's circuits too. |
| 1:16–1:24 | Chat: "2,500?" "Deal." Then the app: Kofi funds the job. Caption: Mainnet, at 1/10,000 scale. | They agree on 2,500, and Kofi pays it into escrow on X Layer. |
| 1:24–1:38 | Chat, three weeks later. Kofi: "Half of this is missing." Ada: "It's what we agreed." A plain card: "Judge decides: one of you gets everything." | Three weeks later, a problem. Kofi says half the work is missing. Normally a judge now gives one of them everything, and they never work together again. |
| 1:38–1:58 | The app, both windows. Kofi types four splits. Each ticks three; the other's ticks are black bars. "Drawing one split." | Instead, Kofi puts four splits on the table, and each privately ticks the ones they could live with. One is drawn. Neither can steer it. |
| 1:58–2:16 | "You both accepted this split." Both sign in their wallets. "Paid." Then the transaction on the X Layer explorer. | Both had ticked 2,000. Both sign, and the escrow pays: 2,000 to Ada, 500 back to Kofi. The judge was never asked. Had the draw missed, the judge would decide exactly as before. |
| 2:16–2:28 | The trade page, sped up: four prices, ticks, "You both accepted 0.84 USD₮0", "Swap now", "Swapped on X Layer". | The same circuit settles a token trade. Tick prices in private, and one transaction swaps both tokens, or nothing moves. |
| 2:28–2:42 | Terminal: `npm run verify` scrolling to "24/24 checks passed". Then JUDGES.md. | Everything you saw is live on X Layer mainnet: four circuits, four contracts. One command checks every claim against the chain. Twenty-four out of twenty-four. |
| 2:42–2:50 | The landing page. The wordmark. | TapeOut circuits can now keep secrets. Sealed Split: find out if you have a deal before anyone names a number. |

## Why it is built this way

- **One pair of people all the way through.** A viewer who has met Ada and Kofi at 0:05 still cares about them at 2:00.
  Three unrelated pairs would be three cold starts in three minutes.
- **The hook is a feeling, not a feature.** Everyone has been asked "what's your rate?".
- **The no-wallet check comes first** because it is the fastest thing to understand and the strongest form of the idea:
  nobody names a number at all.
- **The technical point lands once, at 0:52, after the viewer already wants to know how.** It is also the only thing
  no other entry has, so it gets the longest single shot.
- **The dispute is where money moves on chain**, which is what shows the product is real.
- **The trade gets twelve seconds.** It shows the circuit is reusable. It is not presented as a way to trade.
- **The proof comes last and is checkable**: one command, one number.

## Lines that must stay true

| Line | True only if |
|---|---|
| "Two seconds later" | The run is recorded with the VPN off. Measured at about 1.5 seconds between two Chrome processes. |
| "It works on other people's circuits too" | Shown, or left as said: circuit 1 on the same processor was run privately and matched the chain. One circuit, one input. |
| "Neither can steer it" | True for a single attempt. Do not show repeated attempts without the app's warning. |
| "Everything you saw is live on X Layer mainnet" | The checklist above is done. Otherwise say "the circuits and contracts are live on X Layer mainnet". |
| "Twenty-four out of twenty-four" | `npm run verify` is rerun on the day and still prints it. |
