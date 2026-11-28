import { getAddress, hashTypedData, recoverTypedDataAddress } from 'viem';
// Shared with session and payout checks; matches pinned OpenZeppelin 5.6.1.
const signatureABI = [{ type: 'function', name: 'isValidSignature', stateMutability: 'view',
  inputs: [{ name: 'hash', type: 'bytes32' }, { name: 'signature', type: 'bytes' }], outputs: [{ type: 'bytes4' }] }];

export async function verifyTypedSigner({ typed, signer, signature, publicClient, blockNumber }) {
  if (typeof blockNumber !== 'bigint' || blockNumber < 0n) throw new Error('Pinned verification block required');
  signer = getAddress(signer);
  if (typeof signature !== 'string' || !/^0x(?:[0-9a-fA-F]{2})+$/.test(signature) || signature.length > 32770) throw new Error('Invalid signature encoding');
  if (BigInt(await publicClient.getChainId()) !== BigInt(typed.domain.chainId)) throw new Error('RPC chain mismatch');
  const code = await publicClient.getBytecode({ address: signer, blockNumber });
  if (code !== undefined && (typeof code !== 'string' || !/^0x(?:[0-9a-fA-F]{2})*$/.test(code))) throw new Error('Invalid account code response');
  const hasCode = code !== undefined && code !== '0x';
  let valid = false;
  // Match OpenZeppelin's bytes-signature ECDSA encoding: 65 bytes, low-s, v=27/28.
  const sig = signature;
  const canonicalECDSA = sig.length === 132 && ['1b', '1c'].includes(sig.slice(-2).toLowerCase()) &&
    BigInt('0x' + sig.slice(66, 130)) <= 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;
  if (!hasCode && canonicalECDSA) {
    try { valid = getAddress(await recoverTypedDataAddress({ ...typed, signature: sig })) === signer; } catch { /* Invalid code-less account signature. */ }
  }
  if (hasCode) {
    try {
      valid = (await publicClient.readContract({ address: signer, abi: signatureABI,
        functionName: 'isValidSignature', args: [hashTypedData(typed), signature], blockNumber }))?.toLowerCase() === '0x1626ba7e';
    } catch { valid = false; }
  }
  return valid;
}
