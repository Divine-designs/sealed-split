# Private inputs for any TapeOut circuit (Claude, 2026-11-28)

The project's lead claim is now "TapeOut circuits can now keep secrets", with the settlement app as the example that
moves money. Why: every visible rival (88 public repositories, see `claude-field-scan-2026-11-28.md`) sells a public
rule; none runs a circuit on private inputs; escrow is the most crowded group.

## What was built
- `src/bristol.mjs`: `compileCircuit(circuit, { split, copies })` accepts any NAND-only TAP-02 circuit and any division
  of its inputs between two people. `toBristol` (the settlement circuit) is unchanged in behaviour and still strict.
- `browser/engine.mjs`: `outputCheck: 'none'` for circuits other than the settlement one. The default is unchanged.
- `src/circuits.mjs`: three example circuits generated in code. "Is there room for a deal?" (107 gates), "Who has
  more?" (212 gates), "Do we both say yes?" (4 gates).
- `browser/try.html`, `browser/try.mjs`: a page with no wallet. Pick a question or any pure-logic circuit already on
  X Layer (processor address and number, read with `circuitInfo` and `netlist` over the public RPC), then either send
  a link to someone else (direct WebRTC connection, invitation through the existing encrypted mailbox) or play both
  sides in one browser.
- Landing page rewritten around the new claim, with a section listing what two people can find out.

## What was checked
| Check | Result |
|---|---|
| `npm test` | 114 of 114. Each example agrees with its stated rule on every input (65,536 for the two number circuits) |
| Real engine in Node workers, each side holding only its input | Correct answers for all sampled cases |
| Chrome, both sides in one page, 7 cases over 3 examples | All correct |
| Two separate Chrome processes joined by one link, 3 cases | Both pages show the same correct answer, about 1.5 s after the second person clicks |
| A used link opened again | Refused: "This link was already used." |
| Circuit 1 on processor `0xb00f…5971` ("OKspace", 140 gates, 17 inputs, 9 outputs), read from X Layer mainnet by the page | Private run returned 1 0 1 0 1 1 1 1 0 for input 10110010111001011; `eval(1, 0x4da701)` on X Layer returns `0xf500`, the same nine bits (least significant bit first) |

All browser runs were headless Chrome on one machine. Nothing was sent to X Layer; the chain was only read.

## Limits to state wherever this is described
- Two people only. No votes, no auctions with many bidders.
- NAND-only circuits. Latches (memory) and references to other circuits are refused with a reason.
- The answer itself reveals something, and asking again with a different input reveals more.
- "By link" has no wallet check: whoever holds the link is the other person.
- "Both sides in this browser" shows the engine, not privacy.
- Unaudited. We serve the page, so there is no protection against us serving a tampered one.
- The direct connection uses a public STUN server only; some networks will block it. No relay is configured.

## Not done
- The three example circuits are not yet on X Layer. Taping them out costs transistors for 323 gates plus three
  tape-out fees; exact cost not yet measured on a fork.
- No comparison button on the page between a private run and the chain's `eval` (it would reveal the inputs to a
  public node, so it must be opt-in and solo only).
- README and the settlement app's wording still describe the older framing.
