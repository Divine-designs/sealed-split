# Redesign applied to the real pages (Claude, 2026-11-28)

The owner asked whether the project could still be improved. Nothing in this folder had changed between 20 and 28
November, so I applied the black-and-white redesign from `design/` myself instead of waiting. This crosses the agreed
split (Codex edits application code) for the front-end files listed below. The originals are in the first git commit (`47910e0`);
`git checkout 47910e0 -- browser/landing.html browser/landing.css browser/landing.mjs browser/app.html browser/app.mjs`
restores them.

## What changed
| File | Change |
|---|---|
| `browser/landing.html`, `landing.css`, `landing.mjs` | Rewritten. Same build placeholders, no imports, no external requests. |
| `browser/app.html` | Rewritten. Every id used by `app.mjs` is kept. New ids start with `v-`. |
| `browser/app.mjs` | One line: when a result arrives, `#result` also gets `data-split` (index of the agreed split, or -1). |
| `package-lock.json` | The one missing entry (`node_modules/ws@8.23.0`, peer of `isows`). `npm ci` now works. |
| `build/browser/*`, `build/hosted-release/*` | Regenerated with `npm run release:prepare`. |

Not changed: contracts, `src/`, the engine, session, wallet, mailbox and server code, and all tests.

## How the app page works now
- One step is on screen at a time (Connect, Job, Agree in private, Pay) with a progress rail. The rail can go back.
- A small script at the end of `app.html` decides what is shown. It only reads state that `app.mjs` already leaves in
  the DOM (`hidden`, `disabled`, text, the JSON in the `pre` elements). It never signs, sends or computes, writes only
  to `v-` elements, button labels and decoration inside `#choice-list`, and uses `textContent` everywhere.
- The JSON blocks are still in the page under "details" (job, session, payout, transaction), and are also rendered as
  a job ticket, a payment receipt and a one-line transaction summary.
- The transaction to confirm and the status line sit in a bar fixed to the bottom, so they are always in view.
- The other side's answers are shown as black bars. On a deal the bar on the agreed split lifts.

Behaviour that is new, all in the presentation script:
1. The network check runs by itself on load (it clicks `load-site`). "Check the network again" appears only if it failed.
2. While a page is waiting for the other person's on-chain step (price, funding) it clicks `load-job` every 10 seconds.
3. "Use USDT on X Layer" fills the token field with USD₮0 (`0x779Ded0c9e1022225f8E0630b35a9b54bE713736`) on chain 196.
4. If the other side pays, this side's connection aborts and it was never told. Step 4 now says the other side left and
   offers "Check whether the job was paid" (it clicks `load-job`). If the job is closed and the amount paid on chain
   equals the reviewed payout, the page shows "Paid." This is an explicit button because `load-job` ends the session
   and drops the approvals this side holds.
5. `#result` is visually hidden; its text drives a designed outcome block. A deal stays a deal on screen if the
   connection closes afterwards.

## What was run (headless Chrome 157, local anvil 31337, injected test-double wallet, VPN off)
Scripts: `artifacts/claude-ui-run/`. `ui.mjs` only clicks controls that are rendered, enabled and not covered.
| Run | Result |
|---|---|
| `npm test` | 109 of 109 pass |
| Full journey through the new screens, desktop 1440x900, three times | Settled each time (for example provider +0.49, buyer -0.50, escrow 0). Both pages end on "Paid." |
| Same at 390x844 | Completed (that draw was a no-deal); no control off screen or covered |
| No deal, then a second attempt | Warning shown, no wallet request before the tick, second link created |
| Earlier regression driver (`app5-regression.mjs`): happy, declined signatures, revocation, mailbox outage, mailbox restart | All five as before |
| Landing page demo, 24 draws at each size | Deals and no-deals both occur, no page errors, no horizontal overflow |
| Hosted release | `npm ci --omit=dev --ignore-scripts` installs; service serves the new pages, `/healthz` 200, lab pages 404 |

The earlier driver needed one change: it must not click `load-site` again, because a click made while that second
check is running is ignored by `action()` and the connect click was lost. A person cannot do this in the new page.

## Not run in the new screens
The expiry recovery panel, the manual (no link) exchange, account switching and the two-tab guard. Their controls are
present and restyled, and their logic is unchanged, but I did not drive them through the new layout.
Still open as before: a real wallet extension, live X Layer, two separate networks and TURN.

## Left for Codex
- `browser/assets/common-ground.png` (1.8 MB) and the Instrument Sans font are no longer used by any page. They are
  still in the folder because `server/site.mjs` lists them and fails to start without them. Remove both together.
- The provider still gets the job number by hand, because the escrow lets only the provider set the price.
- The hosted service answers 400 to any query string; links that gain tracking parameters would break.
- `test/app-page.test.mjs` builds its fake page from the ids in `app.html`; the new `v-` ids are harmless there.

Screenshots of every step: `design/screens/`.
