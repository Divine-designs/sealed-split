# Independent participant connection increment

Implemented 2026-11-17. No wallet connection, real signature, live RPC request,
publication, spend or transaction was made. No controllable browser is connected
in this environment; actual browser/device/DTLS/IndexedDB validation remains open.

## Review fix: delegated-wallet signature routing

Claude's medium finding is correct. The pinned OpenZeppelin 5.6.1 SignatureChecker
branches on account code: no code uses ECDSA, code uses ERC1271 ONLY. The previous
session implementation tried ECDSA first regardless of account code.

`verifyEndpoint` now reads account code at the pinned block and uses the same
branch as the contract, including for EIP7702 delegation. RPC failure does not
fall back to ECDSA. The updated review test asserts rejection of code-carrying
addresses with no valid ERC1271 response. Original reproducer preserved in
`artifacts/claude-session-review-before-fix.mjs`; Claude's review prose is unchanged.

This improves compatibility, not certainty of later payment: a smart wallet can
change policy, reject the payment domain, or its owner can decline to sign. No
"dummy" payment consent is requested, and no payment is pre-authorized merely to
probe wallet support.

## New components

- `src/circuit-chain.mjs`: read circuitInfo and netlist at the same numbered block
  as the job snapshot. Require 12 inputs, 5 outputs, 0 state bits, 39 NAND gates,
  the exact domain-separated artifact digest and canonical compiled-program hash.
  Compare the block hash again after signature checks to detect a reorganization.
  This is implemented with a read-only client interface; tests simulate responses.
- `browser/private-peer.mjs`: one endpoint owns one mask and one WASM worker.
  Generate a fresh WebRTC certificate, sign its SHA256 fingerprint with the full
  EIP712 session, verify the other participant before accepting their SDP, exchange
  a session/role hello, and wait for both sides' explicit readiness. Recheck chain
  state, circuit and both signature policies immediately before starting workers.
- A single ordered, reliable negotiated RTCDataChannel multiplexes the backend's
  a/b streams. Frames have sequence numbers, <=16 KiB payloads, size limits and
  backpressure. Invalid ordering, a false result message, extra channels or a
  disconnect aborts; these do not become a no-match output. Result/ack exchange
  checks both reported outputs; it does NOT promise fair output delivery.
- `browser/attempt-store.mjs`: atomic IndexedDB insertion, scoped to participant
  and session hash, stores public attempt IDs only. Storage failure is fail-closed.
  Browser persistence/transaction behavior has not been runtime-tested here.
  Clearing storage or using another profile/device is not globally prevented.
- `browser/participant.html` / `participant.mjs`: a separate page per participant.
  Fresh ephemeral test identities remain in each page's memory; each accepts only
  that participant's input. Public manual signaling replaces a hosted relay for
  this first check. Invitations can contain network addresses; report downloads
  omit SDP, masks, coin shares, signatures and private keys.
- `browser/lab-chain.mjs`: explicitly simulated escrow/RPC, used ONLY by the lab
  entry. The reusable session/peer modules do not import it. No real wallet is
  accessed. The interface rejects altered laboratory terms so the displayed fixed
  menu cannot silently diverge from an imported invitation.

The default empty ICE server list targets two browser profiles on one machine or
reachable local network. Internet traversal across unrelated networks is NOT
claimed: it may require STUN/TURN, whose privacy, hosting and costs remain to be
selected. There is no external signaling service or automatic outbound message.

## Validation completed

- `npm test`: **39 passed**, comprising the prior 28, Claude's corrected regression,
  and 10 new frame/circuit/peer tests. Logs: `artifacts/peer-unit-test-results.txt`.
- Peer tests run real published EMP WASM workers and real synthetic ECDSA approvals
  over a **fake WebRTC API**. They exercise both successful match and no-match,
  changed certificate, input readiness/locking, invalid protocol frame, unsolicited
  result, stale nonce after connection, framing and circuit mismatches.
- The fake RTC has NO DTLS, ICE, encryption or actual sockets. These tests validate
  our state machine and worker integration; they do not validate browser transport.
- `npm run session:check`: four synthetic authenticated sessions / eight workers
  pass after account-code routing and chain-circuit checks were added.
- `npm run browser:build` builds both the previous engine harness and standalone
  `build/browser/participant.html`. `npm run session:build` builds the updated
  browser ESM library. Build hashes/sizes are recorded in the corresponding JSON.
- No Solidity code changed; do not inflate the prior 32 active-contract test count.
- The new page is not visually or interactively verified in a browser yet.

Dependency caveat unchanged: the WASM publication was integrity-checked earlier;
viem's local installed tree was copied and version-pinned, not clean-installed with
registry integrity. Clean installation/rebuild is a release gate. Nothing published.

## Browser acceptance procedure for independent review

1. Build. Open `build/browser/participant.html` independently in two browser
   profiles. Use localhost if file-origin workers/storage are rejected; do not
   disable browser security. Each profile should have its own page, not an iframe
   controlled by a test orchestrator that receives both masks.
2. Select Provider in one page and Buyer in the other; create test identities.
   Copy only the provider's PUBLIC address to the buyer.
3. Buyer creates invitation; provider pastes it and creates answer; buyer pastes
   that answer. Wait for both to display Peer authenticated.
4. First run: both accept all four splits. Lock once per page. Both should report
   the same one-hot match. Download the two public reports.
5. Reload both pages for fresh identities/session. Accept only options 1 and 3 on
   the buyer page, and 2 and 4 on the provider page. Both should report no match.
6. New run: disconnect one side after locking the other side's choices. The other
   page must show an abort, never a valid no-match result.
7. Tamper with an invitation's certificate fingerprint/session terms and verify
   it is rejected before computation. Check that no input mask or coin appears
   in invitation/answer JSON, downloaded report, storage or application logs.
8. Verify IndexedDB claims persist and duplicate attempts fail atomically within
   the participant namespace. Test storage denied/blocked and page reload cases.
9. Record browser/version/OS and whether same machine, LAN or different networks.
   A Node fake-RTC pass cannot fill out this evidence.

## Remaining work

Actual two-browser validation; persistent-storage validation; normal wallet UI and
live/local-fork RPC integration; safe invite/relay UX; payout preview and separate
settlement signatures; provider pending-claim handling; deployment scripts and full
fork rehearsal. The laboratory is not the finished customer application.
