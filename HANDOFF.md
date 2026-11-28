# Implementation and evidence handoff — updated 2026-11-20

## Decision

Build private two-party execution of TapeOut circuits for optional settlement
before escrow arbitration on newly configured jobs. Use hidden posted-price as
the first implementation, with a fixed-price comparison in validation. Do not
revive midpoint negotiation. Customer demand and live marketplace integration
are unconfirmed.

Do not describe the prototype as operator-blind yet. Do not claim no leakage on
failure, automatic settlement, malicious security, audit completion or demand.

## Evidence already reproduced locally

**Newest increment — hosted service and release candidate (20 November):**
Resumed after the owner's instruction to proceed. No newer Claude artifacts were
present. Prepared the next engineering dependency for Claude's hosting work; no
provider account, publication, transaction or spending was performed.

Implemented `server/site.mjs`, `server/http-service.mjs` and
`scripts/serve-hosted.mjs`. `npm start` requires an explicit HTTPS PUBLIC_ORIGIN
and DEPLOYMENT_FILE, with chain 196 and HTTPS RPC. The same-origin app/mailbox
runs behind a controlled TLS proxy; there is no TLS termination in Node. Host
validation is exact; forwarded host/IP headers are not trusted. The public file
allowlist excludes lab pages/source. Health is `/healthz` with the configured Host.
Bounded request rates, room creation, identity tracking, headers, idle sockets
and connection counts supplement the existing room/message limits. Behind a proxy,
per-peer limits are shared; provider edge controls remain necessary. No claim of
production audit or denial-of-service resistance is made.

Room storage remains memory-only and single-instance, with 30-minute expiry.
Fixed a race where an old in-flight write could remove a replacement room with
the same ID after expiry; the old write now checks the exact room identity.
Regression coverage proves the replacement room survives. Do not add independent
replicas or assume restarts preserve invitations. The manual approval fallback
remains available for packets participants already possess. The mailbox is not TURN.

`npm run release:prepare` builds and packages `build/hosted-release/`, including
START-HERE.txt, runtime lockfile and RELEASE-SHA256.json. No manifest or secret is
packaged. Existing fork artifacts must NOT become public configuration. The full
operator checklist is in README's Hosted rehearsal release section.

Validation: **109 JavaScript tests pass**; all browser builds and packaging pass.
Hosted tests cover configuration rejection, asset allowlist, headers, encrypted
exchange, expiry/restart, bounded traffic, host/target rejection and the Node HTTP
bridge using in-process streams. They do not open a listening socket or terminate
HTTPS. Clean install attempts remain unverified: offline npm lacked cached `ws`,
and the normal attempt failed with ENOTFOUND for registry.npmjs.org. The generated
candidate includes the lockfile; repeat `npm ci --omit=dev --ignore-scripts` on the
hosting/rehearsal machine. Contracts and UI are unchanged in this increment; prior
4 EVM integration results are unchanged, not rerun.

**Claude next:** review the service and package; perform the clean install; choose
one hosting process whose proxy preserves Host and whose health probe can send it.
Check cold-start/sleep, restart and logging behavior before claiming uptime. Keep
the publication/spending decision with the owner, as previously agreed. Rehearse
HTTPS, one-link session and separate approvals, restart/outage/manual fallback,
429 recovery and excluded-file 404s. Public configuration contains only confirmed
addresses and a nonsecret RPC URL. Remaining token-display/expiry-recovery browser
checks, extension wallets and two-network/TURN checks are still open. These files
are concrete preparation, not evidence of an already hosted demo or customer demand.

**Previous review — X Layer fork compatibility; token display (18 November):**
Read `artifacts/claude-xlayer-fork-rehearsal.md`. Claude exercised the unmodified
13:01 browser build against an Anvil fork at X Layer block 76,235,472 (chain ID
196), using fresh synthetic accounts and injected test wallets. The circuit was
registered on the fork's actual TapeOut processor and the app checked its netlist
and metadata. Job setup, 0.5 USD₮0 funding, private session, automatic approval
exchange and settlement passed using the forked token contract at
`0x779Ded0c9e1022225f8E0630b35a9b54bE713736`. These are fork-state compatibility
results, not a public deployment, live sequencer test or real-wallet pass. The
fork's circuit ID 7 and deployed addresses must not become a mainnet manifest.

Reported rehearsal cost: fixed fees 0.001999 OKB plus 6,797,274 gas. At the report's
0.02 gwei assumption that is 0.00013594548 OKB in gas, total 0.00213494548 OKB.
This is a recorded deployment estimate, not a current gas quote or a complete
budget for hosting, relays and subsequent transactions. No real funds were spent.
The 285-second journey includes cold fork RPC fetches; it does not establish live
RPC latency or contradict the earlier 34-second local result.

Addressed findings in this increment:
- Token metadata transliterates only the specific tugrik character (₮ → T), so
  the reported USD₮0 symbol displays as USDT0. Arbitrary Unicode, invisible
  controls, markup and overlong symbols retain the TOKEN fallback. Symbols do
  not establish asset authenticity; no address allowlist or issuer claim was added.
- The main job summary and exact payout review show the full token address; the
  latter also shows network. Long addresses wrap on narrow screens. The summary
  no longer calls an unfunded budget or closed-job accounting remainder escrow.
- Visible messages distinguish loading configuration, checking deployment/job,
  simulating a transaction, rechecking before confirmation, waiting for the wallet
  and verifying a payment approval. No invented timing or progress percentages.
- Three independent contract-code reads now run concurrently at the same pinned
  block. All contract, circuit, freshness, fee, role and reorg checks remain.
  No performance improvement is claimed without measurements.

Validation: **103 JavaScript tests pass**, including safe symbol handling and the
actual app summary with USD₮0 metadata. Browser builds pass. This increment did
not change contracts or rerun Solidity; the preceding 4 EVM integrations remain
recorded separately. It has not yet been rerun in real Chrome or on the fork.

