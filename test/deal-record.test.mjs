import test from 'node:test';
import assert from 'node:assert/strict';
import { hashTypedData, recoverTypedDataAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { templates, checkQuestion, questionCircuit } from '../src/circuits.mjs';
import { circuitHash, termsHash, receiptHash, receiptTypedData, recordCall, lookupCall, makeProof, checkProofShape } from '../src/deal-record.mjs';
import { normalizeDeployment } from '../src/deployment.mjs';

const a = privateKeyToAccount('0x' + '11'.repeat(32)), b = privateKeyToAccount('0x' + '22'.repeat(32));
const question = checkQuestion(templates[0].question), what = { kind: 'question', question }, circuit = questionCircuit(question);
const salt = '0x' + 'ab'.repeat(32), contract = '0x00000000000000000000000000000000000000Aa';
const parts = (over = {}) => ({ circuit: circuitHash(circuit), terms: termsHash(what), output: [1], salt, ...over });

test('the fingerprint changes with the circuit, the terms, the answer or the salt, and with nothing else', () => {
  const base = receiptHash(parts());
  assert.match(base, /^0x[0-9a-f]{64}$/);
  assert.equal(receiptHash(parts()), base);
  assert.equal(termsHash({ kind: 'question', question: checkQuestion(structuredClone(templates[0].question)) }), termsHash(what));
  assert.notEqual(receiptHash(parts({ output: [0] })), base);
  assert.notEqual(receiptHash(parts({ salt: '0x' + 'ac'.repeat(32) })), base);
  assert.notEqual(receiptHash(parts({ terms: termsHash({ kind: 'question', question: { ...question, title: 'Other' } }) })), base);
  assert.notEqual(receiptHash(parts({ circuit: circuitHash(questionCircuit({ ...question, show: 'terms' })) })), base);
  for (const bad of [{ output: [] }, { output: [2] }, { salt: '0x12' }, { circuit: 'nope' }]) assert.throws(() => receiptHash(parts(bad)));
});

test('each wallet signs a message bound to the fingerprint, both addresses in order, the contract and the chain', async () => {
  const receipt = receiptHash(parts());
  const typed = receiptTypedData({ chainId: 196n, contract, receipt, first: a.address, second: b.address });
  const signature = await a.signTypedData(typed);
  assert.equal(await recoverTypedDataAddress({ ...typed, signature }), a.address);
  const digest = hashTypedData(typed);
  for (const change of [{ chainId: 1n }, { contract: '0x00000000000000000000000000000000000000bb' }, { first: b.address, second: a.address }, { receipt: receiptHash(parts({ output: [0] })) }])
    assert.notEqual(hashTypedData(receiptTypedData({ chainId: 196n, contract, receipt, first: a.address, second: b.address, ...change })), digest);
  assert.throws(() => receiptTypedData({ chainId: 196n, contract, receipt, first: a.address, second: a.address }));
  assert.match(recordCall({ receipt, first: a.address, second: b.address, firstSignature: signature, secondSignature: signature }), /^0x[0-9a-f]+$/);
  assert.equal(lookupCall(receipt).length, 10 + 64);
});

test('a proof carries what is needed to recompute the fingerprint, and a deployment may name the record contract', () => {
  const proof = makeProof({ chainId: 196n, contract, what, circuit, output: [1], salt, first: a.address, second: b.address, transaction: '0x' + '33'.repeat(32) });
  const read = checkProofShape(JSON.parse(JSON.stringify(proof)));
  assert.equal(receiptHash({ circuit: circuitHash(questionCircuit(read.what.question)), terms: termsHash({ kind: 'question', question: checkQuestion(read.what.question) }), output: read.output, salt: read.salt }), receiptHash(parts()));
  assert.throws(() => checkProofShape({ ...proof, v: 2 })); assert.throws(() => checkProofShape({ ...proof, salt: '0x1' })); assert.throws(() => checkProofShape(null));
  const dep = { version: 1, chainId: '196', rpcUrl: 'https://rpc.example', escrow: '0x' + '01'.repeat(20), adapter: '0x' + '02'.repeat(20), processor: '0x' + '03'.repeat(20), circuitId: '7' };
  assert.equal(normalizeDeployment(dep).record, undefined);
  assert.equal(normalizeDeployment({ ...dep, record: '0x' + '04'.repeat(20) }).record.toLowerCase(), '0x' + '04'.repeat(20));
  assert.throws(() => normalizeDeployment({ ...dep, record: '0x' + '03'.repeat(20) }), /distinct/);
  assert.throws(() => normalizeDeployment({ ...dep, record: '0x' + '00'.repeat(20) }));
  assert.throws(() => normalizeDeployment({ ...dep, extra: 1 }));
});
