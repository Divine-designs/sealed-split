import { assertCircuitSnapshot } from './circuit-chain.mjs';
import { getAddress, zeroAddress } from 'viem';
import { coreABI, adapterABI } from './session-abi.mjs';

// One numbered-block snapshot; RPC trust and core upgrade/admin trust remain.
// Does not assert that this is the live OKX marketplace contract.
export async function assertJobSnapshot(s, client, { blockNumber, now }) {
  if (BigInt(await client.getChainId()) !== s.chainId) throw new Error('RPC chain mismatch');
  const block = await client.getBlock({ blockNumber });
  if (block.number !== blockNumber || typeof block.timestamp !== 'bigint' ||
      block.timestamp > now + 30n || block.timestamp + 120n < now || !block.hash) throw new Error('Stale/invalid chain snapshot');
  if (s.expiresAt <= block.timestamp) throw new Error('Session expired on chain');
  const read = (address, abi, functionName, args = []) => client.readContract({ address, abi, functionName, args, blockNumber });
  const [j, platformFeeBP, evaluatorFeeBP, treasury, core, nonce, feeRecipient, fallbackAuthority] = await Promise.all([
    read(s.escrow, coreABI, 'getJob', [s.jobId]), read(s.escrow, coreABI, 'platformFeeBP'),
    read(s.escrow, coreABI, 'evaluatorFeeBP'), read(s.escrow, coreABI, 'platformTreasury'),
    read(s.adapter, adapterABI, 'core'), read(s.adapter, adapterABI, 'nonces', [s.jobId]),
    read(s.adapter, adapterABI, 'feeRecipient'), read(s.adapter, adapterABI, 'fallbackAuthority'),
  ]);
  if (j.status !== 1 || getAddress(j.hook) !== zeroAddress || getAddress(j.evaluator) !== s.adapter) throw new Error('Job not eligible for partial settlement');
  const snapshot = {
    client: getAddress(j.client), provider: getAddress(j.provider), token: getAddress(j.paymentToken),
    payoutReceiver: getAddress(j.payoutReceiver) === zeroAddress ? getAddress(j.provider) : getAddress(j.payoutReceiver),
    budget: j.budget, priorSettled: j.settledAmount, jobExpiresAt: BigInt(j.expiredAt),
    platformFeeBP, evaluatorFeeBP, platformTreasury: getAddress(treasury), escrow: getAddress(core),
    adapterNonce: nonce, feeRecipient: getAddress(feeRecipient), fallbackAuthority: getAddress(fallbackAuthority),
  };
  for (const [key, value] of Object.entries(snapshot)) if (s[key] !== value) throw new Error('Stale job field: ' + key);
  await assertCircuitSnapshot(s, client, blockNumber);
  const after = await client.getBlock({ blockNumber });
  if (after.hash !== block.hash) throw new Error('Chain snapshot changed');
  return Object.freeze({ blockNumber, blockHash: block.hash });
}
