# Local wallet-connected demo

The application is `build/browser/app.html`; `participant.html` is the older
synthetic-identity lab. Claude independently ran the one-link flow on local Anvil
using the unmodified 18 November 12:43 build and an injected wallet test double;
see `artifacts/claude-app-invite-link-rerun.md`. Its automatic message exchange,
settlement, declined signatures and outage fallback passed. The newer expiry
recovery controls still need real-browser validation. The latest 102-test
JavaScript suite includes actual app entry points with simulated browser transport;
four local EVM integrations cover generated setup, settlement and recovery calldata.
Codex's browser/socket access is unavailable. This checklist is not a claim that
real extensions or separate networks have passed.

## Prepare a disposable local deployment

Use a local Anvil node with chain ID **31337** on `127.0.0.1:8545`. Use three
separate local test identities: deployer/fallback, buyer and provider. The buyer
and provider each need local native tokens for gas. Anvil's funded test accounts
work; never fund public test keys on a real chain or mix them with real wallets.
The script creates one DEMO token for the buyer, with six decimals.

Set `LOCAL_DEPLOYER_KEY`, `LOCAL_BUYER` and `LOCAL_PROVIDER` to those local test
identities in your shell. These variables are not saved by the project. From
`contracts/`, with Foundry on PATH:

```sh
forge script script/DeployLocal.s.sol:DeployLocal --offline --rpc-url http://127.0.0.1:8545
```

This is a dry run. Inspect it before broadcasting to the disposable local node:

```sh
WRITE_LOCAL_MANIFEST=true forge script script/DeployLocal.s.sol:DeployLocal --offline --rpc-url http://127.0.0.1:8545 --broadcast
```

The script rejects chain 196 and any chain other than 31337. It prints the DEMO
token address and writes `build/local-deployment.json`. The file is a candidate
manifest; a failed broadcast can leave it referring to undeployed addresses.
The application rechecks code, core/adapter linkage, fees and circuit bytes.
The registry is explicitly a **local read-only circuit fixture**, not TapeOut's
protocol deployment. Real private computation still executes the bundled netlist.

## Browser walkthrough

Build with `npm run browser:build`. After confirming the local deployment above,
run from the project root:

```sh
npm run preview -- --deployment build/local-deployment.json
```

Open `http://127.0.0.1:4174/app.html` in two independent browser profiles with
injected wallets on chain 31337. This server supplies the operator configuration
and an encrypted invitation mailbox. The existing static preview on port 4173
can still show the landing page, but cannot provide the new invitation service.
No deployment manifest is bundled or invented; generate it from the confirmed
local deployment first. One profile selects the buyer; the other
selects the provider. The page supports `window.ethereum`, or `window.okxwallet`
when no Ethereum provider is injected. Wallet-specific behavior is unvalidated.

1. Choose **Check configured network** and explicitly connect the buyer wallet.
   The app reads the same-site operator manifest and checks the deployment.
   The page has no account request on load. Advanced operator setup preserves
   manual configuration when no manifest is served.
2. Buyer opens a job for the provider with a description and expiry. Review and
   confirm the transaction. The job ID comes from the confirmed creation event.
3. Provider checks the configured network, connects, loads that job ID and sets
   **0.5 DEMO** as the budget using the printed token address. Buyer
   loads/refreshes and reviews the budget.
4. Buyer reviews the next funding step. Confirm token approval, refresh, then
   review/confirm funding separately. Existing nonzero insufficient allowance
   requires a separate zero-reset first. No unlimited approval is requested.
5. Buyer prepares four increasing cumulative payout options and chooses the
   invitation-link action. After the session signature, share the displayed URL.
   Provider opens it, checks the configured network and connects. The app
   authenticates the invitation and loads the job before requesting a signature.
   Provider reviews the actual menu and fees, then accepts. The signed answer
   travels automatically; each page verifies the counterparty. No connection
   message copying is needed. Advanced manual exchange remains available.
6. Both mark acceptable choices and lock them. To ensure a match in this initial
   wiring test, accept all four on both pages. Each browser creates only its own
   coin shares and inputs; the actual outcome remains randomly selected.
7. Both enter the same synthetic work reference and review the payout. If the
   result releases a positive amount, provider submits the matching claim first.
   A zero-additional-payment result needs no claim.
8. Both explicitly approve and sign the exact payment. The invitation channel
   delivers the signed approval automatically. Delivery alone is not verified
   payment consent: use **Verify their approval**, then review and confirm the
   settlement transaction. If delivery fails, resend the existing approval or
   use advanced manual exchange; do not create a new signature automatically.