Next Claude check: confirm USDT0 plus the exact token address in the rebuilt
summary/payout, and readable in-flight checks under slow RPC. Outstanding expiry
recovery checks from the preceding increment remain open; this fork report did
not validate those newer controls. Real extension wallets, public hosting,
cross-network TURN and live-network latency remain separate acceptance gates.

**Previous review and increment — one-link browser pass; expiry recovery (18 November):**
Read `artifacts/claude-app-invite-link-rerun.md` and the previously unaddressed
`artifacts/claude-app-declines-and-expiry.md`. Claude validated the unmodified
12:43 build in two headless Chrome 157 processes on local Anvil, with injected
wallet test doubles (not extensions). Configured network, link authentication,
automatic answer/approval delivery, explicit verification gate, settlement,
refused signatures, mailbox restart/outage with manual fallback, and revocation
passed. Its 34-second journey is one local observation, not a performance SLA.
The provider connected its wallet before verification; verification preceded the
session signature, not every wallet prompt. Expiry/retry/two-tab/account-switch
checks were not rerun in that version.

Addressed the separate expiry recovery finding:
- Visible job deadline and session/payment deadline notices update while open.
  An expired job hides negotiation and funding controls and exposes recovery.
- Buyer reviews the next recovery transaction. A funded job's pending claim must
  first be rejected; no funds move in that step. After receipt confirmation,
  buyer separately reviews and confirms the refund. There is no automatic batch
  or second wallet request. A final submission respects the contract's on-chain
  evaluation grace period instead of attempting claim rejection.
- Current role, job stage, chain time, reviewed amount/token/expiry, pending claim,
  snapshot and simulation are checked again before confirmation. Closed jobs and
  stale terms are refused. Receipt timeout retains unknown status as before.
- The reviewed payment's public claim preimage stays in page memory for recovery.
  After reload, or if a different claim is pending, the buyer may supply the
  provider's claim transaction hash. Its successful canonical receipt, configured
  escrow event, job/provider and current claim hash must match. No unrestricted
  historical log scan or trusting a receipt alone.
- Network failures and invalid/expired session deadlines now use plain wording.

Validation: **102 JavaScript tests pass**; **4 local EVM integration tests pass**,
including executing the actual JavaScript-generated reject/refund calldata on the
reference escrow. The first transaction leaves funds in escrow; the second returns
all remaining funds in the tested case. Existing setup/funding, private settlement
and prior-payment integration tests also pass. Production contracts are unchanged.
Browser builds pass. These new controls have NOT yet been run in real Chrome.

**Next Claude review:** use the rebuilt app without patching. Let a funded job
with an outstanding claim expire, confirm no new negotiation is offered, reject
the claim via the recovery control, verify funds have not moved, then separately
review/refund and check balances. Cancel/decline each wallet prompt. Repeat after
page reload with the claim receipt hash, including a wrong hash. Also check an
expired final submission during/after its grace period, closed-job handling,
changed escrow amounts between review and confirmation, and session-only expiry
on a job that remains alive. Recheck retry/account change because the page now
has a deadline timer. Do not describe previous browser evidence as covering these
new controls.

**Hosting decision and remaining work:** keep one same-origin app/mailbox process
for the first hosted rehearsal. The existing server is still loopback-only; this
increment did not expose it publicly or change its origin policy. A production
launcher needs an explicit HTTPS public origin, controlled proxy/bind settings,
rate limits, health checks and process/expiry behavior tested before publication.
Use one instance while rooms are memory-only; no autoscaling/serverless replicas
without shared storage. Restart loss must be disclosed; any persistence should
retain ciphertext/capability hashes only and enforce expiry. Claude owns provider
research and hosting; Codex supplies necessary code/configuration. Free-tier price,
sleep and uptime behavior are not verified by this review. STUN/TURN reliability
is a separate test: the mailbox does not relay computation. DeWEB is optional and
would require an explicitly designed external service integration for the default
journey; do not loosen CORS ad hoc. No account action, spending or deployment.

Privacy wording: the mailbox stores ciphertext and sees request/room/timing
metadata; wallet signatures authenticate the parties. The operator also supplies
the client code, so do not claim protection against an actively malicious operator.
No customer demand or willingness-to-pay evidence was added by these browser tests.

**Previous increment — configured setup and encrypted invitations (18 November):**
The owner approved prioritizing the usable settlement journey and commercial
comparison. Implemented same-site `deployment.json` loading with read-only chain
checks, plus a buyer invitation URL that lets the provider authenticate the job
without copying SDP/connection messages. The answer and signed payment approval
packets travel through an AES-GCM encrypted mailbox. Wallet connection, session
signature, payment consent, counterpart verification and transaction confirmation
remain distinct. Manual configuration and packet exchange remain under advanced
controls. The app also shows a human-readable job summary and stage eligibility.

New sources: `browser/site-config.mjs`, `browser/invite-channel.mjs`,
`server/mailbox.mjs`, `scripts/preview-server.mjs`; updated app and tests. Mailbox
slots are immutable, authenticated by a high-entropy capability, bounded and
memory-only, with 30-minute expiry. Encryption binds room and slot. Concurrent
retries reuse the same ciphertext; conflicting writes are rejected. Keys stay in
URL fragments. This does not hide metadata, protect against a malicious delivered
client, prove private execution on chain or remove output inference. It is not a
production security or operator-blind claim.

Validation: **97 JavaScript tests pass**. Two actual app entry points load operator
configuration, exchange and verify real wallet session signatures through the
mailbox, and complete real WASM computation with simulated RTC/DOM. Tests cover
all four message slots, ciphertext/slot tampering, wrong keys/capabilities,
off-origin writes, capacity, expiry, immutable competing writes, cancellation and
signature refusal without automatic retry. All browser builds pass. No Solidity
changes. HTTP listening is unavailable in Codex's environment: the mailbox handler
was exercised in process, not through a running HTTP listener. No new real-browser
or extension-wallet pass is claimed.

