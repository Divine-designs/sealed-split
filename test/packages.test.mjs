import test from 'node:test';
import assert from 'node:assert/strict';
import { bitsOf, circuitDigest, compileSelector, compatibleCounterpartInputs,
  decodeSelection, evaluatePlain, selectPackage, validateCircuit } from '../src/packages.mjs';

test('encoded NAND circuits match independent package-selection oracle, exhaustively for 1..5 packages', () => {
  for (let n = 1; n <= 5; n++) {
    const circuit = compileSelector(n);
    for (let a = 0; a < 2 ** n; a++) for (let b = 0; b < 2 ** n; b++) {
      const alice = bitsOf(a, n), bob = bitsOf(b, n);
      const expected = selectPackage(alice, bob);
      assert.equal(decodeSelection(evaluatePlain(circuit, [...alice, ...bob])), expected);
      assert.equal(selectPackage(bob, alice), expected);
    }
  }
});

test('32-package boundary: no match, first match, last match and multiple matches', () => {
  const circuit = compileSelector(32);
  const all = Array(32).fill(1), none = Array(32).fill(0), last = bitsOf(2 ** 31, 32);
  for (const [a, b, expected] of [[all, none, null], [all, all, 0], [all, last, 31], [last, last, 31]]) {
    assert.equal(decodeSelection(evaluatePlain(circuit, [...a, ...b])), expected);
  }
});

test('public output can leave multiple inputs possible, but does not guarantee it', () => {
  assert.equal(compatibleCounterpartInputs([1, 1, 0, 0], 1).length, 4);
  assert.deepEqual(compatibleCounterpartInputs([1, 1, 1, 1], null), [[0, 0, 0, 0]]);
  assert.equal(compatibleCounterpartInputs([0, 0, 0, 0], null).length, 16);
  assert.equal(compatibleCounterpartInputs([0, 1, 0, 0], 0).length, 0);
});

test('the observed input is always in its inference class; classes partition the domain', () => {
  for (let a = 0; a < 16; a++) {
    const own = bitsOf(a, 4);
    const classes = [null, 0, 1, 2, 3].map(result => compatibleCounterpartInputs(own, result));
    assert.equal(classes.reduce((sum, entries) => sum + entries.length, 0), 16);
    for (let b = 0; b < 16; b++) {
      const other = bitsOf(b, 4);
      assert(compatibleCounterpartInputs(own, selectPackage(own, other))
        .some(candidate => candidate.every((bit, i) => bit === other[i])));
    }
  }
});

test('midpoint exactly reveals the other submitted input without rounding', () => {
  for (let seller = 0; seller <= 100; seller++) for (let buyer = seller; buyer <= 100; buyer++) {
    const midpoint = (seller + buyer) / 2;
    assert.equal(2 * midpoint - buyer, seller);
    assert.equal(2 * midpoint - seller, buyer);
  }
});

test('ordered monetary splits reveal the provider threshold on every successful match', () => {
  // Packages increase in provider payment. Providers accept a suffix;
  // buyers accept a prefix. First-match therefore reveals the provider cutoff.
  for (let minimum = 0; minimum < 4; minimum++) {
    const provider = Array.from({ length: 4 }, (_, i) => Number(i >= minimum));
    for (let maximum = minimum; maximum < 4; maximum++) {
      const buyer = Array.from({ length: 4 }, (_, i) => Number(i <= maximum));
      assert.equal(selectPackage(buyer, provider), minimum);
    }
  }
});

test('malformed netlists, unsupported gates and wrong inputs are rejected', () => {
  const good = compileSelector(4);
  for (const n of [0, -1, 1.5, 33, NaN]) assert.throws(() => compileSelector(n));
  assert.throws(() => validateCircuit({ ...good, netlist: good.netlist.subarray(1) }));
  const badOp = Buffer.from(good.netlist); badOp[0] = 1;
  assert.throws(() => validateCircuit({ ...good, netlist: badOp }));
  const future = Buffer.from(good.netlist); future.writeUIntBE(10, 1, 3);
  assert.throws(() => validateCircuit({ ...good, netlist: future }));
  assert.throws(() => evaluatePlain(good, Array(8).fill(2)));
  assert.throws(() => evaluatePlain(good, Array(7).fill(0)));
  assert.throws(() => decodeSelection([1, 1, 1]));
  assert.throws(() => decodeSelection([0, 1, 0]));
  assert.throws(() => decodeSelection([1, 0, 0]));
});

test('artifact digest binds pins as well as gate bytes', () => {
  const circuit = compileSelector(4);
  assert.equal(circuitDigest(circuit), circuitDigest(compileSelector(4)));
  assert.notEqual(circuitDigest(circuit), circuitDigest({ ...circuit, nOut: 1 }));
  const changed = Buffer.from(circuit.netlist); changed.writeUIntBE(0, 1, 3);
  assert.notEqual(circuitDigest(circuit), circuitDigest({ ...circuit, netlist: changed }));
});
