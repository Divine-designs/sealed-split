// A signed, permanent record of a deal check. Only a fingerprint goes on chain; the terms, the answer
// and a random salt stay with the two people as a "proof" they can show later.
import { encodeAbiParameters, encodeFunctionData, decodeFunctionResult, getAddress, keccak256, stringToHex, toHex, isHex, recoverTypedDataAddress } from 'viem';

export const recordAbi = [
  { type: 'function', name: 'record', stateMutability: 'nonpayable', inputs: [{ name: 'receipt', type: 'bytes32' }, { name: 'first', type: 'address' }, { name: 'second', type: 'address' },
    { name: 'deadline', type: 'uint64' }, { name: 'firstSignature', type: 'bytes' }, { name: 'secondSignature', type: 'bytes' }], outputs: [] },
  { type: 'function', name: 'recordedAt', stateMutability: 'view', inputs: [{ type: 'bytes32' }, { type: 'address' }, { type: 'address' }], outputs: [{ type: 'uint64' }] },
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
const deadlineOf = value => { const d = Number(value); if (!Number.isSafeInteger(d) || d <= 0 || d > 0xffffffff) throw new Error('Invalid deadline'); return d; };
// What each wallet is asked to sign (EIP-712). Matches DealRecord.digest. The signature stops being
// usable at `deadline` (seconds), so nobody can hold one and record it much later.
export function receiptTypedData({ chainId, contract, receipt, first, second, deadline }) {
  first = getAddress(first); second = getAddress(second);
  if (first === second) throw new Error('The two people must use different wallets');
  return { domain: { name: 'Sealed Split Deal Record', version: '2', chainId: Number(chainId), verifyingContract: getAddress(contract) },
    types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }],
      Receipt: [{ name: 'receipt', type: 'bytes32' }, { name: 'first', type: 'address' }, { name: 'second', type: 'address' }, { name: 'deadline', type: 'uint64' }] },
    primaryType: 'Receipt', message: { receipt: bytes32(receipt, 'receipt'), first, second, deadline: deadlineOf(deadline) } };
}
// True only when `signature` was made by `signer`'s own key over exactly this message. Contract
// wallets cannot be checked this way; the chain checks them when the record is submitted.
export async function signedBy(typed, signer, signature) {
  try { return (await recoverTypedDataAddress({ ...typed, message: { ...typed.message, deadline: BigInt(typed.message.deadline) }, signature })) === getAddress(signer); } catch { return false; }
}
export const recordCall = ({ receipt, first, second, deadline, firstSignature, secondSignature }) =>
  encodeFunctionData({ abi: recordAbi, functionName: 'record', args: [bytes32(receipt, 'receipt'), getAddress(first), getAddress(second), BigInt(deadlineOf(deadline)), firstSignature, secondSignature] });
// A record belongs to a fingerprint AND an ordered pair of wallets, so the lookup names all three.
export const lookupCall = (receipt, first, second) => encodeFunctionData({ abi: recordAbi, functionName: 'recordedAt', args: [bytes32(receipt, 'receipt'), getAddress(first), getAddress(second)] });
export function readLookup(data) {
  const at = decodeFunctionResult({ abi: recordAbi, functionName: 'recordedAt', data });
  return at === 0n ? null : { at: Number(at) };
}
// The file each person keeps. Everything needed to recompute the fingerprint and find it on chain.
export function makeProof({ chainId, contract, what, circuit, output, salt, first, second }) {
  return { v: 1, chainId: String(chainId), contract: getAddress(contract), what, output: [...output], salt: bytes32(salt, 'salt'),
    first: getAddress(first), second: getAddress(second), circuit: circuitHash(circuit) };
}
export function checkProofShape(p) {
  if (!p || p.v !== 1 || !/^[0-9]+$/.test(String(p.chainId)) || !Array.isArray(p.output) || !p.output.length || p.output.some(bit => bit !== 0 && bit !== 1) ||
      typeof p.what !== 'object' || p.what === null) throw new Error('This is not a Sealed Split record.');
  return { ...p, contract: getAddress(p.contract), first: getAddress(p.first), second: getAddress(p.second), salt: bytes32(p.salt, 'salt'), circuit: bytes32(p.circuit, 'circuit') };
}
