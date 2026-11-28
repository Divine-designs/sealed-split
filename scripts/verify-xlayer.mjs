// Read-only: check every claim this repository makes about X Layer against X Layer itself.
// Sends nothing and needs no wallet.   npm run verify            (about two minutes)
//                                      npm run verify -- --quick (samples the big check)
import { readFileSync, existsSync } from 'node:fs';
import { encodeFunctionData, decodeFunctionResult, parseAbi } from 'viem';
import { evaluatePlain } from '../src/packages.mjs';
import { templates, questionCircuit, netlistHex, answerBits, readQuestion } from '../src/circuits.mjs';
const at = p => new URL('../' + p, import.meta.url), quick = process.argv.includes('--quick');
const dep = JSON.parse(readFileSync(at('deployments/xlayer.json'), 'utf8'));
const abi = parseAbi(['function eval(uint256,bytes) view returns (bytes)', 'function netlist(uint256) view returns (bytes)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)',
  'function owner() view returns (address)', 'function eip712Domain() view returns (bytes1,string,string,uint256,address,bytes32,uint256[])']);
let id = 0;
async function rpc(method, params) {
  const body = JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params });
  for (let attempt = 0; attempt < 8; attempt++) {
    try { const a = await (await fetch(dep.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(20000) })).json();
      if ('result' in a) return a.result; if (a.error && /revert|execution/i.test(a.error.message ?? '')) throw Object.assign(new Error(a.error.message), { reverted: true }); }
    catch (e) { if (e.reverted) throw e; }
    await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
  }
  throw new Error('X Layer did not answer ' + method);
}
const call = async (to, functionName, args = []) => decodeFunctionResult({ abi, functionName, data: await rpc('eth_call', [{ to, data: encodeFunctionData({ abi, functionName, args }) }, 'latest']) });
const pack = bits => { const out = new Uint8Array(Math.ceil(bits.length / 8)); bits.forEach((b, i) => { if (b) out[i >> 3] |= 1 << (i & 7); }); return '0x' + Buffer.from(out).toString('hex'); };
const results = [];
async function check(name, fn) {
  try { const note = await fn(); results.push(note?.skip ? 'skip' : 'ok'); console.log(`${note?.skip ? 'skip' : ' ok '}  ${name}${note?.skip ? ': ' + note.skip : typeof note === 'string' ? ': ' + note : ''}`); }
  catch (e) { results.push('FAIL'); console.log(`FAIL  ${name}: ${String(e.message).slice(0, 200)}`); }
}
const must = (cond, message) => { if (!cond) throw new Error(message); };
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

await check('the network is X Layer mainnet (chain 196)', async () => must(BigInt(await rpc('eth_chainId', [])) === 196n && dep.chainId === '196', 'another chain answered'));

// ---- circuits
const settle = { nIn: 12, nOut: 5, hex: readFileSync(at('artifacts/claude-posted-price-4.tapnet.hex'), 'utf8').trim() };
settle.netlist = Buffer.from(settle.hex.slice(2), 'hex');
await check(`circuit ${dep.circuitId} on the TapeOut processor is this repository's settlement circuit, byte for byte`, async () => {
  must(same(await call(dep.processor, 'netlist', [BigInt(dep.circuitId)]), settle.hex), 'the netlist on chain differs from artifacts/claude-posted-price-4.tapnet.hex'); return `${settle.netlist.length / 7} gates`; });
await check(`X Layer's own eval of circuit ${dep.circuitId} agrees with the specification on ${quick ? '256 sampled' : 'all 4,096'} inputs`, async () => {
  const inputs = quick ? Array.from({ length: 256 }, (_, i) => i * 16 + (i * 7) % 16) : Array.from({ length: 4096 }, (_, i) => i); let bad = 0, next = 0;
  const bitsOf = x => Array.from({ length: 12 }, (_, i) => x >> i & 1);
  await Promise.all(Array.from({ length: 8 }, async () => { while (next < inputs.length) { const x = inputs[next++]; if ((await call(dep.processor, 'eval', [BigInt(dep.circuitId), pack(bitsOf(x))])) !== pack(evaluatePlain(settle, bitsOf(x)))) bad++; } }));
  must(bad === 0, `${bad} inputs disagree`); });
const seen = new Map();
for (const t of templates) { const c = questionCircuit(t.question), hex = netlistHex(c); if (!seen.has(hex)) seen.set(hex, { names: [], nIn: c.nIn, nOut: c.nOut, hex, netlist: Buffer.from(hex.slice(2), 'hex') }); seen.get(hex).names.push(t.id); }
let n = 0;
for (const c of seen.values()) {
  const circuitId = BigInt(dep.circuitId) + BigInt(++n);
  await check(`circuit ${circuitId} is the deal check built from the "${c.names.join('" and "')}" template${c.names.length > 1 ? 's' : ''}, byte for byte`, async () => {
    must(same(await call(dep.processor, 'netlist', [circuitId]), c.hex), 'the netlist on chain differs from what src/circuits.mjs builds'); return `${c.netlist.length / 7} gates, ${c.nIn} inputs`; });
  await check(`X Layer's eval of circuit ${circuitId} agrees with this repository's evaluator on 12 inputs`, async () => {
    let seed = Number(circuitId) * 7919; const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16 & 1;
    for (let i = 0; i < 12; i++) { const bits = i === 0 ? Array(c.nIn).fill(0) : i === 1 ? Array(c.nIn).fill(1) : Array.from({ length: c.nIn }, rand);
      must((await call(dep.processor, 'eval', [circuitId, pack(bits)])) === pack(evaluatePlain(c, bits)), 'input ' + i + ' disagrees'); } });
}

