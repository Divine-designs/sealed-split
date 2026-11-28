import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hashTypedData } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { checkTerms, toUnits, fromUnits, drawInputs, readDraw, makeTrade, tradeTypedData, typedForHashing, signedBy, executeCall, cancelCall, plainSymbol, LEVELS } from '../src/trade.mjs';
import { toBristol, evaluateBristolPlain } from '../src/bristol.mjs';
import { normalizeDeployment } from '../src/deployment.mjs';

const seller = privateKeyToAccount('0x' + '11'.repeat(32)), buyer = privateKeyToAccount('0x' + '22'.repeat(32));
const WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b', USDT = '0x779Ded0c9e1022225f8E0630b35a9b54bE713736';
const terms = { v: 1, maker: 'seller', sellToken: WOKB, sellAmount: '10000000000000000', payToken: USDT, prices: ['800000', '820000', '840000', '860000'] };
const circuit = { nIn: 12, nOut: 5, netlist: Uint8Array.from(Buffer.from(readFileSync(new URL('../artifacts/claude-posted-price-4.tapnet.hex', import.meta.url), 'utf8').trim().slice(2), 'hex')) };

test('terms are checked: four rising prices, two different tokens, whole base units', () => {
  assert.deepEqual(checkTerms(structuredClone(terms)).prices, terms.prices);
  for (const bad of [{ ...terms, prices: terms.prices.slice(0, 3) }, { ...terms, prices: ['800000', '800000', '840000', '860000'] }, { ...terms, prices: ['860000', '840000', '820000', '800000'] },
    { ...terms, payToken: WOKB }, { ...terms, sellAmount: '0' }, { ...terms, sellAmount: '1.5' }, { ...terms, sellAmount: 5 }, { ...terms, maker: 'judge' }, { ...terms, v: 2 }, { ...terms, sellToken: '0x123' }, null])
    assert.throws(() => checkTerms(bad));
});

test('typed amounts become base units exactly, and odd input is refused instead of guessed', () => {
  assert.equal(toUnits('0.82', 6), '820000'); assert.equal(toUnits('0.01', 18), '10000000000000000'); assert.equal(toUnits('120', 6), '120000000');
  assert.equal(fromUnits('820000', 6), '0.82');
  for (const bad of ['', '0', '0.0', '-1', '1,5', '1e3', '0x10', ' ', '1.2345678', '.5', '01', 'abc']) assert.throws(() => toUnits(bad, 6), new RegExp('plain number|decimal places|more than zero'), bad);
});

test('the draw gives a deal only on a price both ticked, and the two random bits decide which price is looked at', () => {
  const compiled = toBristol(circuit);
  let deals = 0, misses = 0;
  for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) for (let ca = 0; ca < 4; ca++) for (let cb = 0; cb < 4; cb++) {
    const A = [0, 1, 2, 3].map(i => Boolean(a >> i & 1)), B = [0, 1, 2, 3].map(i => Boolean(b >> i & 1));
    const ia = drawInputs(A, { getRandomValues: x => { x[0] = ca; return x; } }), ib = drawInputs(B, { getRandomValues: x => { x[0] = cb; return x; } });
    const r = readDraw(evaluateBristolPlain(compiled, [...ia, ...ib])), level = ca ^ cb;
    assert.deepEqual(r, A[level] && B[level] ? { deal: true, level } : { deal: false, level: -1 });
    r.deal ? deals++ : misses++;
  }
  assert.equal(deals + misses, 4096); assert.ok(deals > 0 && misses > 0);
  assert.throws(() => drawInputs([true, false, true])); assert.throws(() => drawInputs([1, 0, 1, 0]));
  for (const bad of [[1, 0, 0, 0, 0], [0, 1, 0, 0, 0], [1, 1, 1, 0, 0], [1, 0, 0, 0], [2, 0, 0, 0, 0]]) assert.throws(() => readDraw(bad));
});

