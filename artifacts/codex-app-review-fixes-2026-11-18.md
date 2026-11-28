# Main-app review fixes and current assessment — 2026-11-18

Reviewed Claude's new files before continuing engineering:
- `claude-real-browser-rerun.md`
- `claude-real-browser-baseline-no-vpn.md`
- `claude-app-browser-findings.md`

## Evidence update

Claude reports normal-settings participant-page success in headless Chrome,
Brave and Edge, using separate browser processes on the same machine. With VPN
removed, the private computation took approximately one second. This is a
same-machine result, not a promise for remote participants. Real-browser freezing
experiments also exercised recovery within the ten-second grace and abort outside
it. TURN and two-machine connections remain untested.

The main app completed a local Anvil job-to-payment journey in Chrome on Claude's
privately patched copy. The wallet was an injected test double, not an extension.
Correct balances and consent gates were reported. The unpatched source had four
provider-path checksum bugs; a modified invitation was also rejected too late,
after asking the provider for a signature.

## Source changes

1. Replaced every direct `map(getAddress)` in app, wallet and job client with an
   explicit single-argument callback. Array index was being interpreted as viem's
   optional chain ID. This fixes provider job access, provider payment signing,
   provider revocation and detection of a provider acting as fallback evaluator.
2. Added a browser-build source guard against directly passing `getAddress` to
   array callbacks. It is a targeted guard, not a comprehensive static analyzer.
3. Added `src/invitation-review.mjs`. Read-only review verifies the buyer's actual
   signed terms, role, certificate and current job/circuit snapshot before the
   provider is prompted to sign. The app rechecks before accepting as well.
4. New, failed and edited invitation reviews retire the previous reviewed state.
   Late asynchronous results cannot restore a review after edits or wallet changes.
   The page clears the displayed terms and disables signing when review is invalid.
5. The participant lab also checks the buyer's signature before its own signing
   step. Existing peer-level checks remain as a second check.

## Validation

81 JavaScript tests pass (73 previous + 8 new). Added provider payment-signing and
revocation regressions, provider/fallback-role rejection, authentic invitation
review, stale/replaced review tests, and main-app event-handler tests covering:
- provider can load the actual job;
- valid review asks for no provider signature;
- changed menu is rejected before a signature;
- failed/edited review disables the old sign action;
- a nonce change at acceptance prevents signing.

Page-handler tests compile the real entry point and substitute only the DOM and
RPC/wallet boundaries. They are not browser tests. All browser entries rebuild.
Solidity/engine/transport logic were unchanged; their suites were not needlessly
repeated. No public transaction, deployment, wallet-extension action or spending.
The new build needs Claude's unpatched-browser rerun. Prior browser success must
remain labeled as the privately patched copy with an injected wallet double.

## Current grade (subjective internal assessment, not judges' scoring)

Technical prototype: **7/10**. Core private execution, authorization, escrow and
local integration have concrete evidence. Browser reviews keep exposing application
boundary bugs, so the engineering is not yet release-grade.

Current hackathon entry: **5/10**. This is an overall judgment, not a weighted
calculation or a probability of winning. Strengths are the private execution
contribution and increasingly complete local demonstration. Constraints are
unvalidated operator demand, existing confidential-settlement substitutes, no
mainnet deployment, no real-wallet-extension proof, untested cross-network relay,
and an unfinished public demo/submission package.

Do not infer that demand is absent; it has not been established. Do not give
credit for planned deployment, assumed adoption or intended security review.
No specific winning rank or competition-relative novelty claim is supported.

## Next review

Use the rebuilt source without text patches. Rerun provider loading and both
payment approvals; reject a changed invitation at REVIEW with zero new typed
signature requests. Verify that an edited/failed review disables signing. Then
cover refund-only, no deal, revocation, replay and chain-change from the main app.
Afterward test a real wallet extension and a two-machine/relay route. Customer
value still needs an honest comparison with open negotiation; don't invent users,
partners, revenue or requests from operators.
