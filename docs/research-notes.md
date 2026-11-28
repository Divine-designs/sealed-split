# Research notes (the README until 28 November 2026)

Kept as written during the build. It records the experiments, the mechanism findings and the evidence plan in detail.
Paths such as `browser/README.md` and `HANDOFF.md` are relative to the repository root. The current overview is the
root `README.md`.

Research prototype for the X Layer TapeOut hackathon. The technology direction is
private two-party execution of a shared TapeOut circuit. The commercial application
is consensual settlement before escrow arbitration for newly configured jobs.
Customer demand remains unverified.

**Local preview:** after `npm run browser:build`, serve `build/browser` and open
`/` for the Sealed Split product landing page. “Open prototype” leads to
`/app.html`; the exhaustive engine harness is at `/engine.html`. The homepage
example is an explicitly labeled illustration, not private computation.

The current browser app covers job creation, budget and funding, authenticated
private negotiation, separate payout approvals and settlement. See
[the local walkthrough](../browser/LOCAL-DEMO.md). Claude independently completed
local-chain one-link settlements on the unmodified 18 November 12:43 build using
an injected test wallet; see `artifacts/claude-app-invite-link-rerun.md`. Automatic
message delivery and outage fallback passed. New expiry recovery controls still
need a browser recheck. Real wallet extensions and separate-network connectivity
remain unverified.

Claude also completed the journey against an X Layer fork at block 76,235,472,
using the fork's TapeOut processor and USD₮0 token contract. See
`artifacts/claude-xlayer-fork-rehearsal.md`. No public-chain deployment or real
funding occurred. The newer token-label fix and expiry recovery controls still
need their browser reruns; fork compatibility is not live-network validation.

**The lab now includes an unaudited native two-party computation experiment using
EMP authenticated garbling and real OT. It is not a production private client or
a deployed escrow.** The test harness knows both synthetic inputs; each native
child receives only its own input. No real customer information or money belongs
here. The JavaScript experiment remains a plaintext reference.


## Usable journey increment

The operator can serve a public deployment manifest through the local preview:
`npm run preview -- --deployment build/local-deployment.json` (port 4174).
Generate and confirm that local deployment using the walkthrough first. Users
check the configured network rather than paste JSON. A buyer shares one invitation
URL; the provider verifies the job and signs the session, and the answer is
exchanged automatically. Signed payment approvals also travel through that
channel, with separate verification and transaction confirmation retained.

The same-site mailbox stores encrypted, immutable messages with a 30-minute TTL.
The key is in the URL fragment, not the HTTP request. Wallet signatures and
job-state checks remain essential; encryption does not establish counterpart
identity. Computation still uses WebRTC, so this does not solve TURN availability.
The included server is loopback-only development infrastructure, not a public
hosting release. Claude has exercised its HTTP listener and the one-link journey in local Chrome
with test wallets. Public hosting and extension-wallet behavior remain unverified.

Expired jobs now offer a reviewed buyer recovery flow. Pending claims are rejected
first, then the refund is separately reviewed and confirmed. The app can recover
public claim details from a verified transaction receipt after a reload. Final
submissions respect the on-chain evaluation grace period. These controls have
JavaScript and local-EVM coverage; their real-browser rerun is still pending.

## Hosted rehearsal release

`npm run release:prepare` builds the browser pages and creates
`build/hosted-release/`. This is a release candidate, not a deployed service.
It includes only the landing page, application, their assets, the server/runtime
sources and locked runtime dependencies. Engineering harnesses, private keys,
research artifacts and deployment manifests are excluded. `RELEASE-SHA256.json`
records file hashes for review; it is not a signature or security audit.

From that release directory, install with `npm ci --omit=dev --ignore-scripts`.
Start with a separately supplied, confirmed deployment file:

```sh
PUBLIC_ORIGIN=https://YOUR_DOMAIN DEPLOYMENT_FILE=/path/to/confirmed-deployment.json npm start
```

The origin must be HTTPS with no path or URL parameters. The deployment must use
chain 196 and a participant-reachable HTTPS RPC. The manifest is served publicly:
it must contain no secrets or private RPC credentials. A valid shape is not proof
of deployed contracts; the browser still checks the chain. Never substitute the
fork's circuit ID or deployment addresses for confirmed live addresses.