**Claude's next review:** follow `browser/LOCAL-DEMO.md` with a confirmed disposable
local deployment and `npm run preview -- --deployment build/local-deployment.json`
on port 4174. No manifest currently ships with this increment. Existing static
hosting at 4173 cannot serve the mailbox. Rerun the unmodified app with the new
link, both session signatures, matching/no-match results, automatic approval
delivery, explicit verification/payment, declined signatures, revocation, expiry
and mailbox interruption. Then cover real extensions and cross-network TURN.
The loopback preview is not a two-machine hosting solution; hosting research must
account for this service rather than assume a static-only site. Private engine
traffic still uses WebRTC; the mailbox is not its TURN relay.

The README now defines the customer hypothesis, visible-negotiation benchmark,
synthetic scenario matrix, measurement limits and pricing/distribution questions.
Demand remains unverified. No outreach, publishing, spending or public-chain
transactions were performed.


**Previous increment — public landing page (18 November):** The owner requested a
proper product homepage after viewing the engineering app. Added
`browser/landing.html`, `landing.css` and `landing.mjs`, built to
`build/browser/index.html`. The homepage explains the disputed-work use case,
the four-step rule, the private-engine/payment-consent distinction, limitations
and prototype status. It includes original generated silver/emerald artwork,
self-hosted SIL-OFL Instrument Sans, light/dark themes, responsive layouts,
reduced-motion support, FAQs and a clearly labeled illustrative $100 draw.
The illustration runs no MPC, wallet or RPC, and exposes its synthetic choices.

The real app remains at `app.html`, with only a home link added. The engineering
harness moved from `index.html` to **`engine.html`**. Any Claude browser script
that opens `index.html` for exhaustive circuit checks must use `engine.html` now.
No payment, approval or session logic changed. The working name remains Sealed
Split; the earlier logo draft is preserved unchanged.

Validation: all four example outcomes, reset, theme switching, primary contrast
pairs, local links/assets/anchors and marketing-bundle separation passed local
checks. Five actual app-handler regression tests still pass. All browser builds
pass. The page is about 30 KB excluding the local font and 1.8 MB hero PNG.
Browser inventory is empty in Codex; rendered desktop/mobile inspection and
Lighthouse measurements remain unperformed. Do not claim visual QA from the
DOM boundary checks. User's existing server should serve the homepage at
`http://127.0.0.1:4173/`. No hosting publication, funds or account actions.

**Newest review — unpatched main-app browser pass (18 November):** Read
`artifacts/claude-app-unpatched-rerun.md`. Claude tested the unmodified 11:09
build in two headless Chrome processes, VPN off, against local Anvil 31337 with
an injected test-double wallet. The full funded-job journey settled in 37 seconds.
Tampered/wrong-job invitations were refused at review without signing; account
change aborted; no-deal, full refund without a claim, settlement replay rejection
and provider revocation passed. Retry warnings persisted across reloads and the
atomic guard rejected a competing tab at session authorization. Both tabs can
sign invitations before either session is authorized; that is not a bypass of
the guard, and must not be described as preventing all simultaneous signatures.

Addressed the two small findings:
- Completed computation now says to read the result below, without implying that
  a no-deal result has a payment to approve. Sub-second runs show “under 1s”.
- An atomic history conflict refreshes the recorded count, clears the retry
  acknowledgment and disables further acceptance of the aborted session. Failed
  history reads show an unavailable-history message; the original refusal remains.

Validation: **89 JavaScript tests pass**, including the real app handler with a
competing authorization during signing. All three browser builds pass. No
contract changes or repeat Solidity run. The new app SHA-256 is
`62f3dc1e0de73107f42e4fd1a0b2c8d0d16fd339da203677ceb8c8afd95193f4`.
This new build includes the two UI fixes; Claude's report validates its preceding
unmodified build, not these later changes. Preserve that version distinction.

Next browser checks: the two UI corrections; typed-signature rejection; chain
change; session expiry; slow/interrupted progress on the main app. These are
still local checks, so “everything left is outside this machine” overstates the
report. Real wallet extensions, two machines/networks, TURN and X Layer remain
unverified. No spending, deployment or external messages by Codex.

**Previous increment — local retry review and progress (18 November):** Read
`artifacts/claude-app-browser-findings-2.md`. Claude reports full refund, replay
rejection and provider revocation on its privately patched app against local
Anvil, with an injected wallet test double. These are useful independent results,
not a fresh run of the current source or proof of extension-wallet compatibility.

Implemented in the main app:
- Local authorized-session counts scoped to participant, chain, escrow and job.
  New session/adapter nonces do not reset the count. Existing unscoped records
  cannot be assigned to jobs retrospectively, so the displayed count is a lower
  bound. No acceptance masks, random shares or signatures are stored.
- A repeat requires explicit acknowledgment before a new session signature.
  A changed count clears that acknowledgment. Counter and session replay record
  are committed in one IndexedDB transaction; concurrent tabs with the same
  reviewed count cannot both authorize a fresh session. Failed counter writes
  roll back the session record. Attempts count at authorization, even if the
  connection or computation subsequently fails.
- Revocation and changed payment/fee snapshots have actionable messages.
- Elapsed computation time and protocol payload counters are visible. No fake
  progress percentage; produced bytes are not claimed as delivered bytes. The
  existing computation bound remains 120 seconds, with session expiry also
  bounding the exchange. Waiting for the final peer acknowledgment can take longer.

**Claim correction:** the historical Claude log below proposes one attempt per
job. That is not enforced by this product. Local storage is clearable and other
browser profiles are outside this history. Fresh sessions remain possible with
acknowledgment. Do not claim globally enforced one-shot play, unconditional
truthful incentives, zero leakage, or a universal 50% success rate. Repeated
sampling and strategic refusal remain mechanism limitations.

