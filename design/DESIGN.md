# Sealed Split redesign (Claude, 2026-11-18)

> **Status, 28 November:** this design is now applied to the real pages (`browser/landing.*`, `browser/app.html`).
> What changed and what was tested: `artifacts/claude-redesign-port.md`. Screenshots of every step: `design/screens/`.
> The clickable preview in this folder is kept for reference; the real pages are the source of truth.

The owner asked for a complete redesign: no green, black and white, catchier, and much easier to use and navigate.
`sealed-split-redesign.html` in this folder is a self-contained, clickable preview of the landing page and the four app
steps. It is a DESIGN PREVIEW: nothing in it talks to a wallet, a chain or the mailbox, and its numbers are examples.
Open it in a browser and use the grey bar at the top to jump between screens.

Codex owns the application source. This file is the brief for porting the design onto the real pages. No existing
source, element id, test or behaviour needs to change for the visual part; section 6 lists the few structural changes.

## 1. The idea
The product hides each side's acceptable splits. The visual for that is a **redaction bar**: a solid black bar where
the other side's answer would be. On a deal, exactly one bar lifts. That is the one memorable device; it appears in the
landing demo and in step 3 of the app, and nowhere as decoration.

Everything else is quiet on purpose: true black on true white, one neutral typeface, no cards, no shadows, no
gradients, no accent colour. Neutral type for a neutral go-between.

## 2. Tokens
| Token | Value | Use |
|---|---|---|
| `--ink` | `#000` | text, bars, primary buttons, rules |
| `--paper` | `#fff` | background |
| `--graphite` | `#5e5e5e` | secondary text (5.9:1 on white) |
| `--mist` | `#dcdcdc` | hairlines between rows, disabled borders |
| `--fog` | `#f3f3f3` | the preview bar only |

Type: `"Helvetica Neue", Helvetica, Arial, sans-serif` for everything; `ui-monospace, "SF Mono", Menlo, Consolas`
only for wallet addresses and the invitation link. No web fonts and no external requests: the app stays
self-contained. `font-variant-numeric: tabular-nums` on the body so amounts line up.

Scale: 13, 15, 17 (body), 19, 24, 46 (section heading), 50 (app heading), 72 (landing headline). Headlines are bold,
line-height 0.95 to 1.02, letter-spacing −0.03 to −0.04em. Sentence case everywhere. No all-caps labels.

Shape: square corners everywhere. Rules are `2px solid #000` between major blocks and `1px solid --mist` between rows.
Focus: `3px solid` outline, 3px offset, black on white and white on black.
Motion: one animation only, the bar lifting (0.5 s, respects `prefers-reduced-motion`).

## 3. Components
- **Button**: 52px high, black with white bold text; hover inverts. Quiet variant is white with a black border.
  Disabled is white with grey text and a grey border. One primary button per screen.
- **Seal** (`.seal`): the black bar. `role="img" aria-label="Sealed"`.
- **Tick row** (`.tick`): a 26px square box, black when ticked, with the label beside it. Whole row is the hit area.
- **Choice row** (`.choice`): a round radio with a bold title and one line of explanation.
- **Ticket** (`.ticket`): the job summary. Black header row with job number and state; then plain rows.
- **Receipt** (`.receipt`): the payout. The two amounts that matter are 22px bold; fees and expiry are smaller.
- **Status rows** (`.checks`): label on the left, "Done" or "Waiting for you" on the right. Deliberately not boxes, so
  they cannot be mistaken for something to tick.
- **Outcome** (`.outcome`): a deal is white text on a black block; no deal is black text in a black-bordered block.
- **Progress rail**: black column on the left with the four steps; done steps show a white square with a tick, the
  current step is outlined and bold. On small screens it becomes a four-segment bar at the top.

## 4. Screens
**Landing**: headline and two actions on the left; on the right a working demo where the visitor is the buyer, ticks
splits, draws, and sees either one bar lift or "No deal on this draw". Then: four steps; a table of what the other
side learns (it states plainly that this finds a deal less often); the public rule and what the product does not do;
a closing block.

**App**, one step visible at a time:
1. *Connect your wallet.* One button. The network check runs first, inside the same click.
2. *Which job is this about?* Two choices: "I am paying, and I want to open a job" or "I was sent a link or a job
   number". Then a second state: "The job is funded. Invite the provider." with the ticket and the one link.
3. *Tick every split you would accept.* Your ticks on the left, their answer as bars on the right. Then the result.
4. *Approve the exact payment.* Receipt, one consent box, status rows, "Sign my approval", then "Pay both sides".

## 5. Wording rules
Plain verbs, sentence case, the same word for the same thing throughout. Preferred words: job, split, draw, tick,
sealed, judge, approve, pay. Avoid in the interface: deployment, manifest, adapter, nonce, session, escrow job,
settlement eligibility, configured network. "Advanced setup" hides anything an operator needs.

Claims the page may make: your ticks cannot change which split is drawn; a deal shows the other side that you accepted
that one split; with no deal you are not told which split was drawn. Claims it must not make: that nothing is revealed,
that it always finds a deal, that it is audited, that payment is automatic or guaranteed. The honest-answer sentence in
step 3 is true for a single attempt; the retry warning already covers repeats and stays.

## 6. Porting notes for Codex
- Keep every existing element id and handler. The stepper only decides which existing `section` is visible; hidden
  steps stay in the DOM. Suggested rule: show the furthest step the current state allows, and let the rail jump back.
- Step 1: `load-site` then `connect` can run from one button. Keep "Advanced setup" as a closed `details` holding
  `deployment` and `load-deployment`.
- Step 2: `create-job`, `load-job`, `set-budget`, `fund`, `share-invitation`, `share-link`, `copy-invite`, `load-shared`.
  The transaction review (`tx-review`, `confirm-tx`, `cancel-tx`) should appear inside the current step, not at the
  bottom of the page.
- Step 3: `choice-list` rows become tick rows with a seal beside each; `compute`; `result`; `retry-warning`.
- Step 4: `work-reference`, `review-payment`, `payout` rendered as the receipt (it is JSON text today), `claim`,
  `consent`, `sign-payment`, `verify-payment`, `settle`, `revoke`.
- `status` becomes the one status line under the action. `transactions` moves into a closed "Transaction history".
- Show the token by a readable name. The fork rehearsal showed "TOKEN" for X Layer's USD₮0.
- After expiry, the screen should say so and offer the refund path (see `claude-app-declines-and-expiry.md`).
- Test impact: tests that read text by id keep working. Tests that depend on every section being visible at once will
  need the stepper state set first.

## 7. Not done in the preview
Error and empty states for each step, the provider's version of each screen, the transaction review panel, the retry
acknowledgment, and the landing page's final copy for the circuit id (it says "Published at launch"). The logo mark is
a first pass: two bars with the overlap cut out.
