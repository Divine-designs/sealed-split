// A private token trade: one person sells a fixed amount of one token for one of four prices in
// another token. Each privately ticks the prices they would accept, the settlement circuit draws one
// price, and if both ticked it they sign the same trade and SealedSwap moves both tokens at once.
import { encodeFunctionData, decodeFunctionResult, getAddress, formatUnits, parseUnits, isHex, recoverTypedDataAddress } from 'viem';

export const LEVELS = 4;
export const swapAbi = [
  { type: 'function', name: 'execute', stateMutability: 'nonpayable', inputs: [{ name: 't', type: 'tuple', components: [
      { name: 'seller', type: 'address' }, { name: 'buyer', type: 'address' }, { name: 'sellToken', type: 'address' }, { name: 'sellAmount', type: 'uint256' },
      { name: 'payToken', type: 'address' }, { name: 'payAmount', type: 'uint256' }, { name: 'deadline', type: 'uint64' }, { name: 'salt', type: 'bytes32' }] },
    { name: 'sellerSignature', type: 'bytes' }, { name: 'buyerSignature', type: 'bytes' }], outputs: [] },
  { type: 'function', name: 'cancel', stateMutability: 'nonpayable', inputs: [{ name: 't', type: 'tuple', components: [
      { name: 'seller', type: 'address' }, { name: 'buyer', type: 'address' }, { name: 'sellToken', type: 'address' }, { name: 'sellAmount', type: 'uint256' },
      { name: 'payToken', type: 'address' }, { name: 'payAmount', type: 'uint256' }, { name: 'deadline', type: 'uint64' }, { name: 'salt', type: 'bytes32' }] }], outputs: [] },
  { type: 'function', name: 'state', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'uint8' }] },
];
export const tokenAbi = [
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'allowance', stateMutability: 'view', inputs: [{ type: 'address' }, { type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'approve', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'uint256' }], outputs: [{ type: 'bool' }] },
];
const units = (value, name) => { if (typeof value !== 'string' || !/^[1-9][0-9]{0,59}$/.test(value)) throw new Error('Invalid ' + name); return value; };
// The public terms that travel in the link. Amounts are whole base units, as decimal text.
// `maker` says which side wrote the terms: 'seller' or 'buyer'.
export function checkTerms(t) {
  if (!t || t.v !== 1 || !['seller', 'buyer'].includes(t.maker) || !Array.isArray(t.prices) || t.prices.length !== LEVELS) throw new Error('Invalid trade terms');
  const sellToken = getAddress(t.sellToken), payToken = getAddress(t.payToken);
  if (sellToken === payToken) throw new Error('The two tokens must be different');
  const prices = t.prices.map(p => units(p, 'price'));
  for (let i = 1; i < LEVELS; i++) if (BigInt(prices[i]) <= BigInt(prices[i - 1])) throw new Error('List the four prices from lowest to highest, each one different');
  return Object.freeze({ v: 1, maker: t.maker, sellToken, sellAmount: units(t.sellAmount, 'amount'), payToken, prices: Object.freeze(prices) });
}
// Turn what a person typed ("0.82") into base units, refusing anything that is not a plain positive number.
export function toUnits(text, decimals, name = 'amount') {
  const clean = String(text ?? '').trim();
  if (!/^(0|[1-9][0-9]{0,29})(\.[0-9]{1,30})?$/.test(clean)) throw new Error(`“${name}” needs a plain number, like 0.5 or 120.`);
  const fraction = clean.split('.')[1] ?? '';
  if (fraction.length > decimals) throw new Error(`“${name}” has more decimal places than this token allows (${decimals}).`);
  const value = parseUnits(clean, decimals);
  if (value <= 0n) throw new Error(`“${name}” must be more than zero.`);
  return value.toString();
}
export const fromUnits = (value, decimals) => formatUnits(BigInt(value), decimals);
// The settlement circuit's inputs for one person: four accept bits, then two random bits. The price
// drawn is the XOR of both people's random bits, so neither can steer it alone.
export function drawInputs(accepts, random = globalThis.crypto) {
  if (!Array.isArray(accepts) || accepts.length !== LEVELS || accepts.some(a => typeof a !== 'boolean')) throw new Error('Tick or leave each of the four prices');
  const coin = random.getRandomValues(new Uint8Array(1))[0];
  return Uint8Array.from([...accepts.map(Number), coin & 1, coin >> 1 & 1]);
}
// The circuit's five output bits: a deal flag, then exactly one price flag when there is a deal.
export function readDraw(output) {
  if (!Array.isArray(output) || output.length !== 1 + LEVELS || output.some(b => b !== 0 && b !== 1)) throw new Error('Invalid draw result');
  const picked = output.slice(1), count = picked.reduce((a, b) => a + b, 0);
  if (count !== output[0]) throw new Error('Invalid draw result');
  return output[0] ? { deal: true, level: picked.indexOf(1) } : { deal: false, level: -1 };
}
const bytes32 = (value, name) => { if (!isHex(value) || value.length !== 66) throw new Error('Invalid ' + name); return value.toLowerCase(); };
export function makeTrade({ terms, level, seller, buyer, deadline, salt }) {
  const t = checkTerms(terms);
  if (!Number.isInteger(level) || level < 0 || level >= LEVELS) throw new Error('Invalid price');
  seller = getAddress(seller); buyer = getAddress(buyer);
  if (seller === buyer) throw new Error('The two of you must use different wallets');
  const d = Number(deadline); if (!Number.isSafeInteger(d) || d <= 0 || d > 0xffffffff) throw new Error('Invalid deadline');
  return Object.freeze({ seller, buyer, sellToken: t.sellToken, sellAmount: t.sellAmount, payToken: t.payToken, payAmount: t.prices[level], deadline: d, salt: bytes32(salt, 'salt') });
}
// What each wallet is asked to sign (EIP-712). Matches SealedSwap.digest.
export function tradeTypedData({ chainId, contract, trade }) {
  return { domain: { name: 'Sealed Split Swap', version: '1', chainId: Number(chainId), verifyingContract: getAddress(contract) },
    types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }],
      Trade: [{ name: 'seller', type: 'address' }, { name: 'buyer', type: 'address' }, { name: 'sellToken', type: 'address' }, { name: 'sellAmount', type: 'uint256' },
        { name: 'payToken', type: 'address' }, { name: 'payAmount', type: 'uint256' }, { name: 'deadline', type: 'uint64' }, { name: 'salt', type: 'bytes32' }] },
    primaryType: 'Trade', message: { ...trade } };
}
const forViem = typed => ({ ...typed, message: { ...typed.message, sellAmount: BigInt(typed.message.sellAmount), payAmount: BigInt(typed.message.payAmount), deadline: BigInt(typed.message.deadline) } });
export async function signedBy(typed, signer, signature) {
  try { return (await recoverTypedDataAddress({ ...forViem(typed), signature })) === getAddress(signer); } catch { return false; }
}
const tuple = t => ({ seller: t.seller, buyer: t.buyer, sellToken: t.sellToken, sellAmount: BigInt(t.sellAmount), payToken: t.payToken, payAmount: BigInt(t.payAmount), deadline: BigInt(t.deadline), salt: t.salt });
export const executeCall = (trade, sellerSignature, buyerSignature) => encodeFunctionData({ abi: swapAbi, functionName: 'execute', args: [tuple(trade), sellerSignature, buyerSignature] });
export const cancelCall = trade => encodeFunctionData({ abi: swapAbi, functionName: 'cancel', args: [tuple(trade)] });
// A token's name is whatever its own contract says, so only plain names are displayed at all:
// letters, digits and currency signs, not starting with a digit, no spaces or invisible characters.
export const plainSymbol = s => typeof s === 'string' && s.length <= 24 && /^[\p{L}\p{Sc}][\p{L}\p{N}\p{Sc}._+-]*$/u.test(s);
export const tokenCall = (functionName, args = []) => encodeFunctionData({ abi: tokenAbi, functionName, args });
export const tokenResult = (functionName, data) => decodeFunctionResult({ abi: tokenAbi, functionName, data });
export { forViem as typedForHashing };
