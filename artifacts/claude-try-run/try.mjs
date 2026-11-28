// Drive build/browser/try.html: templates with both sides in one browser, two separate browsers joined
// by one link, a hand-written set of terms, and a circuit read from X Layer.
import { writeFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
const base = process.argv[2], A = await connect(9333), B = await connect(9334);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = []; let n = 0;
const open = async (conn, url, w = Number(process.env.VW || 1440), h = Number(process.env.VH || 900)) => { const p = await conn.page(url); p.conn = conn; await conn.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 }, p.sessionId); await p.waitFor(`document.readyState === 'complete' && document.body.dataset.stage`); return p; };
const shot = async (p, name) => { await sleep(500); const { data } = await p.conn.send('Page.captureScreenshot', { format: 'png' }, p.sessionId); writeFileSync(`shots/${String(++n).padStart(2, '0')}-${name}.png`, Buffer.from(data, 'base64')); };
const seen = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'missing'; const r = e.getBoundingClientRect(); if (!r.width || !r.height) return 'not shown'; if (e.disabled) return 'disabled'; e.scrollIntoView({ block: 'center' }); return 'ok'; })()`;
const st = (p) => p.ev(`document.getElementById('status').textContent`);
const click = async (p, sel) => { const t = Date.now(); for (;;) { const s = await p.ev(seen(sel)); const busy = await p.ev(`document.body.getAttribute('aria-busy') === 'true'`); if (s === 'ok' && !busy) break; if (Date.now() - t > 20000) throw new Error(`cannot use ${sel}: ${s}; status: ${await st(p)}`); await sleep(150); } await p.ev(`document.querySelector(${JSON.stringify(sel)}).click()`); };
const type = async (p, sel, v) => { for (let i = 0; i < 40 && (await p.ev(seen(sel))) !== 'ok'; i++) await sleep(100); if ((await p.ev(seen(sel))) !== 'ok') throw new Error('cannot type in ' + sel); await p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`); };
const stageIs = (p, s, ms = 60000) => p.waitFor(`document.body.dataset.stage === '${s}'`, ms).catch(async () => { throw new Error(`never reached "${s}"; at "${await p.ev('document.body.dataset.stage')}"; status: ${await st(p)}`); });
const result = (p) => p.ev(`document.getElementById('result-title').textContent + ' | ' + [...document.querySelectorAll('#result-terms li')].map((l) => l.textContent).join('; ')`);
const answers = async (p, side, values) => { for (const [i, v] of values.entries()) { if (v === 'yes' || v === 'no') await click(p, `#input-${side} input[data-i="${i}"][value="${v === 'yes' ? 1 : 0}"] + .dot`); else await type(p, `#input-${side} input[data-i="${i}"]`, v); } };
const choose = async (p, id, show, mode) => { await click(p, `input[name="example"][value="${id}"] + .dot`); if (show) await click(p, `input[name="show"][value="${show}"] + .dot`); await click(p, `input[name="mode"][value="${mode}"] + .dot`); };
const errors = (p) => p.logs.filter((l) => /EXCEPTION/.test(l));
try {
  // 1. both sides in one browser
  for (const [id, show, a, b, want] of [
    ['freelance', 'all', [1200, 14, 30], [900, 10, 20], /^Every term fits/], ['freelance', 'all', [1200, 14, 30], [900, 15, 20], /^Not as things stand\. At least one term does not fit\. \| $/],
    ['freelance', 'terms', [1200, 14, 30], [1300, 10, 40], /Project fee \(USDT\)Does not fit; Days to deliverFits; Paid upfront \(%\)Does not fit/],
    ['otc', 'all', [105, 4000, 24], [100, 5000, 12], /^Every term fits/], ['otc', 'terms', [105, 6000, 24], [100, 5000, 12], /Tokens in the tradeDoes not fit/],
    ['job', 'all', ['85,000', 25, 2], [85000, 25, 2], /^Every term fits/], ['intro', 'all', ['yes'], ['yes'], /^Yes\. You both said yes/], ['intro', 'all', ['yes'], ['no'], /^No\. At least one of you said no/]]) {
    const p = await open(A, base + 'try.html'); await choose(p, id, show, 'solo'); await click(p, '#next'); await stageIs(p, 'input');
    await answers(p, 'a', a); await answers(p, 'b', b); if (id === 'freelance' && show === 'terms') await shot(p, 'solo-input');
    await click(p, '#go'); await stageIs(p, 'result', 90000); const r = await result(p);
    if (!want.test(r)) problems.push(`solo ${id}/${show} ${JSON.stringify([a, b])}: got "${r}"`); else console.log('solo', id, show, JSON.stringify(a), JSON.stringify(b), '->', r.slice(0, 110));
    if (id === 'freelance' && show === 'terms') await shot(p, 'solo-result-terms');
    problems.push(...errors(p));
  }
  // bad input is refused with a reason, and nothing runs
  { const p = await open(A, base + 'try.html'); await choose(p, 'freelance', 'all', 'solo'); await click(p, '#next'); await stageIs(p, 'input'); await answers(p, 'a', [1200, 'soon', 30]); await answers(p, 'b', [900, 10, 20]); await click(p, '#go'); await sleep(700);
    const s = await st(p); if (!/Days to deliver.*whole number/.test(s) || (await p.ev('document.body.dataset.stage')) !== 'input') problems.push('bad number not refused: ' + s); else console.log('bad number ->', s); }
  // a decimal comma must be refused, not read as a thousands separator; grouped thousands are fine
  { const p = await open(A, base + 'try.html'); await choose(p, 'freelance', 'all', 'solo'); await click(p, '#next'); await stageIs(p, 'input'); await answers(p, 'a', ['1,5', 14, 30]); await answers(p, 'b', [900, 10, 20]); await click(p, '#go'); await sleep(700);
    const s = await st(p); if (!/Project fee.*no decimals/.test(s) || (await p.ev('document.body.dataset.stage')) !== 'input') problems.push('decimal comma not refused: ' + s); else console.log('1,5 ->', s);
    const rule = await p.ev(`document.querySelector('#input-a .rule')?.textContent`); if (!/^Fits when the number from Client is at least the number from Freelancer\.$/.test(rule)) problems.push('rule sentence missing: ' + rule); }
  // 2. two separate browsers joined by one link
  const pair = async (setup, a, b, want, tag) => {
    const host = await open(A, base + 'try.html'); if (tag) await shot(host, 'pick');
    await setup(host); await click(host, '#next'); await stageIs(host, 'input'); await answers(host, 'a', a); if (tag) await shot(host, 'host-input');
    await click(host, '#go'); await stageIs(host, 'share'); const link = await host.ev(`document.getElementById('share-link').value`); if (tag) await shot(host, 'host-share');
    if (!/\/try\.html#invite=v1\.[a-f0-9.]+$/.test(link)) throw new Error('bad link');
    const guest = await open(B, link); await guest.waitFor(`!document.getElementById('join-go').hidden`, 30000).catch(async () => { throw new Error('guest could not open the link: ' + await st(guest)); });
    await answers(guest, 'b', b); if (tag) await shot(guest, 'guest-join');
    const t = Date.now(); await click(guest, '#join-go'); await Promise.all([stageIs(host, 'result', 120000), stageIs(guest, 'result', 120000)]);
    const [rh, rg] = [await result(host), await result(guest)];
    if (!want.test(rh) || rh !== rg) problems.push(`link ${JSON.stringify([a, b])}: host "${rh}" guest "${rg}"`); else console.log('link', JSON.stringify(a), JSON.stringify(b), '->', rh.slice(0, 120), `(${Date.now() - t} ms)`);
    if (tag) { await shot(host, 'host-result'); await shot(guest, 'guest-result'); }
    const leaked = await guest.ev(`(() => { const t = document.documentElement.innerText; return ${JSON.stringify(a.filter((v) => typeof v === 'number' && v > 999).map(String))}.filter((v) => t.includes(v)); })()`);
    if (leaked.length) problems.push("the guest's page shows the host's number " + leaked);
    problems.push(...errors(host), ...errors(guest)); return { host, guest, link };
  };
  const first = await pair((p) => choose(p, 'freelance', 'all', 'link'), [1250, 21, 40], [1100, 14, 25], /^Every term fits/, 'shots');
  const again = await open(B, first.link); await sleep(3500); console.log('used link reopened ->', await st(again), '| run offered:', !(await again.ev(`document.getElementById('join-go').hidden`)));
  await pair((p) => choose(p, 'otc', 'terms', 'link'), [9900, 2000, 6], [10100, 50000, 4], /Price per token \(USDT cents\)Does not fit; Tokens in the tradeFits; Hours to settleFits/);
  await pair(async (p) => { await choose(p, 'own', 'terms', 'link'); await type(p, '#own-title', 'Can we share this booth?'); await type(p, '#own-a', 'Stand owner'); await type(p, '#own-b', 'Guest brand');
    await type(p, '#terms .term:nth-child(1) input', 'Fee for the weekend (USDT)'); await type(p, '#terms .term:nth-child(2) input', 'Staff you bring'); await p.ev(`document.querySelector('#terms .term:nth-child(2) select').value = 'second'`);
    await click(p, '#add-term'); await type(p, '#terms .term:nth-child(3) input', 'Exclusive category'); await p.ev(`document.querySelector('#terms .term:nth-child(3) select').value = 'yes'`); },
    [800, 2, 'yes'], [650, 3, 'no'], /Fee for the weekend \(USDT\)Fits; Staff you bringFits; Exclusive categoryDoes not fit/);
  if (process.env.SLOW !== '0') { const host = await open(A, base + 'try.html'); await choose(host, 'freelance', 'all', 'link'); await click(host, '#next'); await stageIs(host, 'input'); await answers(host, 'a', [1250, 21, 40]);
    await click(host, '#go'); await stageIs(host, 'share'); const link = await host.ev(`document.getElementById('share-link').value`);
    const guest = await open(B, link); await guest.waitFor(`!document.getElementById('join-go').hidden`, 30000); await answers(guest, 'b', [1100, 14, 25]);
    console.log('second person now waits 130 seconds before clicking…'); await sleep(130000);
    const t = Date.now(); await click(guest, '#join-go'); await Promise.all([stageIs(host, 'result', 120000), stageIs(guest, 'result', 120000)]).catch(async (e) => { throw new Error('slow join failed: host "' + await st(host) + '" guest "' + await st(guest) + '"'); });
    console.log('slow join ->', (await result(host)).slice(0, 60), `(${Date.now() - t} ms after the click)`);
    const join = await guest.ev(`document.querySelector('#input-b .rule')?.textContent`); if (!/They were asked: “The most you would pay”/.test(join)) problems.push('join page does not show the other prompt: ' + join); }
  // the first person closes their page: the second person is told, promptly
  { const host = await open(A, base + 'try.html'); await choose(host, 'intro', 'all', 'link'); await click(host, '#next'); await stageIs(host, 'input'); await answers(host, 'a', ['yes']); await click(host, '#go'); await stageIs(host, 'share');
    const link = await host.ev(`document.getElementById('share-link').value`); await A.send('Target.closeTarget', { targetId: host.targetId });
    const guest = await open(B, link); await guest.waitFor(`!document.getElementById('join-go').hidden`, 30000); await answers(guest, 'b', ['yes']); await click(guest, '#join-go'); await sleep(80000);
    const s = await st(guest); if (!/did not respond/.test(s)) problems.push('closed host not reported: ' + s); else console.log('host page closed ->', s); }
  // 3. a circuit that already exists on X Layer
  if (process.env.CHAIN !== '0') {
    const p = await open(A, base + 'try.html'); await choose(p, 'chain', null, 'solo');
    await type(p, '#processor', '0xb00f10bb4b2f32c561bf90e205e543d0a2395971'); await type(p, '#circuit-id', '1'); await click(p, '#next'); await stageIs(p, 'input', 40000);
    const bits = [1, 0, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1];
    await p.ev(`(() => { const boxes = [...document.querySelectorAll('#input-a input'), ...document.querySelectorAll('#input-b input')]; ${JSON.stringify(bits)}.forEach((b, i) => { boxes[i].checked = !!b; }); })()`);
    await click(p, '#go'); await stageIs(p, 'result', 90000); const r = await result(p); console.log('chain circuit ->', r);
    if (!/1 0 1 0 1 1 1 1 0/.test(r)) problems.push('chain circuit output changed: ' + r);
    const bad = await open(A, base + 'try.html'); await choose(bad, 'chain', null, 'solo'); await type(bad, '#processor', '0xb00f10bb4b2f32c561bf90e205e543d0a2395971'); await type(bad, '#circuit-id', '999999'); await click(bad, '#next'); await sleep(6000); console.log('missing circuit ->', await st(bad));
  }
} catch (e) { problems.push('FAILED: ' + e.message); }
console.log(problems.length ? 'PROBLEMS:\n - ' + problems.join('\n - ') : 'NO PROBLEMS'); A.close(); B.close();
