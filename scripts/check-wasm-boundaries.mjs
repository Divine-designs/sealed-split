import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { NodeWebWorker } from './node-webworker-shim.mjs';
import { startParty } from '../browser/engine.mjs';
import { toBristol } from '../src/bristol.mjs';
globalThis.Worker = NodeWebWorker;
const hex = (await readFile(new URL('../artifacts/claude-posted-price-4.tapnet.hex', import.meta.url), 'utf8')).trim();
const compiled = toBristol({ nIn: 12, nOut: 5, netlist: Uint8Array.from(Buffer.from(hex.slice(2), 'hex')) });
const report = { runtime: 'Node workers with unchanged browser worker source, NOT a browser test', checks: [] };
for (const [name, ownBits] of [['wrong input length', new Uint8Array(4)], ['nonbinary input', Uint8Array.of(1,1,1,1,0,2)]]) {
  assert.throws(() => startParty({ party: 0, compiled, ownBits, send() {} }), /Invalid private input/);
  report.checks.push({ name, rejected: true });
}

for (const mode of ['corrupt-frame', 'disconnect', 'invalid-channel']) {
  const parties = [];
  let injected = false;
  for (let party = 0; party < 2; party++) parties.push(startParty({
    party, compiled, ownBits: Uint8Array.of(1,1,1,1,0,0), timeoutMs: 5000,
    send(channel, data) {
      const payload = Uint8Array.from(data);
      if (party === 0 && !injected && payload.length > 32) {
        injected = true;
        if (mode === 'disconnect') { parties.forEach(p => p.cancel()); return; }
        if (mode === 'invalid-channel') { parties[1].receive('unknown', payload); return; }
        payload.fill(0);
      }
      queueMicrotask(() => parties[1 - party].receive(channel, payload));
    },
  }));
  try {
    const outcomes = await Promise.allSettled(parties.map(p => p.result));
    assert(injected);
    assert.equal(outcomes[1].status, 'rejected', 'honest party must not return a result');
    const error = outcomes[1].reason.message;
    if (mode === 'invalid-channel') assert.match(error, /Invalid protocol channel/);
    if (mode === 'disconnect') assert.match(error, /cancelled/);
    report.checks.push({ name: mode, honestPartyReturnedNoResult: true, reason: error,
      interpretation: error.includes('timed out') ? 'Liveness timeout, not proof of cryptographic detection' : 'Rejected/cancelled by backend or adapter' });
  } finally { parties.forEach(p => p.cancel()); }
}
await writeFile(new URL('../artifacts/wasm-node-boundary-report.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