test('both wallets sign one trade, bound to its people, tokens, amounts, deadline, contract and chain', async () => {
  const contract = '0x00000000000000000000000000000000000000Aa', salt = '0x' + 'ab'.repeat(32);
  const trade = makeTrade({ terms, level: 1, seller: seller.address, buyer: buyer.address, deadline: 1_800_001_800, salt });
  assert.equal(trade.payAmount, '820000'); assert.equal(trade.sellAmount, terms.sellAmount);
  const typed = tradeTypedData({ chainId: 196n, contract, trade });
  assert.deepEqual(JSON.parse(JSON.stringify(typed)).message, { ...trade }, 'the message survives the JSON a wallet receives');
  const signature = await seller.signTypedData(typedForHashing(typed));
  assert.equal(await signedBy(typed, seller.address, signature), true); assert.equal(await signedBy(typed, buyer.address, signature), false);
  const digest = hashTypedData(typedForHashing(typed));
  for (const change of [{ level: 2 }, { seller: buyer.address, buyer: seller.address }, { deadline: 1_800_001_801 }, { salt: '0x' + 'ac'.repeat(32) }]) {
    const other = tradeTypedData({ chainId: 196n, contract, trade: makeTrade({ terms, level: 1, seller: seller.address, buyer: buyer.address, deadline: 1_800_001_800, salt, ...change }) });
    assert.notEqual(hashTypedData(typedForHashing(other)), digest); assert.equal(await signedBy(other, seller.address, signature), false);
  }
  assert.notEqual(hashTypedData(typedForHashing(tradeTypedData({ chainId: 1n, contract, trade }))), digest);
  assert.throws(() => makeTrade({ terms, level: 4, seller: seller.address, buyer: buyer.address, deadline: 1, salt }));
  assert.throws(() => makeTrade({ terms, level: 1, seller: seller.address, buyer: seller.address, deadline: 1, salt }));
  assert.match(executeCall(trade, signature, signature), /^0x[0-9a-f]+$/); assert.equal(LEVELS, 4);
});

test('the browser and the contract hash a trade to the same fingerprint', () => {
  // The same fixed trade is hashed by the contract in contracts/test/SealedSwap.t.sol.
  const trade = { seller: '0x1111111111111111111111111111111111111111', buyer: '0x2222222222222222222222222222222222222222', sellToken: WOKB, sellAmount: '10000000000000000', payToken: USDT, payAmount: '820000', deadline: 1800001800, salt: '0x' + 'abcd'.padStart(64, '0') };
  assert.equal(hashTypedData(typedForHashing(tradeTypedData({ chainId: 196n, contract: '0x00000000000000000000000000000000005Ea1ed', trade }))), '0x2f24e35e340b2d9e920ee8140f2724ce25204adbaf19926211c3efd892ae397a');
});

test('only plain token names are displayed', () => {
  for (const ok of ['USDT', 'USD₮0', 'WOKB', 'stETH', 'a.b-c_d+e']) assert.equal(plainSymbol(ok), true, ok);
  for (const bad of ['', '000 USDT', '86 USDT', '1INCH', 'US DT', 'USDT\u200b', '\u202eTDSU', 'USDT\n', 'x'.repeat(25), 5, null, '<b>']) assert.equal(plainSymbol(bad), false, String(bad));
});
test('a cancel call names the same trade as the swap call', () => {
  const trade = makeTrade({ terms, level: 1, seller: seller.address, buyer: buyer.address, deadline: 1800000600, salt: '0x' + '07'.repeat(32) });
  assert.match(cancelCall(trade), /^0x[0-9a-f]{8}/); assert.equal(executeCall(trade, '0x' + '00'.repeat(65), '0x' + '00'.repeat(65)).slice(10, 10 + 64 * 8).length, 512);
  assert.ok(executeCall(trade, '0x' + '00'.repeat(65), '0x' + '00'.repeat(65)).includes(cancelCall(trade).slice(10)));
});

test('a deployment may name the swap contract', () => {
  const dep = { version: 1, chainId: '196', rpcUrl: 'https://rpc.example', escrow: '0x' + '01'.repeat(20), adapter: '0x' + '02'.repeat(20), processor: '0x' + '03'.repeat(20), circuitId: '7' };
  assert.equal(normalizeDeployment(dep).swap, undefined);
  assert.equal(normalizeDeployment({ ...dep, record: '0x' + '04'.repeat(20), swap: '0x' + '05'.repeat(20) }).swap.toLowerCase(), '0x' + '05'.repeat(20));
  assert.throws(() => normalizeDeployment({ ...dep, swap: '0x' + '02'.repeat(20) }), /distinct/);
  assert.throws(() => normalizeDeployment({ ...dep, swap: '0x' + '00'.repeat(20) }));
});
