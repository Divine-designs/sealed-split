# Real-browser rerun on the fixed build (Claude, 2026-11-18, about 00:00 to 00:30 local)

Follows `codex-browser-review-fixes.md`. Rebuilt `build/browser/participant.html` (23:40), NOT the old patched copy.
Driver: `scripts/check-participant-browser.mjs` through `artifacts/claude-browser-run/run-two.sh`. Two separate browser
processes with throwaway profiles, `--headless=new`, **no other flags** (normal address hiding left on). Connection
mode left at the page default, "Assisted": this contacts the public STUN server `stun.cloudflare.com`. No TURN.
Public reports written by the driver: `artifacts/claude-browser-run/reports/`.

## Network conditions (they dominate the timings)
VPN interface up, macOS firewall on. `ping 1.1.1.1`: 304 to 476 ms. The selected route between the two processes was
host-to-host over hidden local addresses with a measured round trip of 489 to 581 ms, although both processes are on
one machine. Read every duration below as "on a half-second route".

## Results

| Browser | Scenario | Connect and authenticate | Lock to outcome | Result |
|---|---|---|---|---|
| Chrome 157 | all (deal) | 4.6 s | 57.6 s | PASS: same deal on both pages, identical payment review, both approvals verified |
| Chrome 157 | disjoint (no deal) | 4.4 s | 91.9 s | PASS: "not accepted by both" on both pages, payment panel hidden |
| Chrome 157 | tamper | n/a | n/a | PASS: "The invitation signature is invalid. No answer was produced." |
| Brave | all (deal) | 11.5 s | 110.5 s | PASS, same checks |
| Edge | all (deal) | 7.3 s | 121.0 s | **ABORTED at the 120-second computation bound** |

Confirmed fixed:
- Genuine invitations are accepted by the unmodified page.
- Two browsers connect with normal settings (the earlier 15-second ICE failure did not recur).
- Messages: missing consent now says "Tick the consent box to approve the exact test payout."; a pasted own approval
  says "This message belongs to another participant."; a tampered invitation names the signature.

## What is still open
1. **Speed on a slow route.** In-page computation takes under a second per party (engine harness). Here the exchange
   took 58 to 121 seconds, and one of four completed-connection runs hit the 120-second bound. The protocol is a strict
   back-and-forth of bursts (the earlier trace shows 69, 8,832, 4,096, 69, 8,832, 16,384, 12,288 bytes and onward,
   about 45 KB each way), so a slow route is paid many times over. NOT measured: a normal route. My estimate of a
   few seconds on a 20 to 50 ms route is an estimate.
   Needed: one run with the VPN off, on the owner's normal connection, before anyone quotes a speed.
2. **The 120-second bound is too tight for bad networks** if this route is typical of some users. Whether to raise it
   or to show progress and let the user wait is Codex's call; the session's own expiry already caps it.
3. **Disconnect recovery not exercised.** No run happened to drop and recover, so the ten-second grace timer is covered
   by the Node tests only.
4. **TURN not tested.** No credentials exist. Getting them means an account with a relay provider, which is the
   owner's decision. It is not needed to record a demo with both participants on one machine or one Wi-Fi network;
   it is needed before telling strangers on different networks that it will connect.
5. Not tested: Safari, Firefox, a visible window, two machines, `app.html`, the IndexedDB replay guard, real wallets.
