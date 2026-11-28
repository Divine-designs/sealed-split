import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toBristol, evaluateBristolPlain } from '../src/bristol.mjs';
import { evaluatePlain } from '../src/packages.mjs';
const netlist = Buffer.from(readFileSync(new URL('../artifacts/claude-posted-price-4.tapnet.hex', import.meta.url), 'utf8').trim().slice(2), 'hex');
const circuit = { nIn: 12, nOut: 5, netlist };
const bits = (x, n) => Array.from({ length: n }, (_, i) => x >> i & 1);

test('Bristol conversion preserves all 4096 original circuit results', () => {
  const compiled = toBristol(circuit);
  assert.equal(compiled.gates.length, 85);
  for (let x = 0; x < 4096; x++) {
    const input = bits(x, 12);
    assert.deepEqual(evaluateBristolPlain(compiled, input), evaluatePlain(circuit, input));
  }
});

test('batched circuits keep ownership contiguous and outputs isolated, for all input cases', () => {
  const compiled = toBristol(circuit, 64);
  for (let batch = 0; batch < 64; batch++) {
    const alice = [], bob = [], expected = [];
    for (let k = 0; k < 64; k++) {
      const input = bits(batch * 64 + k, 12);
      alice.push(...input.slice(0, 6)); bob.push(...input.slice(6));
      expected.push(...evaluatePlain(circuit, input));
    }
    assert.deepEqual(evaluateBristolPlain(compiled, [...alice, ...bob]), expected);
  }
});

test('conversion rejects unsupported pins, opcodes, future references and batch sizes', () => {
  for (const copies of [0, 65, 1.5]) assert.throws(() => toBristol(circuit, copies));
  assert.throws(() => toBristol({ ...circuit, nIn: 8 }));
  const bad = Buffer.from(netlist); bad[0] = 1;
  assert.throws(() => toBristol({ ...circuit, netlist: bad }));
  bad[0] = 0; bad.writeUIntBE(999, 1, 3);
  assert.throws(() => toBristol({ ...circuit, netlist: bad }));
});
