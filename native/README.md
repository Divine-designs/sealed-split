# Native two-party TapeOut experiment

Status: local research, unaudited. Both the imported backend and the integration
need independent security review before they handle secrets or value.

## What runs

Two native processes parse the same NAND artifact under an explicit profile:

- `selector`: eight inputs, Alice's four acceptance bits then Bob's four.
- `posted`: twelve inputs, Alice's four acceptance bits plus two private coin bits,
  then Bob's four acceptance bits plus two private coin bits. This runs Claude's
  39-gate hidden posted-price circuit without rewriting its gate bytes.

Each child receives only its own four or six bits through stdin. The other
participant's plaintext is absent from that child's arguments and stdin. Public
circuit/session digests and a versioned layout identity are checked before input
authentication. The layout binds profile, contiguous input ownership, output
schema and backend protocol revision. Both profiles output five bits: found plus
four one-hot selections. A no-match output does not expose the selected price.
EMP supplies real OT and authenticated garbling. This public handshake still
does not authenticate remote participants or bind their wallets.

The parent supplies two inherited AF_UNIX socket pairs. There is no listening
port and no external connection. This is suitable for exercising the protocol
within this environment. It is not a browser client, remote identity protocol,
or defense against a compromised computer controlling both processes.

Outputs are disclosed to both participants. Bitmask inference and first-match
threshold disclosure remain exactly as documented in the root README.

## Reproduce

Dependencies are pinned in `artifacts/native-dependencies.json`. Python 3, curl,
tar, a C++20 compiler, CMake >=3.25, and OpenSSL >=3 are required. All source/build
files are local to `.research/` and `build/`; nothing is installed system-wide.

```sh
npm run experiment
python3 scripts/prepare-native.py
CMAKE_BIN=/path/to/cmake OPENSSL_ROOT_DIR=/path/to/openssl sh scripts/build-native.sh
python3 scripts/check-native.py --exhaustive
python3 scripts/check-native.py --profile posted --exhaustive
python3 scripts/check-native-boundaries.py
```

The original macOS run used the verified CMake 4.4.5 wheel at
`.research/cmake/cmake/data/bin/cmake` and Homebrew OpenSSL. These are the build
script defaults. Use the explicit variables on another installation.

`prepare-native.py` downloads pinned commit archives when source directories are
absent and records compatibility patches. `build-native.sh` disables deterministic
EMP test mode and selects SHA-256 consistently across the stack.

## Results

See `artifacts/native-posted-report.json`, `native-report.json` and
`native-boundary-report.json` for machine-readable measurements:

- Posted-price: all 4,096 pairs of six-bit inputs matched an independent oracle;
  both participants agreed (8,192 successful party executions).
- Selector regression: all 256 pairs of four-bit inputs matched the independent
  oracle (512 successful party executions).
- Honest clients rejected different session digests before OT.
- Honest clients rejected different artifact digests before OT.
- A peer disappearing after the public handshake produced no result.
- Eight independent trials per profile with the garbler's transmitted tables zeroed caused
  the honest evaluator to abort at the backend's `lambda c_gamma` check.
- Six additional malformed-input/context checks reject wrong input length, nonbits,
  unknown profile, wrong artifact identity, wrong peer layout and same-role peers.
- The recorded posted-price run took approximately 17–60 ms per participant and
  sent about 116–118 KB per participant, including the public handshake. These are
  local experiment timings, not browser, WAN, or on-chain measurements. Socket
  framing and operating-system overhead are not included in byte counters.

All random-input combinations are synthetic test vectors, not live client coin
generation. A production client must create fresh secret uniform coins using a
cryptographically secure RNG and bind the private session before revealing any
information. No retry policy, wallet authentication or cross-device claim follows
from these local tests.

An earlier fault experiment flipped just one ciphertext byte and sometimes
returned the correct result: that row need not be used for those inputs. We did
not label that outcome a security failure or count it as tampering detection.
The recorded adversarial test zeros the transmitted tables instead. Passing this
test does not prove security against all malicious circuit constructions or OT
messages, and does not replace analysis of the backend's security assumptions.

## Local patches

1. Qualify AG2PC's original global `joinNclean` and `bit0_mask` helpers to resolve
   name collisions with the current emp-tool revision. No arithmetic changed.
2. Allow an explicitly supplied second channel to enter `AG2PCSession` and
   `AG2PCProtocol`. This changes transport construction, not the cryptographic
   message format. Normal constructor behavior remains available.
3. Restrict the unused TCP listener to loopback in the local emp-tool source.
4. A separate include overlay zeroes garbled tables only in `tapeout-2pc-fault`.
   The normal binary does not include this overlay.

The backend currently warns that its rewrite is unaudited. Our patches add to the
review surface; describe this as an experimental integration of a malicious-secure
construction, not an audited malicious-secure product.

## Remaining engineering work

- Authenticated remote transport and signed public session terms.
- Session replay protection, expiry and retry authorization.
- A negotiation rule with useful, accurately described disclosure properties.
- Browser/runtime feasibility and real-device measurements.
- Independent adversarial/security review of backend and adapter.
- Settlement authorization with exact job, token, fees, outcome and deadlines.

Two participants signing a resulting split authorizes settlement but does not
prove the computation or force an unwilling participant to sign. The contract
integration and live marketplace adoption remain separate gates.
