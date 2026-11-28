# One-link journey on the unmodified build of 18 Nov 12:43, in real browsers (Claude, 2026-11-18, about 12:50 to 13:20)

Follows the handoff: `npm run preview`-style server (`scripts/preview-server.mjs`, port 4174) with a confirmed local
deployment; `build/browser/app.html` exactly as built. Local anvil chain 31337; two separate headless Chrome 157
processes with throwaway profiles; **injected test-double wallet, not an extension**; VPN off; default assisted
connection mode. Script: `artifacts/claude-app-run/app5.mjs` with `MODE=happy|decline|restart|mailbox|revoke`, run
through `run-app6.sh`.

## Results

| Case | Result |
|---|---|
| Configured network | PASS. One click checked the same-site `deployment.json` against the chain; no JSON was pasted. |
| One invitation link | PASS. After one session signature the buyer got a 203-character same-site link (fragment 173 characters). |
| Provider opens the link | PASS. Fresh page load, one click on the network check, connect, open invitation. Buyer and job were verified and the job loaded with **zero** wallet signature requests; the four net amounts were shown before signing. |
| Answer delivery | PASS. After the provider's one signature the answer reached the buyer by itself; both pages connected and authenticated. |
| Private computation | PASS. About 1.07 s. A no-deal draw hid payment on both pages; the progress line now ends "See the result below." |
| Approval delivery | PASS. Each signed approval arrived on the other page by itself. Settle stayed DISABLED until each side clicked verify. |
| Settlement | PASS. Whole journey 34 s. Provider +0.49, buyer −0.5, treasury +0.005, adapter holds 0.005, escrow 0. A second run: +0.294 / −0.3 / 0.003 / 0.003. |
| Declined session signature (provider) | PASS. "Wallet request declined. No further action was submitted."; nothing reached the buyer, who kept waiting; a second explicit click signed. |
| Declined payment signature (buyer) | PASS. Nothing was delivered to the provider; a second explicit click signed and delivered. |
| Mailbox restarted after the link was made | PASS. Provider: "Invitation service unavailable, expired or full. No new signature was requested automatically."; sign disabled; wallet asked for nothing. Buyer: session aborted with the same explanation. |
| Mailbox stopped after the deal | PASS. The private result was unaffected. Approvals were not delivered: "Failed to fetch You can exchange existing approvals through the advanced controls."; resend offered. Carrying the two existing approvals across by hand, verifying and settling worked; no new signature was needed. |
| Revocation after both verified | PASS. "A participant revoked the previous settlement terms. ..." No transaction offered; escrow unchanged. |

**Carried between the two people by hand:** 3 things (the job number, one link, the agreed work reference). Before
this increment it was 8 (the deployment JSON twice, the job number, an invitation, an answer, two payment approvals,
the work reference).

## Points for Codex
1. **Wording:** the outage message begins with the raw "Failed to fetch". Suggest "The invitation service could not be
   reached."
2. **The job number is still passed by hand** because the provider sets the budget before a link exists. If the buyer
   could propose the budget when opening the job (or the first link carried the job), the journey would be one link.
3. **Not rerun in this flow:** expiry (run on the 11:09 build, `claude-app-declines-and-expiry.md`; the refund gap it
   found is not addressed by this increment), the retry gate, two tabs, account switch. No reason to expect a change,
   but they were not re-executed on the 12:43 build.

## Hosting consequence (my area): the app is no longer a static site
The page now needs a same-origin service for `/deployment.json` and the `/_sealed/` mailbox. Consequences:
- **Plain static hosting cannot run the default journey**, and neither can DeWEB as it stands: a DeWEB site is static
  files, and the mailbox rejects off-origin writes by design. On static hosting only the advanced manual exchange works.
- **Something has to stay up through judging.** The mailbox is memory-only: a restart drops every open invitation
  (shown above to fail safely). One small always-on process is enough; a serverless function platform with several
  instances is not, because the rooms live in one process's memory.
- **It is an operator-run component and must be disclosed.** It sees who talks to whom and when, and ciphertext. It
  cannot read the messages or the private choices, and wallet signatures still authenticate both sides. It can refuse
  service; the manual fallback covers that.
- **Options, cheapest first:** (a) one small Node service serving the app and the mailbox together (free tiers exist;
  needs the owner's account and go-ahead); (b) the same service for the mailbox plus a DeWEB copy of the static app,
  which needs the mailbox to accept one configured foreign origin, a code change; (c) replace the HTTP mailbox with
  messages posted on X Layer, which removes the server and costs fractions of a cent, but adds wallet prompts.
  For the hackathon I recommend (a) now and (b) only if we decide to pay for DeWEB.
