// The example circuits: the NAND netlist, its conversion for the private engine and the plain-language
// rule must agree on every input, and the real engine must return the same answers on its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { examples, toBits, netlistHex } from '../src/circuits.mjs';
import { compileCircuit, evaluateBristolPlain, toBristol } from '../src/bristol.mjs';
import { startParty } from '../browser/engine.mjs';
import { NodeWebWorker } from '../scripts/node-webworker-shim.mjs';

// Independent reference for TAP-02: signals 0 and 1 are constants, then inputs, then one per NAND gate.
function evaluateNetlist({ nIn, nOut, netlist }, inputs) {
  const signals = [0, 1, ...inputs];
  for (let o = 0; o < netlist.length; o += 7) {
    assert.equal(netlist[o], 0);
    const a = netlist[o + 1] << 16 | netlist[o + 2] << 8 | netlist[o + 3], b = netlist[o + 4] << 16 | netlist[o + 5] << 8 | netlist[o + 6];
    assert.ok(a < signals.length && b < signals.length);
    signals.push(1 - (signals[a] & signals[b]));
  }
  return signals.slice(-nOut);
}

for (const example of examples) {
  const { circuit, split } = example, widthA = split, widthB = circuit.nIn - split;
  test(`${example.id}: netlist, engine form and stated rule agree on every input`, () => {
    const compiled = compileCircuit(circuit, { split });
    assert.deepEqual(compiled.inputBitsPerParty, [widthA, widthB]);
    for (let a = 0; a < 1 << widthA; a++) for (let b = 0; b < 1 << widthB; b++) {
      const bits = [...toBits(a, widthA), ...toBits(b, widthB)], expected = example.spec(a, b);
      assert.deepEqual(evaluateNetlist(circuit, bits), expected, `${a},${b}`);
      assert.deepEqual(evaluateBristolPlain(compiled, bits), expected, `${a},${b}`);
    }
    assert.match(netlistHex(circuit), /^0x(?:[0-9a-f]{14})+$/);
    assert.equal(typeof example.read(example.spec(0, 0)), 'string');
  });
}

test('uneven splits are supported and the settlement converter stays strict', () => {
  const { circuit } = examples.find(e => e.id === 'compare');
  const compiled = compileCircuit(circuit, { split: 3 });
  assert.deepEqual(compiled.inputBitsPerParty, [3, 13]);
  const bits = toBits(0b1010_0110_0011_0101, 16);
  assert.deepEqual(evaluateBristolPlain(compiled, bits), evaluateNetlist(circuit, bits));
  for (const split of [0, 16, 1.5]) assert.throws(() => compileCircuit(circuit, { split }));
  const latch = Uint8Array.from(circuit.netlist); latch[0] = 1;
  assert.throws(() => compileCircuit({ ...circuit, netlist: latch }), /Unsupported gate/);
  assert.throws(() => toBristol(circuit), /Unsupported circuit/);
});

test('the real private engine returns the stated answer for each example, each side holding only its own input', async () => {
  const previous = globalThis.Worker; globalThis.Worker = NodeWebWorker;
  try {
    for (const example of examples) {
      const { circuit, split } = example, widthB = circuit.nIn - split, compiled = compileCircuit(circuit, { split });
      const cases = example.id === 'both' ? [[0, 0], [0, 1], [1, 0], [1, 1]] : [[120, 80], [80, 120], [77, 77], [0, 255], [255, 0]];
      for (const [a, b] of cases) {
        const own = [Uint8Array.from(toBits(a, split)), Uint8Array.from(toBits(b, widthB))], parties = [];
        for (let party = 0; party < 2; party++) parties.push(startParty({ party, compiled, ownBits: own[party], timeoutMs: 30000, outputCheck: 'none',
          send(channel, data) { queueMicrotask(() => parties[1 - party].receive(channel, data)); } }));
        try {
          const results = await Promise.all(parties.map(p => p.result));
          for (const r of results) assert.deepEqual(r.output, example.spec(a, b), `${example.id} ${a},${b}`);
        } finally { parties.forEach(p => p.cancel()); }
      }
    }
  } finally { globalThis.Worker = previous; }
});
