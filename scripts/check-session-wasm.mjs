import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { NodeWebWorker } from './node-webworker-shim.mjs';
import { startParty } from '../browser/engine.mjs';
import { authorizeAttempt, MemoryAttemptStore, freshPrivateInput, freshNonce } from '../src/session.mjs';
import { fixture, approvals, rpcFor, compiled, NOW, BLOCK } from '../test/fixtures/session.mjs';

globalThis.Worker = NodeWebWorker;
const cases = [ [[1,1,1,1], [1,1,1,1]], [[0,0,0,0], [1,1,1,1]],
  [[1,0,1,0], [0,1,0,1]], [[0,0,1,1], [0,1,1,0]] ];
const records = [];
for (const [a, b] of cases) {
  const session = { ...fixture(), sessionNonce: freshNonce() };
  const signed = await approvals(session);
  // Each endpoint validates both signatures and the same simulated chain snapshot.
  const permits = await Promise.all([0, 1].map(() => authorizeAttempt({ session,
    approvals: signed, compiled, publicClient: rpcFor(session), blockNumber: BLOCK,
    store: new MemoryAttemptStore(), now: NOW, clock: () => NOW })));
  assert.equal(permits[0].sessionHash, permits[1].sessionHash);
  const inputs = [freshPrivateInput(Uint8Array.from(a)), freshPrivateInput(Uint8Array.from(b))];
  const r = (inputs[0][4] ^ inputs[1][4]) + 2 * (inputs[0][5] ^ inputs[1][5]);
  const match = a[r] & b[r], expected = [match, ...[0,1,2,3].map(i => Number(match && i === r))];
  const parties = [];
  for (let party = 0; party < 2; party++) {
    parties.push(startParty({ party, compiled, ownBits: inputs[party],
      send(channel, bytes) { queueMicrotask(() => parties[1 - party].receive(channel, bytes)); } }));
  }
  try {
    const results = await Promise.all(parties.map(p => p.result));
    results.forEach(result => assert.deepEqual(result.output, expected));
    records.push({ result: match ? 'common option' : 'no match',
      partiesAgreed: true, maxPartyMs: Math.max(...results.map(r => r.elapsedMs)) });
  } finally { parties.forEach(p => p.cancel()); inputs.forEach(input => input.fill(0)); }
}
const report = { status: 'passed', sessions: records.length, workerExecutions: records.length * 2,
  runtime: 'Node workers, synthetic wallet signatures, simulated read-only chain responses, local in-memory transport',
  actualBrowser: false, actualWebRTC: false, actualRPC: false, records,
  limitations: ['No secure remote transport claim; no live wallet signatures.',
    'Harness knows both synthetic inputs; independent participant pages remain untested.',
    'In-memory replay storage only; no global prevention of probing or aborts.',
    'RPC fixture does not validate live deployment or real smart wallets.'] };
await writeFile(new URL('../artifacts/session-wasm-report.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
