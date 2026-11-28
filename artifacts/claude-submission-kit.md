# Submission kit (Claude, 2026-11-17)

The form's fields were read from four screenshots the owner took on 17 November 2026. Nothing has been filled in or
submitted. Only the owner submits.

## The form, in order (* = required)
1. Full Name *
2. Nationality *
3. Project name *
4. Project logo upload * (256x256, image, at most 10 MB)
5. Telegram handle *
6. Project X Account *
7. Team contact email address *
8. How many people in your team? * (at most 4)
9. Tell us about your team. What is your background? *
10. What is your elevator pitch for your project? * (the Chinese label says: introduce it concisely in a few sentences)
11. Link to Github repo *
12. Link to Demo Video * ("Must be maximum 3 minutes")
13. Link to project website (optional)

## What this changes
- **There is no long-form field.** The event page requires an explanation of the product, target users and how to
  reach them, the revenue model, why users pay and return, the processor address and circuit id, and which TapeOut
  features are used. None of that has a field, so it has to live in the **GitHub README**, the **video** and the
  **website**. The README is now the main written submission.
- **A public GitHub repository is required.** The project folder is not a git repository yet.
- **A project X account is required.** One has to exist before submission.
- **The video limit is a hard maximum,** not a recommendation.
- **A website is optional,** but the event page asks apps for an access link, so we provide one.

## Who supplies what
| Field | Owner of the answer | Status |
|---|---|---|
| 1, 2, 5, 7, 8 (name, nationality, Telegram, email, team size) | The owner, personally | Not ours to draft or store |
| 3 Project name | Claude proposed "Sealed Split"; owner confirms | Proposed |
| 4 Logo | Claude drafted `claude-logo-draft-256.png` (source `claude-logo-draft.svg`); owner approves | Draft |
| 6 Project X account | The owner creates or chooses it | Not started |
| 9 Team background | The owner; Claude can polish wording the owner supplies, and will not invent a background | Needs the owner's facts |
| 10 Elevator pitch | Claude; draft below, final wording once the product is on mainnet | Draft |
| 11 GitHub repo | Codex puts the project under git and prepares the repo; the owner publishes it; Claude writes the README sections below | Not started |
| 12 Demo video | Claude scripts; the owner records or approves and hosts it | After the 24 Nov go/no-go |
| 13 Website | Codex builds; free hosting first | In progress |

## Elevator pitch, DRAFT (final only when each sentence is true of what shipped)

> Sealed Split helps the two sides of a disputed escrow job find out whether they can agree on a payout without either
> one showing the other what it would accept. Each side privately marks the payouts it could live with. A TapeOut
> circuit on X Layer, run as a two-party computation between their browsers, checks one randomly drawn payout: if
> both accepted it, one transaction pays that split from escrow; if not, their answers stay private and the dispute
> goes to the judge as before. It is built for escrow platforms that handle partly delivered freelance and agency
> work, where today the choice is an all-or-nothing ruling or open haggling that puts your bottom line on the table.

Checks before using it: "between their browsers" must be true (24 Nov go/no-go; if we fall back to a helper program,
reword). Do not add "reveals nothing", a success rate, "audited", "trustless", or any OKX integration.

## README sections the repository must contain (the real written submission)
1. What it is, in three sentences, and a link to the live app and the video.
2. The problem, with the two verified facts: escrow rulings are all-or-nothing; a city government paid for
   confidential offer-matching for six years and dropped it when it cost 843 USD a claim.
3. How it works, as five numbered steps a non-specialist can follow, with one picture.
4. **TapeOut on X Layer:** processor address, circuit id, the two tape-out transactions, the circuit's 39 gates, and
   how the app reads and checks the circuit from chain before every session. Which ecosystem pieces are used and which
   are not (state plainly if DeWEB is not used).
5. Contract addresses on X Layer and what each does; that we deploy our own instance of the open-source ERC-8183
   escrow and are its admin.
6. Who it is for, how we would reach them, the pricing hypothesis (a small fee per completed settlement), why they
   would come back. Marked as unvalidated.
7. Comparison with open haggling and a fixed price, with the table from `claude-comparison-open-vs-private.md`.
8. **What it does not do:** one attempt finds only some available deals; a result reveals that both accepted that
   payout; either side can decline to sign; the settlement amount is public; the fallback judge is trusted; the
   engine and contract are unaudited; demand is unproven.
9. How to run and test it.
10. What was built during the event (the event requires this for existing projects; state that it is all new).