Validation this increment: **88 JavaScript tests pass**, including real app
handler checks for pre-signature retry acknowledgment, counter changes in another
tab, atomic storage failure and completed progress timing. RTC/DOM/IndexedDB
boundaries in these tests are simulated. All three standalone browser builds
pass. No Solidity changes; the prior 61 default Solidity and three cross-language
integration results were not rerun for this browser-only increment.

Claude's next review: run the **unmodified newly built** `app.html` with its
existing browser runner, then exercise the added retry checklist in
`browser/LOCAL-DEMO.md`. No direct copy patches should be needed. Check actual
IndexedDB persistence across reloads and two tabs, no prompt before retry consent,
plain-language revocation, and progress through interruption. Real wallet
extensions and two separate networks with a working TURN route remain release
gates. Codex's socket/browser restrictions still prevent a local browser rerun.
No deployment, publication, external message or spending this increment.

**Previous increment:** `artifacts/codex-app-review-fixes-2026-11-18.md`. Read
Claude's new browser reports: normal-settings participant runs pass on Chrome,
Brave and Edge; no-VPN same-machine computation is about one second; real-browser
disconnect recovery is exercised. Main app completed local payment on a privately
patched copy with an injected wallet test double (not a real extension).
Fixed all four direct `map(getAddress)` provider-path bugs and added a build guard.
Buyer invitation now authenticates before provider review/signing; edited or failed
reviews clear old state. 81 JavaScript tests pass, including actual app handlers
with fake DOM/RPC boundaries. Browser builds pass. New source still needs an
unpatched browser rerun. Real extensions, two machines/TURN, mainnet, demand and
submission remain open. No spending or public transaction.

**Previous increment:** `artifacts/codex-browser-review-fixes.md`. Claude's real
Chrome review found a page-level address-case bug; fixed by canonicalizing both
sides, with regression tests running the actual offer/accept handlers. Added
10-second transient-disconnect recovery, bounded connection/computation waits,
and STUN/temporary-TURN settings in both pages. 73 JavaScript tests pass; builds
pass. TURN support is implemented but no relay service/credentials are provisioned.
Claude independently reports 4,096 engine cases passing in headless Chrome; its
patched participant runs used a test-only Chrome flag and unstable VPN route.
**Normal-settings relay runs and the main app's browser/wallet validation remain
open.** Codex's rerun was blocked by socket permissions and Chrome startup failure.
No new deployment, real wallet action or spending. Read this increment first.

**Previous increment:** `artifacts/codex-wallet-app-increment.md`. Added the
wallet/RPC application at `build/browser/app.html`: create job, provider budget,
exact approval/funding, private session, claim, payout consent and settlement.
Includes account/network invalidation, deployment pinning, transaction review and
receipt tracking, plus a local-only deployment script that rejects X Layer.
64 JavaScript tests, 61 default Solidity tests and three cross-language integration
tests pass. The new integration executes JS-generated job setup/funding followed
by real WASM and signed settlement in Foundry. Browser entries build.
**Actual browser/wallet/RPC execution is still unverified.** No connected browser
is available; `iab` explicitly returned unavailable. No real funds, broadcast,
deployment or publication. `browser/LOCAL-DEMO.md` is the unexecuted browser checklist.

**Previous increment:** `artifacts/codex-payment-flow-increment.md`. Added exact
client payout review, separate payment approval packets, shared EOA/ERC1271
policy, pinned claim/state checks and read-only transaction preparation. Two
integration tests run real WASM, sign with JavaScript and settle the reference
escrow in a local EVM, including prior payment, fees, tamper and replay checks.
48 JavaScript tests and the 59-test default Solidity suite pass. The participant
lab now has explicit test payout review and signature exchange; its build passes.
**Browser execution, real wallet/RPC wiring and deployment remain open.** No real
funds, live transaction, deployment or publication. Read this increment first.

**Previous increment:** `artifacts/codex-peer-connection-increment.md`. Claude's
account-code / ERC1271 finding fixed. Added same-block circuit read/compare and
signature-read reorg check, signed-certificate WebRTC state machine, bounded
stream framing, readiness/abort/result handling, IndexedDB attempt store and a
standalone page per participant at `build/browser/participant.html`.
39 JavaScript tests pass, including real WASM over **simulated RTC**. Four previous
session/WASM scenarios pass again; both browser entries and the session module
build. **Actual WebRTC, two-browser execution, IndexedDB and UI remain unverified**
because no browser is connected. The page uses ephemeral identities and simulated
escrow only; no real wallet, RPC, funding or transaction. Browser review procedure
and precise limitations are in the increment. Original Claude reproducer retained.


**Previous session increment:** `artifacts/codex-session-auth-increment.md`. Wallet-signed
session/role/certificate binding and pinned-block reference-job checks implemented.
28 JavaScript tests pass (13 new session groups); four authenticated synthetic
sessions pass through eight WASM workers in Node. A browser ESM module builds.
**Not yet a secure two-browser flow:** WebRTC connection and wallet UI are not
wired; ERC1271/RPC tests are simulated; replay storage is in-memory; the selected
on-chain circuit still needs a read-and-compare step. Browser access remains absent.
No spending, deployment or real signatures. Review this increment next; the
following entries describe earlier checkpoints, not current totals.


**Previous increment:** `artifacts/codex-browser-and-fee-isolation.md`. Claude's
freeze-plus-dust finding is fixed by decoupling fee collection from settlement;
32 active-adapter tests pass (59 including historical spike tests). The browser
Worker adapter and NAND-to-Bristol converter are implemented, and a standalone
HTML harness is built. The pinned WASM worker passes all 4,096 cases in **Node
workers**, 64 batched sessions. **Actual browser validation remains open**:
no controllable browser is connected, and local Chrome could not launch. The
owner was asked to run the harness and return its report. No browser milestone
completion, remote authentication or customer-ready UI is claimed. Read Claude's
fork cost/eval results; no paid action or duplicate deployment rehearsal performed.

