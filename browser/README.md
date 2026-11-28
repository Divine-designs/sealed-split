# Browser engine research harness

This is an unaudited engineering check, not a customer application. It has no
wallet connector, relay, live job or authenticated remote session. It uses only
synthetic inputs. The test orchestrator knows both input sets; each Web Worker
receives only its own private inputs.

## Build and run

```sh
npm run browser:prepare
ESBUILD_MODULE=/absolute/path/to/esbuild/lib/main.js npm run browser:build
```

The current machine's default build tool is the already-installed esbuild 0.27.7
in `/Users/you/Desktop/another-workspace/node_modules`; no files in that project are changed.
The backend needs no npm install script or Emscripten installation for this check.
Preparation verifies the pinned published package and worker hashes; this is not
a reproducible build of the WebAssembly from C++ source.

Open `build/browser/engine.html` directly in a browser. Click **Run eight cases**
first, then **Run all 4,096 cases**. **Download report** saves the visible JSON.

The engine HTML is self-contained, includes the MIT license, and needs no external
network request. Workers use Blob URLs. If a browser blocks file-origin module
workers, serve the directory locally and record that setup rather than disabling
browser security. The local server would host test assets only, not computation.

`build/browser/index.html` is now the public Sealed Split landing page; its
“Open prototype” link leads to `app.html`. The landing page's random draw is an
explicitly labeled illustration, not a private-engine run or wallet transaction.

The exhaustive check uses 64 sessions containing 64 independent copies of the
circuit per session. Each party gets 384 bits per batched test, outputs contain
320 bits. This covers all 4,096 twelve-bit inputs in real protocol execution
without launching 8,192 workers. It is **not 4,096 separate sessions**. The user
protocol is one 39-NAND circuit per session; batching is only a test optimization.
The eight-case smoke check uses single-copy circuits and fresh workers each time.

## What is implemented

- `src/bristol.mjs` converts the strict NAND-only TapeOut artifact into the pinned
  backend's Bristol format and binary layout. Constants are constructed with XOR
  and INV gates, NANDs become AND+INV, and final output wires are copied contiguously.
  A single instance is 85 backend gates; the original netlist remains 39 NAND gates.
- Exhaustive plaintext tests compare original vs converted circuits and batched
  ownership/layout on every input. The WASM test also compares the binary encoding
  with the dependency's independent Bristol parser.
- `browser/engine.mjs` owns worker lifecycle, bounded transport queues, peer/channel
  checks, timeouts, cancellation and output shape checks. It accepts the backend's
  output only when the worker reports a result. It forwards no raw backend logs.
- Each worker runs the unchanged published `emp-wasm@0.3.2` `workerCode.js`.
  The larger `mpc-framework` / `emp-wasm-engine` wrappers are not needed to execute
  our existing TapeOut artifact; using this lower-level dependency avoids another
  circuit-authoring stack. No garbling algorithm was reimplemented here.
- `mode: 'mpc'` is explicit. The published package itself defaults to this path
  because its specialized two-party path has a documented FEQ issue on large
  circuits. Two participants run the general MPC path in this harness.

## Evidence boundaries

`artifacts/browser-build.json` records the built HTML hash and does not claim
browser execution. Claude independently reports all 4,096 harness cases passing
in Chrome; see `artifacts/claude-real-browser-findings.md`. Further reports and
their scope are indexed in `HANDOFF.md`. Codex's own browser/socket access remains
unavailable. Independent test-double wallet runs do not establish real extension
or separate-network compatibility, and the latest app changes need a fresh run.

`npm run wasm:check` executes **the same worker source** through a small Node
worker_threads adapter. This verifies WebAssembly function execution and the
transport adapter without pretending that Node is a browser. See
`artifacts/wasm-node-report.json` for completed case/session counts and measurements.
`npm run wasm:boundaries` tests malformed inputs, a corrupted protocol frame,
transport cancellation and an invalid channel, recorded separately in
`artifacts/wasm-node-boundary-report.json`. A corrupted-frame test is not a proof
against malicious garblers or all protocol attacks.

Existing native EMP results concern another implementation and are not security
evidence for this WASM backend. Both backends and our integration remain unaudited.

## Next integration work

Actual-browser validation, independently loaded participant pages, authenticated
WebRTC transport, persistent attempt storage, and the transaction-approval UI.
The session library now implements wallet-signed terms, job/role/certificate binding
and CSPRNG coin generation; `npm run session:build` bundles it as a separate ESM
module. It is tested in Node with synthetic wallets and simulated RPC, and is not
yet connected to this HTML harness. See the session increment report. Do not use
the harness's synthetic-input orchestrator as a production relay or operator.

Dependency provenance: `artifacts/browser-dependency-lock.json`. Official source:
https://github.com/privacy-ethereum/emp-wasm (MIT, archived; pinned package 0.3.2).

## Independent participant page

`npm run browser:build` also emits `build/browser/participant.html`. Unlike the
single-page exhaustive harness, it owns only one participant's identity/input and
runs one worker. Exchange the provider address, buyer invitation and provider
answer manually between independent browser profiles, then lock choices on both.
The test job and chain responses are simulated and the signing identities are
fresh throwaway keys; it has no real-wallet access and cannot move funds.

The new page uses WebRTC with wallet-signed DTLS fingerprints, current job/circuit
checks, and IndexedDB attempt storage. No STUN/TURN server is configured, so use
one machine or a reachable LAN for the first check. There is no demonstrated
cross-network connectivity. The full browser checklist is in
`artifacts/codex-peer-connection-increment.md`. Browser/DTLS/IndexedDB runtime
validation remains OPEN; passing fake-RTC tests do not close those gates.


## Separate test payment approval

After a matching result, the participant page displays the provider's net payment,
buyer refund, both fees, recipient and expiry. Check the explicit consent box to
sign with the page's temporary test identity, then exchange the public payment
packets and verify the other participant's signature. Both packets must bind the
same result. A session/connection signature cannot stand in for payment consent.

The page stops after verifying test signatures: no provider claim, live RPC
preflight or payment is sent. Real EVM distribution is tested separately in
`contracts/integration/ClientSettlementIntegration.t.sol`. Neither that test nor
a successful bundle build validates this UI in a browser. See the payment
increment for reproduction commands and review boundaries.


## Wallet-connected application

`build/browser/app.html` is separate from both synthetic harnesses. It accepts an
independent deployment manifest and injected wallet, reads actual RPC state and
prepares explicit confirmations for job setup, funding, claims and settlement.
See [LOCAL-DEMO.md](LOCAL-DEMO.md) for the local-only fixture and browser checklist.
The code is built and its modules/integration are tested; no browser, wallet
extension or live RPC journey has yet been validated. It must not be presented
as a successfully deployed app.


## Chrome review and transport update

Claude independently ran the unchanged pinned engine in headless Chrome: all
4,096 cases passed. Its participant-page test exposed a checksum comparison bug,
now fixed with page-handler regression coverage. See
[the response](../artifacts/codex-browser-review-fixes.md) for exact conditions.

Earlier statements in this document that no ICE servers are configured describe
older builds. Both participant and wallet pages now offer public STUN discovery
and temporary TURN settings, plus relay-only mode. No relay is provisioned yet.
Brief disconnects have a bounded ten-second recovery window. Normal-settings
cross-network runs and the wallet-connected app's runtime validation remain open.
