// On a local copy of X Layer: swap real WOKB for real USD₮0 through the rehearsed swap contract.
import { createPublicClient, createWalletClient, http, parseAbi, parseEther, defineChain } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { makeTrade, tradeTypedData, typedForHashing, executeCall } from '../../src/trade.mjs';
const RPC = 'http://127.0.0.1:8547', SWAP = process.argv[2];
const WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b', USDT = '0x779Ded0c9e1022225f8E0630b35a9b54bE713736';
const chain = defineChain({ id: 196, name: 'fork', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC) });
const seller = privateKeyToAccount('0x' + '11'.repeat(32)), buyer = privateKeyToAccount('0x' + '22'.repeat(32)), third = privateKeyToAccount('0x' + '33'.repeat(32));
const w = a => createWalletClient({ account: a, chain, transport: http(RPC) });
const erc = parseAbi(['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)', 'function transfer(address,uint256) returns (bool)', 'function deposit() payable', 'event Transfer(address indexed from, address indexed to, uint256 value)']);
const rpc = (method, params) => pub.request({ method, params });
const mined = hash => pub.waitForTransactionReceipt({ hash });
for (const a of [seller, buyer, third]) await rpc('anvil_setBalance', [a.address, '0x' + parseEther('1').toString(16)]);
// a real holder of USD₮0, found from recent transfers, hands the buyer 1 USD₮0
const head = await pub.getBlockNumber(); let holder;
for (let back = 0n; back < 80n && !holder; back++) {
  const logs = await pub.getLogs({ address: USDT, event: erc[4], fromBlock: head - 100n * (back + 1n) + 1n, toBlock: head - 100n * back });
  for (const l of logs.reverse()) if (await pub.readContract({ address: USDT, abi: erc, functionName: 'balanceOf', args: [l.args.to] }) >= 5_000_000n) { holder = l.args.to; break; }
}
if (!holder) throw new Error('no holder found');
await rpc('anvil_setBalance', [holder, '0x' + parseEther('1').toString(16)]);
await mined(await rpc('eth_sendTransaction', [{ from: holder, to: USDT, data: (await import('viem')).encodeFunctionData({ abi: erc, functionName: 'transfer', args: [buyer.address, 1_000_000n] }) }]));
await mined(await w(seller).writeContract({ address: WOKB, abi: erc, functionName: 'deposit', value: parseEther('0.01') }));
const bal = async () => Object.fromEntries(await Promise.all([['sellerWOKB', WOKB, seller], ['sellerUSDT', USDT, seller], ['buyerWOKB', WOKB, buyer], ['buyerUSDT', USDT, buyer]].map(async ([k, t, a]) => [k, (await pub.readContract({ address: t, abi: erc, functionName: 'balanceOf', args: [a.address] })).toString()])));
const before = await bal();
const terms = { v: 1, maker: 'seller', sellToken: WOKB, sellAmount: parseEther('0.01').toString(), payToken: USDT, prices: ['800000', '820000', '840000', '860000'] };
const now = Number((await pub.getBlock()).timestamp);
const trade = makeTrade({ terms, level: 1, seller: seller.address, buyer: buyer.address, deadline: now + 600, salt: '0x' + '5a'.repeat(32) });
const typed = typedForHashing(tradeTypedData({ chainId: 196n, contract: SWAP, trade }));
const sigS = await seller.signTypedData(typed), sigB = await buyer.signTypedData(typed);
await mined(await w(seller).writeContract({ address: WOKB, abi: erc, functionName: 'approve', args: [SWAP, BigInt(trade.sellAmount)] }));
await mined(await w(buyer).writeContract({ address: USDT, abi: erc, functionName: 'approve', args: [SWAP, BigInt(trade.payAmount)] }));
const receipt = await mined(await w(third).sendTransaction({ to: SWAP, data: executeCall(trade, sigS, sigB) }));
const after = await bal();
console.log('status', receipt.status, 'gas', receipt.gasUsed.toString()); console.log('before', JSON.stringify(before)); console.log('after ', JSON.stringify(after));
let replay = 'accepted (BAD)'; try { await pub.call({ account: third.address, to: SWAP, data: executeCall(trade, sigS, sigB) }); } catch { replay = 'refused'; }
const ok = receipt.status === 'success' && BigInt(after.buyerWOKB) - BigInt(before.buyerWOKB) === BigInt(trade.sellAmount) && BigInt(after.sellerUSDT) - BigInt(before.sellerUSDT) === 820000n && BigInt(before.buyerUSDT) - BigInt(after.buyerUSDT) === 820000n && BigInt(before.sellerWOKB) - BigInt(after.sellerWOKB) === BigInt(trade.sellAmount);
console.log('second run of the same trade:', replay); console.log(ok && replay === 'refused' ? 'REAL TOKENS OK' : 'PROBLEM');