9. Check receipt status, closed job state and token balances, including fees.
   A receipt timeout is unknown status, not evidence of transaction failure.

The local mailbox holds only encrypted envelopes, expires rooms after 30 minutes
and loses them on restart. The URL fragment contains the decryption key and a
room capability: share it only with the intended participant. Wallet signatures
still authenticate both parties. The operator still controls the delivered
client, so this is not an operator-blind security claim. The service is bound to
loopback; public hosting, abuse controls and cross-machine deployment remain
separate work. The mailbox exchanges invitations and payment approvals, not
the private engine's computation traffic.

The connection settings now default to public STUN discovery and accept temporary
TURN credentials. STUN alone may fail, including on a LAN with mDNS restrictions.
For the real two-person demo, configure a TURN relay and test relay-only mode with
normal browser security settings. No relay service has been provisioned here.

## Expiry recovery rehearsal

Use a deliberately short-lived disposable job to exercise this path. Once the job
expires, negotiation is hidden and the buyer sees **Review next refund step**.
For a funded job with a pending provider claim, the first reviewed transaction
rejects that claim and moves no funds. After confirmation, click the recovery
button again to review the refund. Each step has its own wallet confirmation;
rejecting a claim alone does not return funds. The provider sees the explanation
but this app's refund controls are buyer-only.

While the original page remains open, the reviewed payment supplies public claim
details. After a reload, paste the provider claim transaction hash if requested.
Use the provider's transaction history; the app verifies the receipt and current
pending claim. A wrong or superseded claim receipt is refused. A final submission
has a separate on-chain evaluation grace period; recovery waits for that period
and does not try to reject a submitted claim. Closed jobs cannot be refunded again.

Test cancel/decline at each step, no-funds-moved after rejection, exact remaining
refund after prior payments, wrong receipt, changed amounts between review and
confirmation, and final-submission grace boundaries. The countdown uses local
wall-clock time for display; transaction eligibility is rechecked against chain
time. Pending or timed-out transactions must be checked before retrying.

## Required negative browser checks

- Invitation link opens without a wallet prompt; checking deployment and connecting
  are separate. A mismatched participant or deployment is refused before signing.
- Stop the mailbox, expire a room or alter an encrypted envelope: show an actionable
  failure, with no fresh signature or payment request. Clear the transport on disconnect.
- Decline the buyer session signature: no invitation is published. Verify approval
  resend uses the existing signature, and settlement still needs explicit confirmation.

- Reject a wallet prompt: no automatic retry or following transaction.
- Change wallet account or chain while connected/signing: stop the session and
  require reconnect; never export the interrupted signature as valid approval.
- Alter an invitation's deployment, role, job or public terms: reject it.
- Decline all choices on one side: no match and no payment approval flow.
- Briefly interrupt the connection: recover within the grace period without
  restarting computation. A persistent interruption aborts, not a no-deal result.
- Exchange a session signature as payment consent or change a payout packet:
  reject it; no settlement transaction.
- Revoke approval before submission or change escrow state: preparation fails.
- Confirm approval alone does not fund escrow; confirm claim alone does not pay.
- Retry a completed settlement: contract rejects the replay.
- On a still-funded job, disconnect after a session is authorized, then prepare
  a fresh session. Before the next signature, show the local prior-session count
  and block signing until the retry acknowledgment is ticked. A failed connection
  still counts if authorization already occurred. Reload and confirm persistence.
- Review the same job in two tabs. If one authorizes another session, the other's
  old acknowledgment must not authorize it silently: reject at the atomic history
  check or require a fresh review before signing. Changed nonces do not reset it.
- Confirm the history is explicitly local: another profile or cleared storage
  cannot be interpreted as evidence that no previous negotiation occurred.
- During computation, show elapsed time and traffic counters without a percentage.
  On completion or abortion, stop the timer. Revocation errors explain that old
  approvals cannot be reused, rather than showing only `adapterNonce`.
- On no-deal completion, the progress line must not imply a payment is waiting
  for approval. A rejected stale tab must clear its acknowledgment and update its
  count; if storage cannot be read, show unavailable history instead of an old count.
- Decline a typed-signature prompt separately from a transaction prompt; no
  signature packet or automatic retry should follow. Leave a session open until
  expiry and confirm it aborts without enabling payment or presenting no-deal.

Record browser/wallet versions, screenshots, transaction hashes and observed
balances. Local token balances are test evidence, not adoption, revenue or a
mainnet deployment. No result in this document is pre-marked as passed.
