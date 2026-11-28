// Questions: the generated NAND netlist, its form for the private engine and the plain rule must
// agree, and the real engine must return the same answers with each side holding only its own input.
import test from 'node:test';
import assert from 'node:assert/strict';
import { templates, questionCircuit, questionRule, answerBits, readQuestion, checkQuestion, termRule, netlistHex, NUMBER_MAX } from '../src/circuits.mjs';
import { compileCircuit, evaluateBristolPlain, toBristol } from '../src/bristol.mjs';
import { startParty } from '../browser/engine.mjs';
import { NodeWebWorker } from '../scripts/node-webworker-shim.mjs';

// Independent reference for TAP-02: signals 0 and 1 are constants, then inputs, then one per NAND gate.
function evaluateNetlist({ nIn, nOut, netlist }, inputs) {
  assert.equal(inputs.length, nIn);
  const signals = [0, 1, ...inputs];
  for (let o = 0; o < netlist.length; o += 7) {
    assert.equal(netlist[o], 0);
    const a = netlist[o + 1] << 16 | netlist[o + 2] << 8 | netlist[o + 3], b = netlist[o + 4] << 16 | netlist[o + 5] << 8 | netlist[o + 6];
    assert.ok(a < signals.length && b < signals.length);
    signals.push(1 - (signals[a] & signals[b]));
  }
  return signals.slice(-nOut);
}
let seed = 0x5ea1ed;
const rand = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
const mixed = { v: 1, title: 'Mixed', people: ['A', 'B'], show: 'terms', terms: [
  { label: 'Price', type: 'number', atLeast: 'first', asks: ['most', 'least'] },
  { label: 'Exclusive', type: 'yes', asks: ['ok?', 'ok?'] },
  { label: 'Size', type: 'number', atLeast: 'second', asks: ['fewest', 'most'] }] };
const questions = [...templates.map(t => t.question), mixed, { ...mixed, show: 'all' }, ...templates.slice(0, 1).map(t => ({ ...t.question, show: 'terms' }))];
// values that sit on and around every boundary, plus random ones
const sample = type => type === 'yes' ? rand(2) : [0, 1, NUMBER_MAX, NUMBER_MAX - 1, 500, 501, 499, rand(NUMBER_MAX + 1), rand(1000)][rand(9)];

for (const [index, question] of questions.entries()) {
  test(`question ${index} "${question.title}" (${question.show}): netlist, engine form and rule agree on 4,000 sampled answers`, () => {
    const circuit = questionCircuit(question), compiled = compileCircuit(circuit, { split: circuit.split });
    assert.deepEqual(compiled.inputBitsPerParty, [circuit.split, circuit.split]);
    assert.equal(circuit.nOut, question.show === 'terms' ? question.terms.length : 1);
    for (let k = 0; k < 4000; k++) {
      const a = question.terms.map(t => sample(t.type)), b = question.terms.map((t, i) => k % 3 === 0 && t.type === 'number' ? a[i] + [-1, 0, 1][rand(3)] : sample(t.type))
        .map((v, i) => Math.min(Math.max(v, 0), question.terms[i].type === 'yes' ? 1 : NUMBER_MAX));
      const bits = [...answerBits(question, a), ...answerBits(question, b)], expected = questionRule(question, a, b);
      assert.deepEqual(evaluateNetlist(circuit, bits), expected, JSON.stringify([a, b]));
      assert.deepEqual(evaluateBristolPlain(compiled, bits), expected, JSON.stringify([a, b]));
    }
    assert.match(netlistHex(circuit), /^0x(?:[0-9a-f]{14})+$/);
    assert.deepEqual(netlistHex(questionCircuit(structuredClone(question))), netlistHex(circuit), 'the same question always gives the same bytes');
  });
}

test('questions and answers are validated; results read in plain words', () => {
  const q = templates[0].question;
  for (const bad of [null, { ...q, v: 2 }, { ...q, terms: [] }, { ...q, terms: Array(7).fill(q.terms[0]) }, { ...q, show: 'none' }, { ...q, title: 'x'.repeat(81) },
    { ...q, people: ['only one'] }, { ...q, terms: [{ ...q.terms[0], atLeast: 'neither' }] }, { ...q, terms: [{ ...q.terms[0], label: 'line\nbreak' }] }])
    assert.throws(() => checkQuestion(bad));
  for (const hidden of ['Price\u202eeerf', 'Pri\u200bce', '\ufeffPrice']) assert.throws(() => checkQuestion({ ...q, terms: [{ ...q.terms[0], label: hidden }] }));
  assert.match(termRule(q, 0), /^Fits when the number from Client is at least the number from Freelancer\.$/);
  assert.match(termRule(templates[1].question, 1), /^Fits when the number from Seller is at least the number from Buyer\.$/);
  assert.equal(termRule(mixed, 1), 'Fits when you both say yes.');
  assert.throws(() => answerBits(q, [1, 2]));
  assert.throws(() => answerBits(q, [1, 2, NUMBER_MAX + 1]));
  assert.throws(() => answerBits(q, [1, 2.5, 3]));
  assert.throws(() => answerBits(mixed, [1, 2, 3]), /yes or no/);
  assert.equal(readQuestion(q, [1]).fits, true); assert.equal(readQuestion(q, [0]).terms, null);
  assert.deepEqual(readQuestion(mixed, [1, 0, 1]).terms.map(t => t.fits), [true, false, true]);
  assert.throws(() => toBristol(questionCircuit(q)), /Unsupported circuit/);
  const latch = Uint8Array.from(questionCircuit(q).netlist); latch[0] = 1;
  assert.throws(() => compileCircuit({ nIn: 120, nOut: 1, netlist: latch }, { split: 60 }), /Unsupported gate/);
});

test('the real private engine answers a three-term question and a yes question, each side holding only its own answers', async () => {
  const previous = globalThis.Worker; globalThis.Worker = NodeWebWorker;
  try {
    const runs = [[templates[0].question, [1200, 14, 30], [900, 10, 20]], [templates[0].question, [1200, 14, 30], [900, 15, 20]], [templates[0].question, [900, 14, 30], [900, 14, 30]],
      [{ ...templates[1].question, show: 'terms' }, [105, 5000, 24], [100, 4000, 30]], [templates[3].question, [1], [1]], [templates[3].question, [1], [0]]];
    for (const [question, a, b] of runs) {
      const circuit = questionCircuit(question), compiled = compileCircuit(circuit, { split: circuit.split });
      const own = [Uint8Array.from(answerBits(question, a)), Uint8Array.from(answerBits(question, b))], parties = [];
      for (let party = 0; party < 2; party++) parties.push(startParty({ party, compiled, ownBits: own[party], timeoutMs: 60000, outputCheck: 'none',
        send(channel, data) { queueMicrotask(() => parties[1 - party].receive(channel, data)); } }));
      try {
        const results = await Promise.all(parties.map(p => p.result));
        for (const r of results) assert.deepEqual(r.output, questionRule(question, a, b), JSON.stringify([question.title, a, b]));
      } finally { parties.forEach(p => p.cancel()); }
    }
  } finally { globalThis.Worker = previous; }
});
