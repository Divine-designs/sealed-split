// On a local copy of X Layer: a real holder of USD₮0, found from recent transfers, hands the test buyer 5 USD₮0.
import { createPublicClient, http, parseAbi, encodeFunctionData } from 'viem';
const RPC = process.argv[2], BUYER = process.argv[3], USDT = '0x779Ded0c9e1022225f8E0630b35a9b54bE713736';
const pub = createPublicClient({ transport: http(RPC) });
const erc = parseAbi(['function balanceOf(address) view returns (uint256)', 'function transfer(address,uint256) returns (bool)', 'event Transfer(address indexed from, address indexed to, uint256 value)']);
const head = await pub.getBlockNumber(); let holder;
for (let back = 0n; back < 80n && !holder; back++) {
  const logs = await pub.getLogs({ address: USDT, event: erc[2], fromBlock: head - 100n * (back + 1n) + 1n, toBlock: head - 100n * back });
  for (const l of logs.reverse()) if (await pub.readContract({ address: USDT, abi: erc, functionName: 'balanceOf', args: [l.args.to] }) >= 20_000_000n) { holder = l.args.to; break; }
}
if (!holder) throw new Error('no holder found');
await pub.request({ method: 'anvil_setBalance', params: [holder, '0xde0b6b3a7640000'] });
const hash = await pub.request({ method: 'eth_sendTransaction', params: [{ from: holder, to: USDT, data: encodeFunctionData({ abi: erc, functionName: 'transfer', args: [BUYER, 5_000_000n] }) }] });
await pub.waitForTransactionReceipt({ hash });
console.log('buyer USD₮0:', (await pub.readContract({ address: USDT, abi: erc, functionName: 'balanceOf', args: [BUYER] })).toString());