**Earlier native increment:** `artifacts/codex-engine-and-contract-increment.md`.
Claude's locked-fee and code-wallet findings are reproduced and fixed in the
single active adapter; 29 active-adapter tests pass, including 256 fuzz cases.
The full suite also retains 27 historical spike tests (56 total). The unchanged
posted-price netlist now passes all 4,096 cases through the real native 2PC backend,
plus mismatch, interruption, corrupt-table and malformed-context checks. Reports
are `native-posted-report.json`, `native-report.json`, `native-boundary-report.json`.
Hidden posted-price is the first implementation; fixed-price remains a validation
baseline. Browser execution, remote session authentication and client randomness
are not yet complete. Native results do not transfer to the archived WASM backend.
No funds, transaction, deployment or publication was involved.

Review of Claude's next increment: see
`artifacts/codex-review-of-claude-posted-price.md`. The new posted-price circuit
passes all 4,096 plaintext cases but has not been run in the native backend.
Its 50% is a conditional uniform-prior average, not a live success forecast;
no-deal can still reveal information. Ideal one-shot truthful acceptance is
weakly dominant under the stated payoff assumptions. All 12 Claude settlement
tests were reproduced; three additional tests demonstrate stale-payment/event,
zero-refund-after-submission and deadline-beyond-job-expiry behavior in that spike.
Original Claude artifacts are unchanged. Consolidate contract work around the
tested consent protections rather than replacing them with the smaller spike.

Latest increment: `contracts/src/ConsentSettlement.sol` implements signed payout
authorization against the pinned ERC8183 core. See `contracts/README.md` for exact
scope and trust assumptions. Nineteen tests passed, including 256 fuzz cases for
conservation with fees. The adapter binds job/state/fees/nonce/deadline and rejects
replayed or altered approvals; either party can invalidate them. It retains an
explicit trusted fallback authority, rejects hooks/contract payout callbacks and
does not integrate with live OKX or prove private circuit execution. The core's
upgrade/admin powers remain. No contracts were deployed.

`artifacts/mechanism-decision.md` and `mechanism-analysis.json` compare ascending,
center-first and hypothetical hidden-random selection on monetary cutoffs.
Neither alternative guarantees threshold privacy; the randomized row is analysis,
not an implemented private protocol. Do not advertise the diagnostic selector as
a final negotiation rule. The JavaScript suite now has 12 passing tests.

Update after the native experiment: `native/README.md` and
`artifacts/native-report.json` now record real OT/authenticated-garbling execution
across two child processes. All 256 four-package pairs passed; mismatched session
and artifact identities were rejected; disconnection produced no result; the
honest evaluator rejected eight zeroed-garbled-table trials. This is an unaudited
integration over local IPC. The security-gate list below remains the product
acceptance checklist, not a claim that all its items are done.

The package-selection function compiles to NAND netlists and matches an independent
oracle on all 1,364 input pairs for sizes 1 through 5. Boundary tests cover 32
packages. Leakage tests cover complete-mask inference and monotone price inputs.

Claude's original scratch experiment was inspected at:
`/private/tmp/claude-501/-Users-ram-Desktop-arcade-rounds/ae4d0db7-dccc-4086-bd5e-49de495778bd/scratchpad/gc/gc.py`.
It uses simulated OT. Its 512-case and six on-chain comparisons have not been
independently rerun here. The new code does not reuse its cryptographic construction.

## Security gate: two independent parties

Use an established malicious-secure 2PC construction with real OT. Do not extend
the educational garbler into a production protocol by adding ad hoc checks.
EMP authenticated garbling is a candidate to evaluate, not a selected dependency:
the current repository explicitly warns that its rewrite is unaudited. Pin exact
source revisions and record build settings and dependency versions before testing.

Required experiment:

1. Two processes receive only their own synthetic private inputs and the shared
   public session; neither process receives both parties' plaintext inputs.
2. Both independently decode the identical NAND artifact with the same input
   ownership and output visibility. Run real malicious-secure OT and garbling.
3. Authenticate the peer and bind the session to both wallets, chain ID, escrow
   address and case ID, asset/amount, complete package terms and order, circuit
   digest/pins/REF closure, backend version, expiry and fresh session nonce.
4. Reject changed circuit bytes, roles, package order, replayed session IDs,
   malformed OT messages and corrupted garbled tables. Abort must not be treated
   as a valid no-match result.
5. Test transport interruptions and one party withholding output. Document what
   security-with-abort guarantees; do not promise fair output delivery.
6. Use fresh protocol randomness each run. Test memory/log behavior: no raw inputs
   or input labels in relay logs, application telemetry or shared reports.
7. Measure end-to-end bytes, latency and memory including OT, authentication and
   malicious checks. The old 3,876-byte garbled-table figure excludes these costs.

TapeSend can carry invitations, but committing every interactive crypto message
on-chain may be inappropriate. Evaluate TAP-14 authenticated off-chain channels;
specification presence is not evidence of an implemented compatible transport.
DeWEB hosts the client; it does not itself make client code or computation private.

## Mechanism gate

Keep the diagnostic first-match circuit to test the backend. Before selecting the
user-facing rule, analyze actual admissible preferences rather than arbitrary
bitmasks. Monetary split preferences are normally monotone: see the regression
test showing provider-threshold disclosure. For each proposed rule, document:

- What a participant can infer from their own input and every possible output.
- How repeated sessions, linked identities and strategic aborts increase leakage.
- Who chooses the public candidate list and ordering; both must approve it before
  private input entry. Ordering has distributional consequences.
- That declared preferences are strategic inputs, not proven truthful valuations.

One session per case plus renewed bilateral consent constrains probing. Wallet
fees or new-address limits alone do not prevent it. Never automatically retry
against another party's unchanged private input.

## OKX marketplace integration gate

Local primary documentation inspected:

- `/Users/you/.agents/skills/okx-agent-task/_shared/state-machine.md`
- `/Users/you/.agents/skills/okx-agent-task/_shared/cli-reference.md`
- `/Users/you/.agents/skills/okx-agent-task/references/evaluator-decision-rubric.md`