The service listens on `127.0.0.1:8080` by default. Terminate HTTPS at a controlled
reverse proxy and preserve the public Host header. Container platforms may need
`HOST=0.0.0.0` and their assigned `PORT`; restrict direct access to the HTTP port.
The service does not terminate TLS or trust `X-Forwarded-Host`/`X-Forwarded-For`.
Health checks use `GET /healthz` with the configured public Host. Configure TLS,
health requests and forwarding explicitly in the hosting platform.

Run exactly one instance while rooms are memory-only. There are at most 64 rooms,
four immutable encrypted slots per room, a 180,000-byte message limit and 30-minute
expiry. Restarting the process loses open invitations. Existing signed approvals
can still be exchanged manually if participants retained them; a lost initial
invitation requires a fresh reviewed session. Do not autoscale or use independent
serverless replicas without adding shared storage and retesting consistency.

Request limits use one-minute windows: 6,000 globally, 1,200 per socket peer,
eight room-creation requests per peer, and 1,024 tracked peers. Behind a proxy,
participants may share the same peer quota. Configure complementary edge limits;
these bounds are not proof of protection against distributed denial of service.
Rejected requests return 429 with a retry interval. Request bodies, idle sockets,
header sizes and connection counts are bounded. The server emits startup/shutdown
messages but no application access logs. Proxy/provider logging is separate and
must exclude authorization headers, bodies and sensitive URL data.

Before publication, rehearse the HTTPS proxy and health endpoint, the two-browser
flow, capacity/rate errors, an interrupted connection, restart loss and the manual
fallback. Verify that engineering pages and unrelated files return 404. Use real
wallet extensions and two networks, including relay-only TURN testing. The mailbox
exchanges invitations and approvals; it does not relay private computation.

Validation here: 109 JavaScript tests pass, including the hosted Fetch handler and
Node HTTP bridge using in-process streams. Browser builds and release packaging
pass. A clean install is still unverified: the offline npm cache lacked `ws`, and
the network attempt failed resolving `registry.npmjs.org`. No public HTTPS service,
proxy, clean installed runtime or hosted browser flow was tested in this environment.

## Evidence plan: why choose private settlement?

**Target buyer hypothesis:** an escrow product operator with recurring disagreements
about partially completed work, while the escrow still permits partial payment.
Our current adapter requires a funded job before final on-chain submission and
must be selected at job creation. It cannot retrofit arbitrary existing disputes.
The participants benefit only if private acceptance choices are worth the added
coordination and possible missed agreement. That preference is not established.

