// Drive two INDEPENDENT browser processes (separate profiles) through build/browser/participant.html.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { connect } from '../artifacts/claude-browser-run/cdp.mjs';
// Derived from Claude's runner; adds assertions and optional temporary relay input.
const relayText=process.env.TURN_ICE_FILE?await readFile(process.env.TURN_ICE_FILE,'utf8'):'';
const [portA, portB, url, scenario] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4], process.argv[5] || 'all'];
const A = await connect(portA), B = await connect(portB);
const buyer = await A.page(url), provider = await B.page(url);
const get = (p, id, prop = 'value') => p.ev(`document.getElementById('${id}').${prop}`);
const set = (p, id, v) => p.ev(`(() => { const e = document.getElementById('${id}'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', {bubbles:true})); e.dispatchEvent(new Event('change', {bubbles:true})); })()`);
const click = (p, id) => p.ev(`document.getElementById('${id}').click()`);
const status = (p) => get(p, 'status', 'textContent');
const tick = (p, list) => p.ev(`document.querySelectorAll('#choices input').forEach((x) => { x.checked = ${JSON.stringify(list)}.includes(Number(x.value)); })`);
const t0 = Date.now(); const stamp = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
const out = { scenario, browser: A.version, steps: [] };
const step = (name, extra = {}) => { out.steps.push({ at: stamp(), name, ...extra }); console.log(stamp(), name, Object.keys(extra).length ? JSON.stringify(extra).slice(0, 300) : ''); };
try {
  for (const [p, role] of [[buyer, '0'], [provider, '1']]) {
    await p.waitFor(`document.getElementById('identity') && document.readyState === 'complete'`, 30000);
    await set(p, 'role', role);
    if(relayText)await set(p,'turn-config',relayText);
    if(process.env.FORCE_RELAY==='1')await p.ev("document.getElementById('relay-only').checked=true");
    await click(p, 'identity');
    await p.waitFor(`document.getElementById('address').value.length === 42`, 15000);
  }
  const provAddr = await get(provider, 'address'), buyAddr = await get(buyer, 'address');
  step('both test identities created', { distinct: provAddr !== buyAddr });

  await set(buyer, 'provider', provAddr); await click(buyer, 'offer');
  await buyer.waitFor(`document.getElementById('outgoing').value.length > 100`, 40000);
  const offer = await get(buyer, 'outgoing');
  step('buyer created invitation', { bytes: offer.length, mdnsCandidates: (offer.match(/\.local/g) || []).length, containsPrivateKeyField: /privateKey|"key"/i.test(offer) });

  if (scenario === 'tamper') {
    // change one hex digit inside the invitation's signature and expect the provider page to refuse it
    const i = offer.indexOf('signature'); const j = offer.indexOf('0x', i) + 20;
    const bad = offer.slice(0, j) + (offer[j] === 'a' ? 'b' : 'a') + offer.slice(j + 1);
    await set(provider, 'incoming', bad); await click(provider, 'accept');
    await new Promise((r) => setTimeout(r, 4000));
    step('provider given a tampered invitation', { providerStatus: await status(provider), answerProduced: (await get(provider, 'outgoing')).length > 0 });
    assert.equal((await get(provider,'outgoing')).length,0,'tampered invitation produced an answer');
    throw new Error('END');
  }

  await set(provider, 'incoming', offer); await click(provider, 'accept');
  await provider.waitFor(`document.getElementById('outgoing').value.length > 100`, 40000);
  const answer = await get(provider, 'outgoing');
  step('provider verified invitation and created answer', { bytes: answer.length });

  await set(buyer, 'incoming', answer); await click(buyer, 'accept');
  await Promise.all([buyer, provider].map((p) => p.waitFor(`!document.getElementById('choices').disabled`, 90000)));
  step('WebRTC connected and peer authenticated on both pages', { buyer: await status(buyer), provider: await status(provider) });

  const picks = { all: [[0, 1, 2, 3], [0, 1, 2, 3]], disjoint: [[0], [3]], one: [[0, 1, 2], [2, 3]] }[scenario];
  await tick(buyer, picks[0]); await tick(provider, picks[1]);
  await click(buyer, 'ready');
  await new Promise((r) => setTimeout(r, 800));
  step('buyer locked first', { buyer: await status(buyer), providerOutcomeYet: await get(provider, 'outcome', 'textContent') });
  const tc = Date.now(); await click(provider, 'ready');
  await Promise.all([buyer, provider].map((p) => p.waitFor(`document.getElementById('outcome').textContent !== 'No computation yet.'`, 150000)));
  const [ob, op] = [await get(buyer, 'outcome', 'textContent'), await get(provider, 'outcome', 'textContent')];
  step('computation finished', { ms: Date.now() - tc, buyerOutcome: ob, providerOutcome: op, sameOutcome: ob === op,
    choicesCleared: await buyer.ev(`[...document.querySelectorAll('#choices input')].every((x) => !x.checked)`) });

  assert.equal(ob,op,'participants show different outcomes');
  assert.ok(!/abort|No computation/i.test(ob),'session did not complete');
  const deal = /Both accepted option/.test(ob);
  if(scenario==='all')assert.equal(deal,true,'all-accept scenario failed');
  if(scenario==='disjoint')assert.equal(deal,false,'disjoint choices produced a deal');
  const panelHidden = [await get(buyer, 'payment-panel', 'hidden'), await get(provider, 'payment-panel', 'hidden')];
  if (!deal) { assert.deepEqual(panelHidden,[true,true]); step('no deal: payment panel stays hidden', { panelHidden }); }
  else {
    const [rb, rp] = [await get(buyer, 'payment-review', 'textContent'), await get(provider, 'payment-review', 'textContent')];
    step('payment review shown', { identicalOnBothPages: rb === rp, review: rb.split('\n').slice(0, 4).join(' | ') });
    assert.equal(rb,rp,'payment reviews differ');
    // without the consent box nothing is signed
    await click(buyer, 'approve-payment'); await new Promise((r) => setTimeout(r, 1500));
    step('approve clicked WITHOUT ticking consent', { packetProduced: (await get(buyer, 'payment-outgoing')).length > 0, status: await get(buyer, 'payment-status', 'textContent') });
    assert.equal((await get(buyer,'payment-outgoing')).length,0,'approval produced without consent');
    for (const p of [buyer, provider]) { await p.ev(`document.getElementById('payment-consent').checked = true`); await click(p, 'approve-payment'); await p.waitFor(`document.getElementById('payment-outgoing').value.length > 50`, 20000); }
    const [pb, pp] = [await get(buyer, 'payment-outgoing'), await get(provider, 'payment-outgoing')];
    // a side pasting its OWN approval back must be refused
    await set(buyer, 'payment-incoming', pb); await click(buyer, 'verify-payment'); await new Promise((r) => setTimeout(r, 1500));
    step('buyer pasted its own approval', { status: await get(buyer, 'payment-status', 'textContent') });
    assert.doesNotMatch(await get(buyer,'payment-status','textContent'),/Both test approvals verified/,'own packet accepted as counterpart consent');
    await set(buyer, 'payment-incoming', pp); await click(buyer, 'verify-payment');
    await set(provider, 'payment-incoming', pb); await click(provider, 'verify-payment');
    await Promise.all([buyer, provider].map((p) => p.waitFor(`/Both test approvals verified/.test(document.getElementById('payment-status').textContent)`, 20000)));
    step('both payment approvals exchanged and verified', { buyer: (await get(buyer, 'payment-status', 'textContent')).slice(0, 60) });
  }
  out.result = 'completed';
} catch (e) {
  if (e.message !== 'END') { out.result = 'FAILED: ' + e.message; console.log('FAILED:', e.message, '| buyer:', await status(buyer).catch(() => '?'), '| provider:', await status(provider).catch(() => '?')); }
  else out.result = 'completed';
}
const logs = [...buyer.logs.map((l) => 'buyer ' + l), ...provider.logs.map((l) => 'provider ' + l)];
if (logs.length) console.log('page console/exceptions:', logs.slice(0, 6));
out.pageErrors = logs.length;
console.log('RESULT', scenario, out.result);
A.close(); B.close();
if(process.env.BROWSER_REPORT)await writeFile(process.env.BROWSER_REPORT,JSON.stringify(out,null,2)+'\n');
if(out.result!=='completed')process.exitCode=1;