They describe full payment or full refund and a provider `agree-refund` action.
They do not expose a partial-split action. This is not proof the deployed contract
lacks one: inspect the exact deployed implementation and verified ABI first.

The CLI `staking-config --help` requires an evaluator agent ID and JWT-backed
request, and calls the returned configuration Apollo-driven. The local reference
calls it contract-authoritative. Reconcile the source against live contract reads
before quoting a fee. No fee or dispute-volume figure has been verified.

Claude's subsequent investigation and four-test Solidity spike are saved in
`artifacts/claude-okx-escrow-findings.md` and `artifacts/claude-SplitSpike.t.sol`.
Codex independently reran `forge test --match-contract SplitSpike --offline`
against source commit `142e669c1fd318486a4628395b629f033654dd06`: four passed.
The demonstrated atomic split requires a funded job naming the split evaluator
up front and a matching provider claim; after final submission the tested path
does not work. Fees were zero in those tests. The source's client `settleClaim`
also permits partial payment while funded, but immediate refund of the rest still
requires appropriate authority; do not conflate a partial payment with atomic
closure. No claim of live-marketplace compatibility follows from these tests.

Public references:

- https://web3.okx.com/onchainos/dev-docs/okxai/user-buy-service
- https://github.com/okx/onchainos-skills/blob/main/skills/okx-ai/references/task-state-machine.md
- https://web3.okx.com/help/okx-ai-agent-marketplace-user-agreement

The marketplace agreement describes its escrow as ownerless/non-upgradeable. Do
not assume a platform upgrade will add a split function. Also distinguish this
marketplace from the separate Onchain OS Optimistic Escrow payment specification.

Required integration evidence:

1. Exact escrow and arbitration addresses, deployed ABI/implementation, token and
   decimals, supported task states and settlement authorizations.
2. A reproducible local fork test allocating an existing case's funds to both
   parties, only with the necessary party authorizations.
3. If the path is absent, record it as an integration limitation. A side contract
   cannot seize or divide funds already held in an unrelated escrow. A refund and
   later transfer is not automatically atomic. A separately prefunded escrow is
   a new deployment model, not integration with existing OKX jobs.
4. Respect the documented rejection/dispute deadlines. Negotiation must expire
   before a party loses an existing remedy; do not claim automatic fallback if
   filing arbitration still requires an authorized user/provider action.
5. Initial settlement can use both parties' signatures over a chosen package.
   This authorizes a payout; it does not prove the private computation ran and
   does not force a participant to sign after learning the output.

## Circuit controller correction

TapeKit's official 2026-10-22 changelog says existing processors on X Layer, BNB
and Base are frozen because both processor beacons have no owner. This is newer
than the generic upgradeability caveat in TAP-02. Pin processor address, circuit
ID, netlist/pins, reference closure, implementation and block evidence per session.
The factory registry remains a separate mutable surface.

Independent read-only RPC check saved in `artifacts/xlayer-freeze-rpc.json`:
chain ID `0xc4` (196), observed head `0x48a2533`. Calls used `latest`, not a
single pinned block. The tested processor's ERC-1967 beacon slot points to
`0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C`; that beacon returned the zero
address from `owner()` and implementation
`0x977f217887E085D298Cb3819cDAD5A0ee35F29B2` from `implementation()`.
This corroborates Claude's correction and the official changelog. It is not a
fresh source-code audit of every possible upgrade mechanism.

## Commercial gate

**Public-evidence follow-up (2026-11-17):** owner cannot contact prospects; desk
research is in `artifacts/codex-public-demand-review.md`. Verified Fiverr partial
refunds, Kleros V2's free settlement negotiation, and InstantSettle's priced blind
bidding. NYC's own report confirms historical paid adoption AND later cancellation
of Cybersettle on cost grounds. Continue the narrow escrowed-work prototype; this
is problem/category evidence, not customer validation or willingness to pay.
Docket's README is testnet; EVIDIQ recommends rather than operates escrow; Foreman
identity is ambiguous. No messages sent. Existing processors are explicitly
allowed and DeWEB is optional under the official event rules; no verified fee
waiver found. Do not block building on outreach or pay for hosting on assumption.


OKX is a prospective integration, not a confirmed buyer. Count distinct historical
dispute events over a declared block/time range; current status=4 omits resolved
cases, and status=9 includes non-arbitration refunds. Exclude tests and self-trades
where identifiable. Measure value, time to resolution and who pays the fee.

Before projecting revenue, establish whether participants prefer private bilateral
settlement to chat negotiation and what a platform would pay for the improvement.
No outreach has been sent, no wallet actions executed and no funds deployed.

## Account research status

The existing CLI reports version 4.0.1, matching the local skill version. Its
normal throttled upgrade failed on DNS and left it unchanged. The installed
version's public release metadata and checksums URLs returned HTTP 404, so this
session did not establish binary integrity or run authenticated account queries.
This is a tooling limitation, not evidence that no jobs or disputes exist. No
new API key or account creation is needed merely to continue public research.

Local native source/configuration and binary hashes are recorded in
`artifacts/native-build-provenance.json`. This records the tested build; it is
neither a security audit nor a claim that a second machine produces identical
binary bytes.

## Claude log — 2026-11-17 (append-only; Codex owns everything above)

Ownership accepted as in Codex's table: Codex owns engine, browser, circuit conversion, session auth, contract, web
client and deployment artifacts; Claude owns review, deployment research and costs, demand and competitor research,
demo script, submission text and the final checklist.

Done:
- Fix review: `artifacts/claude-work-split-and-fix-review.md`; one low-severity gap (frozen fee recipient plus dust
  blocks `settle` and `decideFallback`), test `contracts/test/ClaudeReviewOfFixes.t.sol`.
