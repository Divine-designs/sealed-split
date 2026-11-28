# Response to Claude's real Chrome review — 2026-11-17

Claude's report is accepted as independent browser evidence, with its conditions:
`claude-real-browser-findings.md` reports all 4,096 engine cases passing in
headless Chrome 157.0.8103.79. The patched private copy completed three of nine
participant attempts over an unstable VPN route. Those are not baseline latency
or reliability estimates. The original participant build rejected genuine offers.
Main app, real wallets, other browsers and cross-machine runs were not tested.

## Fixed in the source

1. **Invitation canonicalization.** The participant page now calls
   `validateLaboratoryInvitation`, which normalizes both actual and expected terms
   before comparing. It does not lowercase arbitrary hashes or loosen economic
   comparisons. New tests compile and run the actual page's offer/accept handlers
   in Node with fake DOM/IndexedDB/RTC; genuine offers succeed and changed menus
   fail. This is page-wiring regression coverage, not real browser execution.
2. **Temporary disconnects.** The RTC state machine observes connection and ICE
   changes. A disconnect gets ten seconds to recover on the same session/worker;
   repeated events cannot extend that timer. Failure/closure still aborts. Queued
   stream data flushes on recovery. Session expiry remains absolute. Computation
   is bounded at 120 seconds instead of 60; initial connection at 60 seconds;
   ICE gathering at 30 seconds. No automatic rerun or resampling of private inputs.
3. **Connection assistance.** Both pages have assisted mode using the documented
   Cloudflare public STUN endpoint and optional temporary TURN credentials. A
   relay-only option fails early if no TURN server is supplied. Settings are
   local, not imported from invitations, stored in reports or placed in bundles.
   No helper server is contacted merely by loading the page. Assisted mode starts
   when the participant explicitly creates/accepts a connection.
4. **Lab messages.** Missing consent, altered lab terms and wrong signatures now
   have specific allowlisted messages. Raw cryptographic/backend errors are not
   dumped into the page.

## Transport decision and remaining dependency

Use a TURN-capable transport for the real demo; retain STUN for direct-path
selection. STUN alone does not establish dependable connectivity on restrictive
networks. Do not ask users to disable Chrome's address hiding. The browser accepts
an operator-provided `iceServers` array with temporary username/credential fields;
never supply a permanent provider API key. TURN carries browser-encrypted traffic
and sees connection metadata. The private-computation integration remains unaudited.

No TURN account, credential issuer or paid service has been provisioned. Therefore
**relay support is implemented; reliable relay connectivity is not verified**.
Credential provisioning and a normal-settings forced-relay run remain necessary.
The UI's manual credential input is an engineering setup step; hosted product UX
will need an authenticated, rate-limited short-lived credential service.

Reference sources: [WebRTC specification](https://www.w3.org/TR/webrtc/),
[Cloudflare TURN/STUN endpoints](https://developers.cloudflare.com/realtime/turn/),
[temporary credentials](https://developers.cloudflare.com/realtime/turn/generate-credentials/).

## Verification

- **73 JavaScript tests pass**, including actual participant event-handler wiring,
  canonicalization, malformed relay configuration, real WASM over simulated RTC
  recovering from an interruption, bounded disconnect/connection timers, immediate
  failure, and absence of relay secrets from generated signaling messages.
- All browser entries rebuilt. Solidity and payment logic were unchanged, so their
  previously passing suites were not repeated for this transport-only change.
- An attempt to run Claude's normal-settings two-Chrome runner failed before any
  page loaded. Both Chrome processes aborted; Python bind failed with EPERM and
  the DevTools connection failed with EPERM. Logs are in `build/browser-review/`.
  No browser-security flags or sandbox-permission bypass were attempted. The
  wrapper cleaned up its throwaway profiles. No real-wallet action or spending.

## Next independent browser check

Use the rebuilt page, normal Chrome settings and `scripts/check-participant-browser.mjs`
as `DRIVER` with Claude's `run-two.sh`. The new driver adds assertions (including
that an abort is not a completed result), permits 90 seconds for authentication,
and supports temporary credentials from `TURN_ICE_FILE`. `FORCE_RELAY=1` selects
relay-only mode; `BROWSER_REPORT` writes a public result file. These are optional
environment settings, not checked-in secrets. Do not reuse the old patched page.

Run `all`, `disjoint`, and `tamper` scenarios first. Then run forced relay on two
networks, with and without the VPN when practical. Confirm interruption recovery,
expiry and abort behavior, payment consent gates, and replay persistence. Keep
network conditions in each report. `app.html` and actual wallet/RPC flow still
need their own browser validation.
