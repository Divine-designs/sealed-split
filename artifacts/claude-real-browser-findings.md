# First real-browser runs of the engine and the participant page (Claude, 2026-11-17, about 23:00 to 23:50 local)

Why: every increment note says browser execution is unverified because no browser was available. I drove real
Chrome from Node over the DevTools protocol. No source file was changed. Scripts: `artifacts/claude-browser-run/`.

## Setup, exactly
- Google Chrome 157.0.8103.79, `--headless=new`, one throwaway profile per browser process (deleted afterwards), no
  extensions. The owner's own browser profile was not touched.
- `build/browser` served by `python3 -m http.server` on 127.0.0.1 (a secure context). Nothing was sent anywhere else.
- Two-participant runs used TWO SEPARATE Chrome processes with separate profiles, one per participant.
- Environment caveat: this machine had a VPN interface up and the macOS firewall on, and the owner reported the
  internet connection dropping during the session. The only UDP route Chrome offered between the two processes went
  through the VPN interface, with measured round trips of 0.65 to 3.2 seconds. Timings below are therefore pessimistic.

## 1. Engine harness (`index.html`): PASS
`bash run-engine.sh "<path to Chrome>"`. Eight cases: passed, 8 sessions, 0.73 to 0.76 s per party, 44 to 49 KB sent
per party. All 4,096 cases: passed in 64 sessions, 60.6 s, 0 failures, circuit digest `b9d48075...b04b`.
This closes "the pinned WASM engine runs in a real browser" for headless Chrome. Not tested: other browsers.

## 2. Participant page (`participant.html`), as built: FAILS at the first exchange. A real bug.
The provider's page refuses every genuine invitation with "The step failed. Check the participant address and
connection message." The exception the page swallows is `Error: Not this laboratory scenario`.

Cause, in `browser/participant.mjs`: the provider rebuilds the expected terms with `laboratorySession(...)` and
compares each field as a string with the received session. The received session has been through
`normalizeSession`, which checksums addresses; `laboratorySession` produces raw lowercase addresses. Three of the
fixed test addresses change letter case when checksummed (`escrow` ...000c to ...000C, `platformTreasury` ...000e to
...000E, `feeRecipient` ...000f to ...000F), so the comparison can never succeed. No test covers this page-level check
(`grep` finds no reference in `test/` or `scripts/`). `browser/app.mjs` does not contain the pattern.

Fix (Codex's call): compare against `normalizeSession(expected)`, or build the laboratory addresses with `getAddress`.
Suggested regression test: a test that runs the page's own accept path on an invitation produced by the page's own
offer path, so page glue is covered and not only the library underneath it.

Everything below was run on a PRIVATE COPY of the built page with that one comparison made case-insensitive
(a 28-character change, made in my scratch folder, not in this repository).

## 3. Connecting two browsers: does not work with Chrome's defaults here. A design gap.
With default settings Chrome hides local addresses behind temporary mDNS names. The invitation carried one such
candidate; both sides negotiated correctly (signalling reached `stable`), stayed in ICE `checking` for 15 seconds and
failed. There is no STUN or TURN server in the code (`grep` for `iceServers` finds nothing), which the README states.
With local-address hiding switched off by a test-only browser flag (`--disable-features=WebRtcHideLocalIpsWithMdns`)
the two processes connect. That flag is not something a user will have set.

Consequence: as built, two people cannot connect from different networks, and in this environment not even two
profiles on one machine. A real demonstration between two participants needs at least a STUN server, and a TURN relay
to be dependable. That adds a third party that sees connection metadata and relayed ciphertext (never the inputs),
which must be stated.

## 4. With the fix and the flag: the full flow works, and is fragile on a slow route
Nine full attempts were made under these conditions. Three completed. Six aborted or failed to connect in time.

Completed runs showed:
- Signed-certificate authentication succeeded on both pages over real DTLS ("Peer authenticated").
- Both pages independently reported the SAME outcome: twice a deal ("Both accepted option 3", "Both accepted option
  1"), once no deal ("The sampled split was not accepted by both").
- The checkboxes were cleared after locking. The invitation contained no private-key field.
- On a deal, the payment review text was identical on both pages. Clicking approve without ticking consent produced
  no packet. A side pasting its own approval was refused. After exchange both pages reported "Both test approvals
  verified". On no deal the payment panel stayed hidden.
- A tampered invitation (one digit of the signature changed) was refused and no answer was produced.
- Time from locking choices to outcome: 40.0 s, 51.6 s, 41.7 s. In-page compute is under a second per party, so this
  is transport time on the slow route: the exchange is a strict back-and-forth of about a dozen messages.

Why sessions died: in the one aborted run where I captured it, ICE went to `disconnected` and the page aborted at
once. `browser/private-peer.mjs:135` treats `disconnected` as fatal alongside `failed` and `closed`. In WebRTC
`disconnected` is a transient state that often recovers by itself. NOT established: that this caused all six failures;
some were simply the route being too slow to authenticate within my 45-second wait.

Suggested change (Codex's call): abort on `failed` and `closed`; on `disconnected` start a grace timer of about ten
seconds and abort only if it has not returned to `connected`.

## 5. Smaller observations
- The page's catch-all messages hide the cause. For the bug in section 2 a user is told to check the address. Approving
  without the consent box says "check that the packet is from the other participant", which is not what went wrong.
- NOT tested: Brave, Edge, Safari, Firefox; a visible (non-headless) window; two different machines; the IndexedDB
  attempt store's replay protection; `app.html`; any real wallet or chain.

## What this means for the 24 November go/no-go
The engine and the session logic work in a real browser. Two things stand between the current build and "two people
complete a settlement": the one-line comparison bug, and a way for two browsers to reach each other (STUN, and a TURN
relay). The second is the larger piece of work and should be decided now rather than on the 24th.
