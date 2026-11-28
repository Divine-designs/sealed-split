// Read-only: ask X Layer to evaluate the settlement circuit on every one of its 4,096 inputs and
// compare each answer with the specification. Sends nothing.
import { readFileSync } from 'node:fs';
import { evaluatePlain } from '../src/packages.mjs';
import { encodeFunctionData, decodeFunctionResult } from 'viem';
const dep = JSON.parse(readFileSync(new URL('../deployments/xlayer.json', import.meta.url), 'utf8'));
const abi = [{ type: 'function', name: 'eval', stateMutability: 'view', inputs: [{ type: 'uint256' }, { type: 'bytes' }], outputs: [{ type: 'bytes' }] }];
const circuit = { nIn: 12, nOut: 5, netlist: Buffer.from(readFileSync(new URL('../artifacts/claude-posted-price-4.tapnet.hex', import.meta.url), 'utf8').trim().slice(2), 'hex') };
const pack = bits => { const out = new Uint8Array(Math.ceil(bits.length / 8)); bits.forEach((b, i) => { if (b) out[i >> 3] |= 1 << (i & 7); }); return '0x' + Buffer.from(out).toString('hex'); };
const bitsOf = x => Array.from({ length: 12 }, (_, i) => x >> i & 1);
async function ask(x) {
  const body = JSON.stringify({ jsonrpc: '2.0', id: x, method: 'eth_call', params: [{ to: dep.processor, data: encodeFunctionData({ abi, functionName: 'eval', args: [BigInt(dep.circuitId), pack(bitsOf(x))] }) }, 'latest'] });
  for (let attempt = 0; attempt < 8; attempt++) {
    try { const a = await (await fetch(dep.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(20000) })).json(); if (a.result) return decodeFunctionResult({ abi, functionName: 'eval', data: a.result }); } catch {}
    await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
  }
  throw new Error('X Layer did not answer for input ' + x);
}
let bad = 0, done = 0, next = 0;
await Promise.all(Array.from({ length: 8 }, async () => { while (next < 4096) { const x = next++; if (await ask(x) !== pack(evaluatePlain(circuit, bitsOf(x)))) bad++; done++; } }));
console.log(`circuit ${dep.circuitId} on processor ${dep.processor}: X Layer's eval compared with the specification on ${done} inputs; mismatches: ${bad}`);
process.exit(bad ? 1 : 0);
