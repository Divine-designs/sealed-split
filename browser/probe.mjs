import { startParty } from './engine.mjs';
import { toBristol } from '../src/bristol.mjs';
import circuitHex from '../artifacts/claude-posted-price-4.tapnet.hex';

const bytes = Uint8Array.from(circuitHex.trim().slice(2).match(/../g), x => Number.parseInt(x, 16));
const circuit = { nIn: 12, nOut: 5, netlist: bytes };
const reportNode = document.querySelector('#report');
const status = document.querySelector('#status');
const records = [];
const oracle = (a, b) => {
  const tick = (a >> 4) ^ (b >> 4), found = ((a & b) >> tick) & 1;
  return [found, ...[0, 1, 2, 3].map(i => Number(found && i === tick))];
};
const bits = mask => Array.from({ length: 6 }, (_, i) => mask >> i & 1);
let running = false;
let cancelCurrent = () => {};

async function pair(cases, mode = 'normal') {
  const compiled = toBristol(circuit, cases.length);
  const inputs = [[], []], expected = [];
  for (const [a, b] of cases) {
    inputs[0].push(...bits(a)); inputs[1].push(...bits(b)); expected.push(...oracle(a, b));
  }
  const parties = [];
  let injected = false;
  // Synthetic test harness knows both inputs; each cryptographic worker gets only its own.
  for (let party = 0; party < 2; party++) parties.push(startParty({
    party, compiled, ownBits: Uint8Array.from(inputs[party]), timeoutMs: 20000,
    send(channel, data) {
      const payload = Uint8Array.from(data);
      if (mode === 'corrupt' && party === 0 && !injected && payload.length > 32) {
        payload.fill(0); injected = true;
      }
      queueMicrotask(() => parties[1 - party]?.receive(channel, payload));
    },
  }));
  cancelCurrent = () => parties.forEach(p => p.cancel());
  try {
    if (mode === 'disconnect') setTimeout(cancelCurrent, 20);
    const results = await Promise.all(parties.map(p => p.result));
    if (mode !== 'normal') throw new Error('Fault trial unexpectedly completed');
    if (results.some(r => JSON.stringify(r.output) !== JSON.stringify(expected))) throw new Error('Output differs from independent oracle');
    return results.map(({ output, ...stats }) => stats);
  } finally {
    cancelCurrent(); cancelCurrent = () => {};
  }
}

async function run(exhaustive) {
  if (running) return;
  running = true; records.length = 0;
  document.querySelectorAll('button[data-run]').forEach(b => { b.disabled = true; });
  const started = performance.now();
  const report = { status: 'running', runtime: 'Browser Web Workers + emp-wasm 0.3.2, mode=mpc',
    userAgent: navigator.userAgent, circuitDigest: 'b9d4807555238350f210723743a43610101386354d9e755c368549b8b6bcb04b',
    completedCases: 0, sessions: 0, workerExecutions: 0, failures: 0,
    testBatchSize: exhaustive ? 64 : 1,
    limitations: ['Synthetic harness knows both inputs; workers receive only their own.',
      'One browser context; not separate devices or authenticated remote peers.',
      'No real wallet, chain transaction, customer inputs or production privacy claim.',
      'Published WASM binary is integrity-pinned, not rebuilt or audited here.',
      'Batching is for exhaustive testing; the user protocol uses one circuit per session.'] };
  const publish = () => { reportNode.textContent = JSON.stringify(report, null, 2); };
  try {
    const vectors = exhaustive ? Array.from({ length: 4096 }, (_, i) => [i & 63, i >> 6]) :
      [[0, 0], [15, 15], [31, 15], [47, 15], [63, 15], [3, 6], [24, 56], [63, 63]];
    for (let index = 0; index < vectors.length; index += report.testBatchSize) {
      status.textContent = `Checking ${index}/${vectors.length} cases in browser workers…`;
      const batch = vectors.slice(index, index + report.testBatchSize);
      records.push(...await pair(batch));
      report.completedCases += batch.length; report.sessions++; report.workerExecutions += 2;
      publish();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    report.status = 'passed';
    report.elapsedMs = performance.now() - started;
    report.measurements = {
      minSessionPartyMs: Math.min(...records.map(r => r.elapsedMs)),
      maxSessionPartyMs: Math.max(...records.map(r => r.elapsedMs)),
      minSentBytes: Math.min(...records.map(r => r.sentBytes)),
      maxSentBytes: Math.max(...records.map(r => r.sentBytes)),
    };
    status.textContent = `Passed ${report.completedCases} cases in ${report.sessions} sessions.`;
  } catch (error) {
    report.status = 'failed'; report.failures++; report.error = error.message;
    status.textContent = `Failed: ${error.message}`;
  } finally {
    publish(); running = false;
    document.querySelectorAll('button[data-run]').forEach(b => { b.disabled = false; });
  }
}

document.querySelector('#smoke').addEventListener('click', () => run(false));
document.querySelector('#exhaustive').addEventListener('click', () => run(true));
document.querySelector('#cancel').addEventListener('click', () => cancelCurrent());
document.querySelector('#download').addEventListener('click', () => {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([reportNode.textContent], { type: 'application/json' }));
  a.href = url; a.download = 'browser-engine-report.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});
status.textContent = 'Ready. Uses synthetic inputs only; no network or wallet connection.';
