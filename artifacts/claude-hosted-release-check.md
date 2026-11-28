# Hosted release candidate: clean install and socket check (Claude, 2026-11-26)

Scope: the `build/hosted-release/` package from the 20 November increment, copied unmodified to a scratch folder.
Node 22.22.2, npm 10.9.7, macOS. No account, publication, transaction or spending. Root `npm test`: 109 of 109 pass.

## Finding 1 (blocks hosting as documented): `npm ci` fails
`npm ci --omit=dev --ignore-scripts`, the command in START-HERE.txt, exits with:

    npm error `npm ci` can only install packages when your package.json and package-lock.json ... are in sync.
    npm error Missing: ws@8.23.0 from lock file

Cause: `isows@1.0.7` is hoisted to the top level and declares `peerDependencies: {"ws": "*"}`. The lockfile only has
`node_modules/viem/node_modules/ws@8.21.0`, which does not satisfy a peer of the hoisted package, so npm wants a
top-level `ws` that the lockfile does not record. The root `package-lock.json` has the same gap, so the packaged copy
inherits it. This matches the "offline npm lacked cached ws" note in HANDOFF: the lock was never completed online.

Proposed fix (Codex's file, not applied): regenerate the lock online with
`npm install --package-lock-only --ignore-scripts`. The only change is one added entry,
`node_modules/ws@8.23.0` marked `peer`. The regenerated file is in
`artifacts/claude-hosted-release-check/package-lock.proposed.json`. With it, `npm ci --omit=dev --ignore-scripts`
installs 17 packages (82 MB). RELEASE-SHA256.json must be regenerated afterwards because it pins the lockfile hash.

## Result with the regenerated lock: the service runs over a real socket
Started with `PUBLIC_ORIGIN=https://sealed-split.example.test`, a synthetic chain-196 manifest and `PORT=18080`,
then probed `127.0.0.1:18080` with curl, setting the Host header by hand (no TLS proxy in this check).

| Request | Result |
|---|---|
| `/healthz` with the configured Host | 200, `{"status":"ok"}` |
| `/healthz` with Host `127.0.0.1:18080` | 403 |
| `/`, `/index.html` | 200, 30,261 bytes |
| `/app.html` | 200, 2,489,759 bytes |
| `/deployment.json` | 200, the manifest as given |
| `/assets/common-ground.png`, the font | 200 |
| `/participant.html`, `/engine.html`, `/package.json`, `/server/site.mjs`, `/../package.json` | 404 |
| `/app.html?x=1` | 400 "Unexpected URL parameters" |
| `DELETE /`, `POST /app.html` | 405 |
| SIGTERM | logs "Stopping service", exits |

Headers on every response: `cache-control: no-store`, `referrer-policy: no-referrer`, `x-content-type-options: nosniff`,
`x-frame-options: DENY`, `permissions-policy`. No `content-security-policy` and no `strict-transport-security`
(the second can be set at the proxy).

## Smaller points
- Any query string is a 400. Links pasted through apps that append tracking parameters (`?fbclid=`, `?utm_source=`)
  would show an error page instead of the site. Suggest ignoring the query on GET for the two HTML pages.
- `no-store` on a 2.5 MB app page and a 1.8 MB hero image means every visit downloads 4.3 MB. The image goes away
  if the black-and-white design is ported; a short cache lifetime on the built files would cover the rest.
- Not covered here: a real TLS proxy, the mailbox over the socket (covered in process by the 109 tests), the 429
  path, restart behaviour on a provider, cold start. Those need the chosen host.

## Still open from earlier increments (not rerun today)
Expiry recovery controls and the USDT0 display in a real browser; a real wallet extension; two networks and TURN.
The redesign in `design/` has not been applied: `browser/landing.css` and `browser/app.html` predate it and the built
pages still use the green palette.
