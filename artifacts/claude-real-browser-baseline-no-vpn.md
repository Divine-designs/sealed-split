# Real-browser baseline with the VPN off (Claude, 2026-11-18, about 00:40 local)

Same fixed build, same driver (`scripts/check-participant-browser.mjs`), same normal browser settings and assisted
mode as `claude-real-browser-rerun.md`. Only change: the owner switched the VPN off.
Conditions: no VPN interface; `ping 1.1.1.1` 158 to 206 ms; measured round trip between the two browser processes
**1 ms** (host-to-host on one machine). Reports: `artifacts/claude-browser-run/reports/novpn-*.json`.

| Browser | Scenario | Lock to outcome | Whole flow | Result |
|---|---|---|---|---|
| Chrome 157 | all (deal) | 1.0 s | 6.2 s including both payment approvals | PASS |
| Chrome 157 | disjoint (no deal) | 1.0 s | 3.4 s | PASS |
| Chrome 157 | one common option of four | 1.0 s | 3.1 s | PASS (no deal this draw, as expected three times in four) |
| Chrome 157 | tamper | n/a | 4.5 s | PASS, signature named, no answer produced |
| Brave | all (deal) | 1.0 s | 6.1 s | PASS |
| Edge | all (deal) | 1.0 s | 6.2 s | PASS (the earlier Edge abort was the slow route, not Edge) |

"Lock to outcome" is measured by a driver that polls every 250 ms, so read it as "about one second".

## What the two sets of runs say together
| Route round trip | Lock to outcome |
|---|---|
| 1 ms (this file) | about 1 s |
| about 500 ms (VPN, previous file) | 58 to 121 s, one run of five aborted at the 120 s bound |

So the exchange costs on the order of 100 to 240 round trips. EXTRAPOLATION, not measured: about 5 to 12 s on a 50 ms
route, 15 to 36 s on a 150 ms route. Two participants in different countries should expect a visible wait, and the
120-second bound is reachable on a slow link. Worth a progress indicator, and worth measuring between two real
machines before any speed is quoted publicly.

## Still not tested
Two different machines or networks; TURN; disconnect recovery in a real browser; Safari and Firefox; a visible
window; `app.html`; the IndexedDB replay guard; real wallets and chain.
