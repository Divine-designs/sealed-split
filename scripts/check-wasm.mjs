import { readFile, writeFile } from 'node:fs/promises';
import { NodeWebWorker } from './node-webworker-shim.mjs';
import { startParty } from '../browser/engine.mjs';
import { toBristol } from '../src/bristol.mjs';
import bristolToBinary from '../.research/browser-deps/node_modules/emp-wasm/dist/src/ts/bristolToBinary.js';

globalThis.Worker = NodeWebWorker;
const hex = (await readFile(new URL('../artifacts/claude-posted-price-4.tapnet.hex', import.meta.url), 'utf8')).trim();
const circuit = { nIn: 12, nOut: 5, netlist: Uint8Array.from(Buffer.from(hex.slice(2), 'hex')) };
const bits = x => Array.from({ length: 6 }, (_, i) => x >> i & 1);
const exhaustive = process.argv.includes('--exhaustive');
const cases = exhaustive ? Array.from({ length: 4096 }, (_, i) => [i & 63, i >> 6]) :
  [[0, 0], [15, 15], [31, 15], [47, 15], [63, 15], [3, 6], [24, 56], [63, 63]];
const batchSize = exhaustive ? 64 : 1;
const samples = [];
const start = performance.now();
for (let index = 0; index < cases.length; index += batchSize) {
  const batch = cases.slice(index, index + batchSize);
  const compiled = toBristol(circuit, batch.length);
  // Independently compare our binary serializer with the pinned package's parser.
  if (!Buffer.from(compiled.binary).equals(Buffer.from(bristolToBinary(compiled.bristol)))) throw new Error('Bristol binary encoding mismatch');
  const inputs = [[], []], expected = [];
  for (const [a, b] of batch) {
    inputs[0].push(...bits(a)); inputs[1].push(...bits(b));
    const tick = (a >> 4) ^ (b >> 4), match = (a & b) >> tick & 1;
    expected.push(match, ...[0, 1, 2, 3].map(i => Number(match && i === tick)));
  }
  const parties = [];
  for (let party = 0; party < 2; party++) parties.push(startParty({
    party, compiled, ownBits: Uint8Array.from(inputs[party]), timeoutMs: 30000,
    send(channel, data) { queueMicrotask(() => parties[1 - party].receive(channel, data)); },
  }));
  try {
    const results = await Promise.all(parties.map(p => p.result));
    if (results.some(r => JSON.stringify(r.output) !== JSON.stringify(expected))) throw new Error(`Mismatch at batch ${index}`);
    samples.push(...results.map(({ output, ...stats }) => stats));
  } finally { parties.forEach(p => p.cancel()); }
  console.log(`Verified ${index + batch.length}/${cases.length} WebAssembly input cases in Node workers`);
}
const report = {
  status: 'passed', runtime: 'Node worker_threads executing the browser worker source; NOT browser validation',
  backend: 'emp-wasm@0.3.2', mode: 'mpc', completedCases: cases.length,
  sessions: samples.length / 2, workerExecutions: samples.length, batchSize,
  elapsedMs: performance.now() - start,
  measurements: { minPartyMs: Math.min(...samples.map(s => s.elapsedMs)), maxPartyMs: Math.max(...samples.map(s => s.elapsedMs)),
    minSentBytes: Math.min(...samples.map(s => s.sentBytes)), maxSentBytes: Math.max(...samples.map(s => s.sentBytes)) },
  limitations: ['One test host; harness knows both synthetic inputs.', 'No browser/device isolation claim.',
    'No remote authentication, wallet connection, real funds or audit.', 'Published WASM integrity verified; source rebuild not performed.'] };
await writeFile(new URL('../artifacts/wasm-node-report.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
