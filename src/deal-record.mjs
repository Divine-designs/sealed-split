// A signed, permanent record of a deal check. Only a fingerprint goes on chain; the terms, the answer
// and a random salt stay with the two people as a "proof" they can show later.
import { encodeAbiParameters, encodeFunctionData, decodeFunctionResult, getAddress, keccak256, stringToHex, toHex, isHex } from 'viem';

export const recordAbi = [
  { type: 'function', name: 'record', stateMutability: 'nonpayable', inputs: [{ name: 'receipt', type: 'bytes32' }, { name: 'first', type: 'address' }, { name: 'second', type: 'address' },
    { name: 'firstSignature', type: 'bytes' }, { name: 'secondSignature', type: 'bytes' }], outputs: [] },
  { type: 'function', name: 'records', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ name: 'first', type: 'address' }, { name: 'second', type: 'address' }, { name: 'at', type: 'uint64' }] },
];
const bytes32 = (value, name) => { if (!isHex(value) || value.length !== 66) throw new Error('Invalid ' + name); return value.toLowerCase(); };
// The circuit: its pin counts and its exact NAND netlist.
export const circuitHash = ({ nIn, nOut, netlist }) =>
  keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }, { type: 'bytes' }], [BigInt(nIn), BigInt(nOut), toHex(netlist)]));
// The terms, as the exact text both browsers hold. `what` must already be the validated, normalised object.
export const termsText = what => JSON.stringify(what);
export const termsHash = what => keccak256(stringToHex(termsText(what)));
// What goes on chain: one hash over the circuit, the terms, the answer and a salt only the two people know.
export function receiptHash({ circuit, terms, output, salt }) {
  if (!Array.isArray(output) || !output.length || output.length > 4096 || output.some(bit => bit !== 0 && bit !== 1)) throw new Error('Invalid result');
  return keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes' }, { type: 'bytes32' }],
    [bytes32(circuit, 'circuit'), bytes32(terms, 'terms'), toHex(Uint8Array.from(output)), bytes32(salt, 'salt')]));
}
// What each wallet is asked to sign (EIP-712). Matches DealRecord.digest.
export function receiptTypedData({ chainId, contract, receipt, first, second }) {
  first = getAddress(first); second = getAddress(second);
  if (first === second) throw new Error('The two people must use different wallets');
  return { domain: { name: 'Sealed Split Deal Record', version: '1', chainId: Number(chainId), verifyingContract: getAddress(contract) },
    types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }],
      Receipt: [{ name: 'receipt', type: 'bytes32' }, { name: 'first', type: 'address' }, { name: 'second', type: 'address' }] },
    primaryType: 'Receipt', message: { receipt: bytes32(receipt, 'receipt'), first, second } };
}
export const recordCall = ({ receipt, first, second, firstSignature, secondSignature }) =>
  encodeFunctionData({ abi: recordAbi, functionName: 'record', args: [bytes32(receipt, 'receipt'), getAddress(first), getAddress(second), firstSignature, secondSignature] });
export const lookupCall = receipt => encodeFunctionData({ abi: recordAbi, functionName: 'records', args: [bytes32(receipt, 'receipt')] });
export function readLookup(data) {
  const [first, second, at] = decodeFunctionResult({ abi: recordAbi, functionName: 'records', data });
  return at === 0n ? null : { first, second, at: Number(at) };
}
// The file each person keeps. Everything needed to recompute the fingerprint and find it on chain.
export function makeProof({ chainId, contract, what, circuit, output, salt, first, second, transaction }) {
  return { v: 1, chainId: String(chainId), contract: getAddress(contract), what, output: [...output], salt: bytes32(salt, 'salt'),
    first: getAddress(first), second: getAddress(second), circuit: circuitHash(circuit), transaction: transaction ?? null };
}
export function checkProofShape(p) {
  if (!p || p.v !== 1 || !/^[0-9]+$/.test(String(p.chainId)) || !Array.isArray(p.output) || typeof p.what !== 'object' || p.what === null) throw new Error('This is not a Sealed Split record.');
  return { ...p, contract: getAddress(p.contract), first: getAddress(p.first), second: getAddress(p.second), salt: bytes32(p.salt, 'salt'), circuit: bytes32(p.circuit, 'circuit') };
}