// ---- the README's story, on the public circuit. Asking X Layer directly shows the numbers to everyone,
// which is the problem this project removes: the private engine reaches the same answers without that.
{
  const q = templates.find(t => t.id === 'freelance').question, c = questionCircuit(q), circuitId = BigInt(dep.circuitId) + 1n;
  const ask = async (kofi, ada) => { const bits = [...answerBits(q, kofi), ...answerBits(q, ada)], out = await call(dep.processor, 'eval', [circuitId, pack(bits)]);
    must(out === pack(evaluatePlain({ nIn: c.nIn, nOut: c.nOut, netlist: Buffer.from(netlistHex(c).slice(2), 'hex') }, bits)), 'X Layer and this repository disagree'); return readQuestion(q, [parseInt(out.slice(2, 4), 16) & 1]).fits; };
  await check(`the README's story on circuit ${circuitId}: Kofi (3,000 / 30 days / 30%) and Ada (2,400 / 21 days / 25%) have room for a deal`, async () => must(await ask([3000, 30, 30], [2400, 21, 25]) === true, 'X Layer says no'));
  await check(`the story's other ending: if Ada needs 50% upfront, circuit ${circuitId} says no`, async () => must(await ask([3000, 30, 30], [2400, 21, 50]) === false, 'X Layer says yes'));
}

// ---- contracts
const code = async address => rpc('eth_getCode', [address, 'latest']);
// Deployed code equals this repository's build, apart from the values fixed at deployment (immutables).
async function matchesBuild(address, artifact) {
  if (!existsSync(at(artifact))) return { skip: 'run `forge build` in contracts/ first' };
  const built = JSON.parse(readFileSync(at(artifact), 'utf8')).deployedBytecode, live = Buffer.from((await code(address)).slice(2), 'hex'), local = Buffer.from(built.object.slice(2), 'hex');
  must(live.length === local.length, `deployed code is ${live.length} bytes, this build is ${local.length}`);
  for (const refs of Object.values(built.immutableReferences ?? {})) for (const { start, length } of refs) { live.fill(0, start, start + length); local.fill(0, start, start + length); }
  must(live.equals(local), 'deployed code differs from this build'); return `${live.length} bytes`;
}
for (const [name, address] of [['escrow', dep.escrow], ['settlement contract', dep.adapter], ['record contract', dep.record], ['swap contract', dep.swap]]) {
  if (!address) { results.push('skip'); console.log(`skip  ${name}: not deployed yet`); continue; }
  await check(`the ${name} exists at ${address}`, async () => must((await code(address)).length > 2, 'no code at this address'));
}
await check('the settlement contract on chain is the code in contracts/src/ConsentSettlement.sol', () => matchesBuild(dep.adapter, 'build/settlement-out/ConsentSettlement.sol/ConsentSettlement.json'));
if (dep.record) {
  await check('the record contract on chain is the code in contracts/src/DealRecord.sol', () => matchesBuild(dep.record, 'build/settlement-out/DealRecord.sol/DealRecord.json'));
  await check('the record contract signs under its own name, address and chain', async () => { const d = await call(dep.record, 'eip712Domain'); must(d[1] === 'Sealed Split Deal Record' && d[3] === 196n && same(d[4], dep.record), 'unexpected signing domain'); return `"${d[1]}" version ${d[2]}`; });
}
if (dep.swap) {
  await check('the swap contract on chain is the code in contracts/src/SealedSwap.sol', () => matchesBuild(dep.swap, 'build/settlement-out/SealedSwap.sol/SealedSwap.json'));
  await check('the swap contract signs under its own name, address and chain', async () => { const d = await call(dep.swap, 'eip712Domain'); must(d[1] === 'Sealed Split Swap' && d[3] === 196n && same(d[4], dep.swap), 'unexpected signing domain'); return `"${d[1]}" version ${d[2]}`; });
  await check('the swap contract has no owner and holds no tokens', async () => {
    let owner = null; try { owner = await call(dep.swap, 'owner'); } catch (e) { if (!e.reverted) throw e; } must(owner === null, 'it answers owner()');
    for (const token of ['0xe538905cf8410324e03A5A23C1c177a474D59b2b', '0x779Ded0c9e1022225f8E0630b35a9b54bE713736'])
      must(BigInt(await rpc('eth_call', [{ to: token, data: '0x70a08231' + dep.swap.slice(2).toLowerCase().padStart(64, '0') }, 'latest'])) === 0n, 'it holds ' + token); });
}
for (const [address, symbol, decimals] of [['0x779Ded0c9e1022225f8E0630b35a9b54bE713736', 'USD₮0', 6], ['0xe538905cf8410324e03A5A23C1c177a474D59b2b', 'WOKB', 18]])
  await check(`${symbol} is the token at ${address}`, async () => must((await call(address, 'symbol')) === symbol && Number(await call(address, 'decimals')) === decimals, 'the token answers differently'));

// ---- the deployment's transactions
const lines = readFileSync(at('deployments/transactions.txt'), 'utf8').trim().split('\n');
await check(`all ${lines.length} deployment transactions in deployments/transactions.txt succeeded on X Layer`, async () => {
  for (const line of lines) { const hash = /0x[0-9a-f]{64}/.exec(line)?.[0]; must(hash, 'unreadable line'); const r = await rpc('eth_getTransactionReceipt', [hash]); must(r && r.status === '0x1', 'not successful: ' + line.slice(0, 40)); } });

const ok = results.filter(r => r === 'ok').length, failed = results.filter(r => r === 'FAIL').length, skipped = results.filter(r => r === 'skip').length;
console.log(`\n${ok}/${results.length} checks passed${failed ? `, ${failed} FAILED` : ''}${skipped ? `, ${skipped} skipped` : ''}`);
process.exit(failed ? 1 : 0);