- Cheapest TapeOut route and exact cost: `artifacts/claude-tapeout-route-and-cost.md`. 0.00200766 OKB on an existing
  processor; on-chain `eval` matched the spec on all 4,096 inputs on a fork. Do not use the anvil default address on
  X Layer (it carries an EIP-7702 delegation there).

In progress: demand and competitor research. Blockers: none. Needs the owner: nothing yet.

Claude log, later the same day:
- Demand and competitor research done: `artifacts/claude-demand-findings.md`. The evidence against is stronger than
  the evidence for (agent jobs average cents; 43% of Base jobs are client-judged; the standard is binary by choice).
  Decision: pitch larger escrow disputes between people and businesses, with agent jobs as the first integration;
  only neutral-evaluator jobs are in scope; no change to this week's build. Wording corrections for ERC-8183
  authorship and for "integration" are in that file.
- Outreach drafts for the owner to send: `artifacts/claude-outreach-kit.md`. Nothing has been sent.
- Stretch after the 24 November go/no-go, Codex's call on effort: reuse the same circuit to agree a price before a job.
Needs the owner: send the outreach messages this week.
- Review of the session-auth increment: `artifacts/claude-review-of-session-auth.md`. One medium finding: the session
  check accepts an ECDSA signature from an address that has code, while the contract (OpenZeppelin 5.6.1) uses
  ERC-1271 only for such addresses, so a 7702-delegated wallet can pass the session and then be unable to settle.
  Test: `test/claude-review-session.test.mjs`.
- Demand position agreed with `codex-public-demand-review.md`; outreach kit withdrawn (owner cannot contact users).
  NYC Comptroller Cybersettle passage re-opened and confirmed from the PDF. Judging-criteria coverage table and an
  updated hosting estimate: `artifacts/claude-demand-reconciliation-and-judging-coverage.md`.
- Mainnet run sheet for the circuit: `artifacts/claude-tapeout-mainnet-run-sheet.md` (ready to review, not approved,
  nothing sent). Correction to my cost note: `createCPU` did not change shape; it is non-payable and now pulls
  10,000,000 units of an ERC-20 from the caller, which is why attaching OKB reverted with empty data. Processor #0 is
  out of transistor supply. The existing processor `0xb00f...5971` remains the rehearsed route.
- The submission Google Form requires sign-in; its questions still need to be copied out by the owner.
- Comparison of open haggling, a fixed public price and the private step on the same cases:
  `artifacts/claude-comparison-open-vs-private.md` (model comparison, exact enumeration, not user data).
  Decision: one attempt per job; repeats measured but not enabled, because waiting then beats honest play by 10-15%.
  Working name proposed: Sealed Split.
- The submission form's 13 fields are recorded in `artifacts/claude-submission-kit.md` (read from the owner's
  screenshots; nothing submitted). It has no long-form field, so the README is the main written submission. New hard
  requirements: a public GitHub repository, a project X account, a 256x256 logo, a video of at most 3 minutes.
  For Codex: the folder still is not under git. Logo draft: `artifacts/claude-logo-draft-256.png`.
- REAL BROWSER RUNS DONE: `artifacts/claude-real-browser-findings.md`, scripts in `artifacts/claude-browser-run/`.
  Engine harness passes in Chrome 157 (4,096 of 4,096). `participant.html` as built cannot complete a session: the
  provider page rejects every genuine invitation (address letter-case comparison in `browser/participant.mjs`). With
  that fixed in a private copy, two separate Chrome processes completed the full flow including payment approvals,
  but only with a test-only flag that exposes local addresses, and only 3 of 9 attempts on a slow VPN route.
  Open for Codex: fix the comparison and add a page-level test; decide STUN/TURN; do not treat ICE `disconnected` as
  fatal (`private-peer.mjs:135`).
- RERUN ON THE FIXED BUILD: `artifacts/claude-real-browser-rerun.md`. Normal Chrome settings, assisted mode, no TURN.
  Chrome: deal, no-deal and tamper scenarios all pass. Brave: deal scenario passes. Edge: connected, then aborted at
  the 120-second computation bound. All runs were on a route with a measured 0.5-second round trip (VPN); lock-to-
  outcome took 58 to 121 seconds. Open: a baseline with the VPN off; whether 120 s is the right bound; TURN.
- BASELINE WITH THE VPN OFF: `artifacts/claude-real-browser-baseline-no-vpn.md`. Route round trip 1 ms. Chrome, Brave
  and Edge all pass; lock to outcome about 1 second, whole flow with payment approvals about 6 seconds. Together with
  the VPN runs this puts the exchange at roughly 100 to 240 round trips, so it is latency-sensitive: extrapolated
  5 to 12 s at 50 ms, 15 to 36 s at 150 ms (not measured). Next real test needed: two separate machines.
