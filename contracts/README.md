# Consent settlement experiment

Local, unaudited authorization adapter for the pinned OKX ERC8183 reference
implementation. Nothing here has been deployed or connected to live OKX jobs.
This implements consent to a public settlement; it does not prove execution of
the private circuit or keep the resulting payout secret.

## Run

Requires Foundry and solc 0.8.28. The recorded run used Foundry 1.8.3, Cancun and
the IR optimizer. Dependency revisions and individual source hashes are recorded
in `../artifacts/settlement-dependencies.json`.

```sh
# From the project root:
python3 scripts/prepare-settlement.py
cd contracts
forge test --offline
```

Preparation checks existing sources without network access. On a new machine it
downloads the pinned archives and verifies every used Solidity file before writing
them into `.research/settlement-deps`. Foundry/solc must already be installed for
the offline test command. No application wallet or private key is needed.

## Supported flow

1. Create a new job naming this adapter as evaluator. The job must have no hook
   and a supported token. Smart-wallet payout destinations are supported, including
   ERC-1271 provider signatures and the core's optional `IDisburser` callbacks.
2. The parties negotiate a settlement. The circuit and negotiated package policy
   remain separate from this adapter. Positive additional payment requires the
   provider's matching pending claim, with empty claim options.
3. Each signs the same EIP-712 `Settlement` after reviewing the actual amounts.
   Signing session terms before computation is a different operation and does
   not authorize this payout.
4. Any relayer can submit both signatures. The adapter checks the job and current
   fee snapshot, pays the authorized claim, refunds the rest in the same transaction,
   and leaves evaluator fees available for independent collection.
5. Either participant can invalidate outstanding signatures by advancing the job
   nonce on-chain. A mined settlement cannot be undone by a later invalidation.

Direct `settleClaim` / client `approveClaim` calls on the core can also send fees
to the adapter. Anyone can call `sweepFees(token)` to forward accumulated fees to
the same immutable recipient, including before a job closes. The caller cannot
redirect payment or take a reward. Settlement/fallback deliberately do not sweep:
if the token freezes the fee recipient, fee collection must not block principal.
Failed collection leaves the balance available for retry. The upstream core's
own token-transfer restrictions still apply; this does not bypass a frozen token,
provider, buyer, platform treasury or escrow address.
`FeesForwarded` records the actual forwarded balance independently of the current
job's fee event. The adapter is not a deposit account: unrelated token transfers
are also forwarded to this fixed recipient. Core principal payouts to the adapter
are explicitly rejected through `IDisburser`, including direct core payment paths.

The typed message binds escrow, job, client, provider, token, effective recipient,
budget, previously settled gross, newly agreed cumulative gross, both fee rates,
platform treasury, deadline, nonce, session hash, public terms hash and deliverable.
The EIP-712 domain additionally binds chain ID and adapter address. The adapter
address fixes the escrow, fee recipient and fallback authority through immutables.
EIP-712 alone does not supply replay protection; nonces provide that here.

The session and terms hashes are opaque commitments to the adapter. A future
client must independently reconstruct and validate them against the reviewed
terms. This implementation neither authenticates the two-party computation
session nor prevents off-chain probing/retries.

## Fees and cumulative amounts

For a 100-token budget, no prior payment, 60 gross to provider, 2% platform fee and
1% evaluator fee, the result is: 58.2 to provider, 40 to buyer, 1.2 to platform and
0.6 to evaluator fee recipient. A "60/40" label must not imply provider receives
60 net. Fees apply only to the newly released delta; already settled amounts
cannot be reclaimed by this adapter. Both zero additional release and full
remaining release are supported. Positive release needs a matching pending claim.

Atomic closure uses the reference core's `Rejected` terminal state even when the
provider receives a partial or full payment. Indexers must use the adapter's
`ConsensualSettlement` event rather than label every rejection as a full refund.

## Fallback and trust limits

The immutable fallback authority can call `decideFallback` to invoke the core's
existing complete/reject decisions. It can therefore resolve a job without two
settlement signatures. This is explicit retained evaluator authority, not a
judge-free design, autonomous dispute resolver, or arbitration integration.
It can race an optional settlement. The adapter does not add a negotiation window
or enforce marketplace dispute deadlines. A real integration must choose and
document those rules before job creation. A party cannot be forced to sign after
learning the private output, and refusing is not evidence of wrongdoing.

Final submission closes the partial-settlement path in this reference core.
Neither the adapter nor an auxiliary contract circumvents that. The fallback
can complete a submitted job. Upstream job expiry and refund behavior still
apply, including pending-claim restrictions; no promise of unconditional timeout
refund is made.

The pinned core is upgradeable and has administrator powers. Checks against its
current fee/job state do not remove those trust assumptions or pin future proxy
implementation code. The adapter itself is not upgradeable. Job hooks remain
unsupported. Contract payout callbacks run inside both the core and adapter
reentrancy guards. Tests exercise valid callback wallets, rejected reentry into
nonce invalidation/fee sweeping and rollback on callback failure; this is not an
audit of arbitrary wallet code. A callback that refuses payment can still prevent
that payment, but it does not prevent the trusted fallback refund. Contract-wallet
signers must validate ERC-1271 signatures; an address having code does not bypass
signature checks. These tests do not establish EIP-7702 support on any live chain.
Token behavior must satisfy the core's vetted-token assumptions. Transfer failure
reverts the entire settlement; it does not deliver a partial result.

## Recorded validation

32 active-adapter Solidity tests passed (26 main tests plus 6 review regressions),
including 256 fuzz runs for payout conservation across
amounts and fee rates. Tests cover changed fields, wrong/missing signatures,
chain/adapter domains, nonce revocation/replay, deadlines, fee/treasury changes,
stale paid amounts, missing/mismatched claims, final-submission rejection,
unrelated evaluators, ERC-1271 buyer signatures, fallback, and rollback if refund
transfer fails. Fee recovery and wallet/callback coverage were added for Claude's
findings. Original reproductions are preserved in
`../artifacts/claude-consent-review-before-fixes.t.sol`; the corresponding active
tests now assert fixed behavior. The full run also retains 27 tests of the retired
Claude spike, including demonstrations of its defects: 59 total tests passed,
not 59 distinct safety checks of the active adapter. Three regressions confirm that
a frozen fee recipient plus dust does not prevent settlement, fallback payment or
fallback refund. The original fee-freeze demonstration is saved separately in
`../artifacts/claude-fee-freeze-review-before-fix.t.sol`. See
`../artifacts/settlement-test-results.txt`. This is a development test suite, not
an independent security audit.

References: [EIP-712](https://eips.ethereum.org/EIPS/eip-712),
[pinned core source](https://github.com/okx/base-contracts/blob/142e669c1fd318486a4628395b629f033654dd06/contracts/ERC8183.sol).
