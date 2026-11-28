import test from 'node:test';
import assert from 'node:assert/strict';
import { hashTypedData, recoverTypedDataAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { templates, checkQuestion, questionCircuit } from '../src/circuits.mjs';
import { circuitHash, termsHash, receiptHash, receiptTypedData, signedBy, recordCall, lookupCall, makeProof, checkProofShape } from '../src/deal-record.mjs';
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

test('each wallet signs a message bound to the fingerprint, both addresses in order, the deadline, the contract and the chain', async () => {
  const receipt = receiptHash(parts()), deadline = 1_800_003_600;
  const base = { chainId: 196n, contract, receipt, first: a.address, second: b.address, deadline };
  const typed = receiptTypedData(base);
  const signature = await a.signTypedData({ ...typed, message: { ...typed.message, deadline: BigInt(deadline) } });
  assert.equal(await recoverTypedDataAddress({ ...typed, message: { ...typed.message, deadline: BigInt(deadline) }, signature }), a.address);
  assert.equal(await signedBy(typed, a.address, signature), true);
  assert.equal(await signedBy(typed, b.address, signature), false);
  assert.equal(await signedBy(receiptTypedData({ ...base, receipt: receiptHash(parts({ output: [0] })) }), a.address, signature), false);
  assert.equal(await signedBy(typed, a.address, '0x00'), false);
  assert.equal(JSON.parse(JSON.stringify(typed)).message.deadline, deadline, 'the message survives the JSON a wallet receives');
  const digest = hashTypedData({ ...typed, message: { ...typed.message, deadline: BigInt(deadline) } });
  for (const change of [{ chainId: 1n }, { contract: '0x00000000000000000000000000000000000000bb' }, { first: b.address, second: a.address }, { receipt: receiptHash(parts({ output: [0] })) }, { deadline: deadline + 1 }]) {
    const other = receiptTypedData({ ...base, ...change });
    assert.notEqual(hashTypedData({ ...other, message: { ...other.message, deadline: BigInt(other.message.deadline) } }), digest);
  }
  assert.throws(() => receiptTypedData({ ...base, second: a.address })); assert.throws(() => receiptTypedData({ ...base, deadline: 0 }));
  assert.match(recordCall({ receipt, first: a.address, second: b.address, deadline, firstSignature: signature, secondSignature: signature }), /^0x[0-9a-f]+$/);
  assert.equal(lookupCall(receipt, a.address, b.address).length, 10 + 3 * 64);
  assert.notEqual(lookupCall(receipt, a.address, b.address), lookupCall(receipt, b.address, a.address));
});

test('a proof carries what is needed to recompute the fingerprint, and a deployment may name the record contract', () => {
  const proof = makeProof({ chainId: 196n, contract, what, circuit, output: [1], salt, first: a.address, second: b.address });
  const read = checkProofShape(JSON.parse(JSON.stringify(proof)));
  assert.equal(receiptHash({ circuit: circuitHash(questionCircuit(read.what.question)), terms: termsHash({ kind: 'question', question: checkQuestion(read.what.question) }), output: read.output, salt: read.salt }), receiptHash(parts()));
  assert.throws(() => checkProofShape({ ...proof, v: 2 })); assert.throws(() => checkProofShape({ ...proof, salt: '0x1' })); assert.throws(() => checkProofShape(null)); assert.throws(() => checkProofShape({ ...proof, output: [] })); assert.throws(() => checkProofShape({ ...proof, output: [1, 2] }));
  const dep = { version: 1, chainId: '196', rpcUrl: 'https://rpc.example', escrow: '0x' + '01'.repeat(20), adapter: '0x' + '02'.repeat(20), processor: '0x' + '03'.repeat(20), circuitId: '7' };
  assert.equal(normalizeDeployment(dep).record, undefined);
  assert.equal(normalizeDeployment({ ...dep, record: '0x' + '04'.repeat(20) }).record.toLowerCase(), '0x' + '04'.repeat(20));
  assert.throws(() => normalizeDeployment({ ...dep, record: '0x' + '03'.repeat(20) }), /distinct/);
  assert.throws(() => normalizeDeployment({ ...dep, record: '0x' + '00'.repeat(20) }));
  assert.throws(() => normalizeDeployment({ ...dep, extra: 1 }));
});