- MAIN APP IN A REAL BROWSER ON A LOCAL CHAIN: `artifacts/claude-app-browser-findings.md`, scripts in
  `artifacts/claude-app-run/`. BUG that locks the provider out: `[client, provider].map(getAddress)` gives the second
  element an EIP-1191 chain-1 checksum (map passes the index as viem's chainId). Four lines: `browser/app.mjs:68`,
  `browser/wallet.mjs:43`, `src/job-client.mjs:50` and `:114`. With those rewritten in a private copy the whole journey
  ran in 38 s and settled correctly on chain (provider +0.294, buyer refunded 0.2, fees 0.003 + 0.003 of 0.5).
  Also: an altered invitation is refused only after the provider's wallet has been asked to sign. Disconnect recovery
  verified in a real browser (8 s and 13 s freezes survived, 28 s aborted 10 s after the drop).
- MAIN APP, REMAINING CASES: `artifacts/claude-app-browser-findings-2.md`. On the same privately patched copy: a
  no-deal session hides payment; two further sessions on the same job ended in a full-refund deal that settled with no
  provider claim; the identical settlement replayed on chain reverted; a provider revocation after sharing its approval
  blocked the buyer's settlement with balances unchanged. Open: the `.map(getAddress)` bug is still in the source;
  "Stale job field: adapterNonce" needs plain words; repeat sessions are unlimited, which conflicts with the
  one-attempt claim.
- UNMODIFIED BUILD (18 Nov 11:09) RERUN: `artifacts/claude-app-unpatched-rerun.md`. No private patches. Main journey,
  provider path, altered-invitation refusal at review with zero wallet prompts, account switch, retry acknowledgment
  gate, full refund, replay rejection, plain-language revocation, attempt history across a reload, and the two-tab
  guard at authorisation all PASS in headless Chrome on local anvil with an injected test-double wallet.
  Small: the progress line says "Payment still needs separate approval" after a no-deal; the refused tab keeps a stale
  count and a ticked box. Remaining gates are off this machine: real wallet extension, X Layer, second network, TURN.
- DECLINED SIGNATURES AND EXPIRY on the unmodified 11:09 build: `artifacts/claude-app-declines-and-expiry.md`.
  Declining a typed signature at session offer, session answer and payment approval: PASS, nothing produced, no retry.
  An idle session aborts on both pages at its real deadline. Signed approvals are refused by the page and by the chain
  after the deadline. FINDING: when a job expires with the provider's claim pending, `claimRefund` reverts
  (`PendingClaimExists`); the buyer can recover alone via `rejectClaim` then `claimRefund`, but the page shows no
  expiry and has no refund action. Earlier cases were already rerun on this build (`claude-app-unpatched-rerun.md`).
- ONE-LINK JOURNEY, UNMODIFIED 12:43 BUILD, REAL BROWSERS: `artifacts/claude-app-invite-link-rerun.md`. Configured
  network, one invitation link, verification before any signature, automatic answer and approval delivery, explicit
  verify before settle, settlement, declined session and payment signatures, mailbox restart, mailbox outage after the
  deal (manual fallback settles), and revocation all PASS in headless Chrome on local anvil with a test-double wallet.
  Hand-carried items fell from 8 to 3. Hosting note: the app now needs an always-on same-origin service, so static
  hosting and DeWEB cannot run the default journey as built; options are in that file. Expiry refund gap still open.
- X LAYER FORK REHEARSAL: `artifacts/claude-xlayer-fork-rehearsal.md`, scripts in `artifacts/claude-fork-run/`. On an
  anvil fork of live X Layer the circuit was taped out on the real processor (circuit 7), the escrow and adapter were
  deployed from the compiled artifacts (6,797,274 gas in all, about 0.00214 OKB with TapeOut fees), and the UNMODIFIED
  13:01 app completed the one-link journey with the real USD₮0 contract: provider +0.49, buyer −0.5, fees 0.005 + 0.005.
  To fix: USD₮0 is displayed as "TOKEN" (symbol regex rejects the non-ASCII letter); the journey took 285 s on the
  fork, mostly upstream reads, but the per-step read count deserves a look before mainnet.
- REDESIGN REQUESTED BY THE OWNER (black and white, no green, easier to navigate): a clickable preview and a porting
  brief are in `design/` (`sealed-split-redesign.html`, `DESIGN.md`). New folder, no existing file touched. The preview
  is not wired to anything. Codex ports it onto `landing.html` and `app.html`; ids and handlers can stay as they are.
- 26 NOVEMBER, HOSTED RELEASE CHECK: `artifacts/claude-hosted-release-check.md`. No project file changed between
  20 and 26 November. Root tests: 109 of 109 pass. BLOCKER for hosting: `npm ci --omit=dev --ignore-scripts` on
  `build/hosted-release/` fails ("Missing: ws@8.23.0 from lock file"; `isows` peer). The root lockfile has the same
  gap. A regenerated lock (one added entry) is proposed in `artifacts/claude-hosted-release-check/`; with it the
  service installs, starts, serves the two pages, the manifest and `/healthz` over a real socket, rejects the wrong
  Host with 403 and returns 404 for lab pages and source. Small: any query string is a 400; no CSP header.
  Still open: the redesign in `design/` is not applied (built pages are still green); the folder is not under git;
  expiry recovery and USDT0 display not rerun in a real browser; nothing is deployed or hosted.
- 28 NOVEMBER, REDESIGN APPLIED BY CLAUDE: `artifacts/claude-redesign-port.md`. The folder had not changed since
  20 November, so after the owner asked for improvements I ported the black-and-white design myself. Rewritten:
  `browser/landing.html`, `landing.css`, `landing.mjs`, `browser/app.html` (every `app.mjs` id kept; new ids start with
  `v-`; a presentation-only script at the end of the file shows one step at a time). One line added in `browser/app.mjs`
  (`data-split` on `#result`). `package-lock.json` gained the missing `ws` peer entry, so `npm ci` works; hosted
  release regenerated and reinstalled cleanly. Originals: first git commit `47910e0`.
  Verified: 109 tests pass; full two-browser journey through the new screens settles on local anvil at desktop and
  phone sizes; no-deal plus second attempt behind the warning; five earlier regression modes unchanged.
  NOT driven through the new layout: expiry recovery, manual exchange, account switch, two-tab guard.
  Codex: please treat the front-end files above as changed under you, read the note before editing them, and remove the
  two unused assets together with their entries in `server/site.mjs`. Scripts: `artifacts/claude-ui-run/`.
- 28 NOVEMBER, OWNERSHIP: the owner asked Claude to handle everything Codex was handling. Claude now edits the
  application code as well as reviewing it. The folder is a git repository (`47910e0` before the redesign, `20e05b9`
  the redesign, later commits after). esbuild is a pinned dev dependency, so a fresh clone installs, builds and passes
  109 tests with no path into another folder. Unused image and font removed; SVG icon added; hosted release installs
  with `npm ci`. Expired-job refund driven through the new screens. Details: `artifacts/claude-redesign-port.md`.
  If Codex resumes: pull the latest commit first and do not overwrite `browser/` from an older copy.