The primary benchmark is an ordinary visible split proposal, counterproposal and
explicit acceptance on the same eligible job. Compare the same amount, fees,
wallets and fallback conditions. Existing partial-settlement alternatives include
[Kleros Escrow](https://docs.kleros.io/products/escrow) and
[Fiverr partial refunds](https://help.fiverr.com/hc/en-us/articles/37552942505105-Partial-refunds),
whose eligibility rules differ. [InstantSettle](https://instantsettle.co.uk/sendbid/)
is a closer blind-negotiation comparison, with a different selection rule.
Neither blockchain settlement nor hidden offers alone is our innovation claim.

Run a repeatable local comparison with these explicitly synthetic cases:

| Case | What the comparison must establish |
| --- | --- |
| One mutually acceptable split | Plain negotiation can find it; one independent four-option draw succeeds with probability 1/4. Record misses rather than hide them. |
| Three mutually acceptable splits | Single-draw success is 3/4; measure the extra interaction cost alongside that benefit. |
| No shared acceptable split | Both routes reach a clear unsuccessful outcome without moving funds. |
| Rejected signature or revoked approval | No stale consent pays; recovery is understandable. |
| Disconnection or expired session | Interrupted execution is distinguishable from disagreement, with no automatic retry. |

Record completed settlements and attempts separately, elapsed time, manual actions,
wallet prompts, signature refusals, recovery, gas, and what each participant can
infer from the output. Preserve failures and distinguish deterministic checks
from randomized samples. One scripted run is not a success-rate estimate. Retries
change incentives and disclosure, so report them separately from single attempts.

**Commercial test:** a fixed fee per completed consensual settlement is a pricing
hypothesis. Show it alongside gas and compare it with the buyer's existing process;
account for relay/hosting, RPC and support costs. Do not treat counterpart-to-
counterpart escrow transfers as revenue. Distribution would require integrations
with escrow operators who already bring both parties, rather than acquiring two
new marketplaces of users. No such partnership or willingness to pay is confirmed.

Before claiming demand, obtain independent usage or explicit feedback comparing
this experience with ordinary negotiation. Until that evidence exists, describe
benchmarks as technical/usability evidence only. If participants prefer the visible
proposal or do not value private acceptance, the commercial case remains weak;
more visual polish or stronger cryptography does not change that finding.

## Run

Requires Node.js 22 or later. Session authentication uses pinned viem dependencies.
See `artifacts/codex-session-auth-increment.md` for local dependency provenance.

```sh
npm ci --ignore-scripts
npm test
npm run experiment
```

For the native protocol experiment and its recorded results, see
[native/README.md](../native/README.md). The recorded run passed all 256 four-package
input pairs, rejected mismatched session/circuit identities, returned no result
after peer disconnection, and rejected eight zeroed-garbled-table trials.

The newer `posted` profile now runs Claude's 39-gate hidden posted-price circuit:
all **4,096 acceptance/random-input combinations** pass through the native
two-party backend. Each party receives its own six inputs only. Run
`npm run native:posted`; see [the report](../artifacts/native-posted-report.json).
This is the chosen first implementation, not a claim of optimal settlement or a
50% real-world success rate. A fixed-price comparison remains part of validation.

The app permits fresh attempts after a local retry warning. It records authorized
sessions per wallet and job in this browser, including failed connections after
authorization. That count excludes other profiles, cleared storage and historical
sessions before the counter existed. It is not a global one-attempt policy.
Retries may reveal more information and change incentives; do not describe the
rule as unconditionally truthful or as hiding everything on a no-deal result.

The experiment writes `artifacts/selector-4.tapnet.hex` and
`artifacts/experiment.json`. The hex file contains raw TAP-02 netlist bytes; pin
counts are in the report and are not encoded into those bytes. It has not been
taped out or compared with an on-chain execution.

## Original diagnostic baseline

- Public rule: select the first mutually acceptable package in a pre-agreed order.
- One private acceptance bit per package per party in the intended protocol.
- NAND-only TAP-02 compiler for 1–32 packages, independent plaintext decoder and
  evaluator, and fail-closed rejection of unsupported REF/LATCH records.
- Output is a deal bit and one-hot package choice; no match is all zeroes.
- Domain-separated SHA-256 artifact identity binds pin counts and netlist bytes.
  This identifies an artifact; it does not authenticate its execution.
- Exhaustive function comparisons for 1–5 packages (1,364 pairs), plus boundary,
  malformed-netlist, output-inference and monetary-threshold checks.

The four-package artifact uses 42 NAND gates / 294 bytes. Its eight inputs are
Alice's four acceptance bits followed by Bob's four. Its five outputs are
`[dealFound, package0, package1, package2, package3]`.

## Findings about the original diagnostic baseline

1. Midpoint disclosure algebraically reveals the other submitted price.
2. Package matching avoids that particular equation, but still leaks what follows
   from the selected package and the selection order.
3. No match means the counterparty rejected every option you accepted. If you
   accepted everything, you learn their complete rejection mask.
4. For four packages, the unrestricted Boolean-input analysis has 48 reachable
   `(own input, output)` views, of which two uniquely identify the other mask.
   These counts are not probabilities of real-world privacy loss.
5. Economic structure can make leakage much greater. With splits sorted by
   increasing provider payout, a provider accepting every amount above a minimum
   and a buyer accepting every amount below a maximum, first-match reveals the
   provider's minimum tick on every successful match. Do not ship this ordering
   as a way to hide both reservation amounts.

This first-match rule is a diagnostic baseline, not an approved final negotiation
mechanism. Multidimensional packages or a different agreed ordering require their
own leakage and incentive analysis. Neither is automatically private or fair.

## Next acceptance gates

The consent adapter is in [contracts/README.md](../contracts/README.md):
an undeployed EIP-712 consent adapter tested against the pinned ERC8183 source.
Its 32 active-adapter Solidity tests passed, including 256 randomized conservation cases. Both
parties authorize a precise payout; signatures do not prove private execution.
A trusted fallback evaluator retains explicit complete/reject authority.
Direct-payment fees can now be forwarded to the immutable fee recipient, and
smart-wallet providers can be paid without the former blanket code rejection.
Payout callbacks have reentry and rollback tests. Nothing has been deployed.
Fee collection is now a separate call, so a frozen fee recipient cannot prevent
the principal settlement. See the additional fee-freeze regressions.

The browser research harness is in [browser/README.md](../browser/README.md). It uses
an integrity-pinned published WebAssembly worker. The standalone HTML builds.
Independent browser reports are listed in [HANDOFF.md](../HANDOFF.md); Node-worker
results must not be presented as browser validation.

The [negotiation review](../artifacts/mechanism-decision.md) compares three rules and
shows why none warrants a blanket threshold-privacy promise. Run
`npm run mechanism:check` to reproduce the public-output analysis. The JavaScript
suite now has 109 passing tests, including wallet/session authentication and local
retry history checks.
The original first-match circuit is retained as a diagnostic baseline.

See [HANDOFF.md](../HANDOFF.md) for the security protocol, integration evidence and
commercial checks required before this can become a product. The previous arcade
repository and Claude's scratch garbling experiment have not been changed.

Claude's escrow investigation is in
[artifacts/claude-okx-escrow-findings.md](../artifacts/claude-okx-escrow-findings.md).
Its four tests were independently rerun and passed. They establish a configured
pre-final-submission split on the tested ERC-8183 source, not an integration with
the unidentified live OKX marketplace contract.

Sources: [TAP-02](https://github.com/TapeOutProtocol/TAPs/blob/main/TAPs/TAP-02.md),
[TapeKit](https://github.com/TapeOutProtocol/TapeKit),
[EMP AG2PC](https://github.com/emp-toolkit/emp-ag2pc),
[InstantSettle](https://instantsettle.co.uk/),
[Smartsettle](https://info.smartsettle.com/resources/articles/ways-to-use-smartsettle/).

Session authentication is documented in
[the session increment](../artifacts/codex-session-auth-increment.md). Synthetic
wallet approvals, job-state checks and WASM integration pass locally; actual
browser transport, persistent replay storage and the wallet UI remain open.

The [participant connection lab](../artifacts/codex-peer-connection-increment.md)
builds as `build/browser/participant.html`: separate pages own their own temporary
identities and private masks. Its state machine passes with real WASM and simulated
RTC in Node. Real browser, DTLS and IndexedDB execution still need validation;
this is a simulated-job lab, not the complete customer app.


The [payment increment](../artifacts/codex-payment-flow-increment.md) adds precise
payout review and separate payment approval. Two local EVM integration tests run
real WASM and JavaScript signatures through the reference escrow, including prior
payments and fees. The participant page now exchanges test payment approvals;
it still has no live wallet, RPC or fund movement. Browser validation remains open.


The [wallet-connected application](../artifacts/codex-wallet-app-increment.md) is now
built as `build/browser/app.html`. It wires real injected-wallet/RPC APIs for the
job-to-settlement journey, with explicit confirmations and a local-only deployment
script. The three cross-language tests pass in Foundry; browser and actual wallet
execution are still unverified. Follow [the local demo checklist](../browser/LOCAL-DEMO.md)
when browser access is available. No production deployment is supplied.


Claude's independent Chrome review passed all 4,096 engine cases and found a
participant invitation bug, now fixed. The [transport update](../artifacts/codex-browser-review-fixes.md)
adds page-handler regression coverage, transient-disconnect recovery and temporary
TURN configuration. No relay service is provisioned; normal-settings connection
validation and the wallet app's browser test are still required.


The [18 November review response](../artifacts/codex-app-review-fixes-2026-11-18.md)
fixes provider-path address handling and verifies buyer invitations before provider
signing. Claude reports same-machine participant success in Chrome, Brave and Edge,
and a full local-chain app journey on a patched copy with an injected wallet double.
The current source needs an unpatched rerun; real wallet extensions and remote
connectivity remain unverified. This is a working prototype under hardening.
