// Drive build/browser/try.html: both sides in one browser, then two separate browsers joined by a link,
// then a circuit read from X Layer. Every click goes to a control that is on screen.
import { writeFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
const base = process.argv[2], A = await connect(9333), B = await connect(9334);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = []; let n = 0;
const open = async (conn, url, w = 1440, h = 900) => { const p = await conn.page(url); p.conn = conn; await conn.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 }, p.sessionId); await p.waitFor(`document.readyState === 'complete' && document.body.dataset.stage`); return p; };
const shot = async (p, name) => { await sleep(500); const { data } = await p.conn.send('Page.captureScreenshot', { format: 'png' }, p.sessionId); writeFileSync(`shots/${String(++n).padStart(2, '0')}-${name}.png`, Buffer.from(data, 'base64')); };
const seen = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'missing'; const r = e.getBoundingClientRect(); if (!r.width || !r.height) return 'not shown'; if (e.disabled) return 'disabled'; e.scrollIntoView({ block: 'center' }); return 'ok'; })()`;
const click = async (p, sel, who = '') => { const t = Date.now(); for (;;) { const s = await p.ev(seen(sel)); const busy = await p.ev(`document.body.getAttribute('aria-busy') === 'true'`); if (s === 'ok' && !busy) break; if (Date.now() - t > 20000) throw new Error(`${who} cannot use ${sel}: ${s}; status: ${await p.ev(`document.getElementById('status').textContent`)}`); await sleep(150); } await p.ev(`document.querySelector(${JSON.stringify(sel)}).click()`); };
const type = (p, sel, v) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const stageIs = (p, s, ms = 60000) => p.waitFor(`document.body.dataset.stage === '${s}'`, ms).catch(async () => { throw new Error(`never reached "${s}"; at "${await p.ev('document.body.dataset.stage')}"; status: ${await p.ev(`document.getElementById('status').textContent`)}`); });
const result = (p) => p.ev(`document.getElementById('result-title').textContent`);
const answer = async (p, side, kind, v) => { if (kind === 'yesno') await click(p, `#input-${side} input[value="${v}"] + .dot`); else await type(p, `#input-${side} input`, v); };
try {
  // 1. both sides in one browser, every example
  const cases = [['deal', 'number', 120, 80, /^Yes/], ['deal', 'number', 80, 120, /^No/], ['deal', 'number', 100, 100, /^Yes/], ['compare', 'number', 41, 200, /second person has more/], ['compare', 'number', 7, 7, /exactly the same/], ['both', 'yesno', 1, 1, /^Yes/], ['both', 'yesno', 1, 0, /^No/]];
  for (const [id, kind, a, b, want] of cases) {
    const p = await open(A, base + 'try.html');
    await click(p, `input[name="example"][value="${id}"] + .dot`); await click(p, `input[name="mode"][value="solo"] + .dot`); await click(p, '#next'); await stageIs(p, 'input');
    await answer(p, 'a', kind, a); await answer(p, 'b', kind, b);
    if (id === 'deal' && a === 120) await shot(p, 'solo-input');
    await click(p, '#go'); await stageIs(p, 'result'); const r = await result(p);
    if (!want.test(r)) problems.push(`solo ${id} ${a},${b}: got "${r}"`); else console.log('solo', id, a, b, '->', r);
    if (id === 'deal' && a === 120) await shot(p, 'solo-result');
    if (p.logs.some((l) => /EXCEPTION/.test(l))) problems.push('page error: ' + p.logs.find((l) => /EXCEPTION/.test(l)));
  }
  // 2. two separate browsers joined by one link
  for (const [id, kind, a, b, want] of [['deal', 'number', 150, 90, /^Yes/], ['deal', 'number', 60, 90, /^No/], ['both', 'yesno', 0, 1, /^No/]]) {
    const host = await open(A, base + 'try.html');
    if ((await host.ev(seen('#next'))) !== 'ok') throw new Error('first screen not shown');
    if (id === 'deal' && a === 150) await shot(host, 'pick');
    await click(host, `input[name="example"][value="${id}"] + .dot`); await click(host, '#next'); await stageIs(host, 'input'); await answer(host, 'a', kind, a);
    if (id === 'deal' && a === 150) await shot(host, 'host-input');
    await click(host, '#go'); await stageIs(host, 'share'); const link = await host.ev(`document.getElementById('share-link').value`);
    if (id === 'deal' && a === 150) await shot(host, 'host-share');
    if (!/\/try\.html#invite=v1\./.test(link)) throw new Error('bad link ' + link.slice(0, 60));
    const carries = link.includes(String(a)) && kind === 'number' ? 'maybe' : 'no';
    const guest = await open(B, link); await guest.waitFor(`!document.getElementById('join-go').hidden`, 30000).catch(async () => { throw new Error('guest could not open the link: ' + await guest.ev(`document.getElementById('status').textContent`)); });
    await answer(guest, 'b', kind, b); if (id === 'deal' && a === 150) await shot(guest, 'guest-join');
    const t = Date.now(); await click(guest, '#join-go');
    await Promise.all([stageIs(host, 'result', 120000), stageIs(guest, 'result', 120000)]);
    const [rh, rg] = [await result(host), await result(guest)];
    if (!want.test(rh) || rh !== rg) problems.push(`link ${id} ${a},${b}: host "${rh}" guest "${rg}"`); else console.log('link', id, a, b, '->', rh, `(${Date.now() - t} ms from the guest's click; answer in link: ${carries})`);
    if (id === 'deal' && a === 150) { await shot(host, 'host-result'); await shot(guest, 'guest-result'); }
    // the guest's page must never have held the host's number, and the other way round
    const guestSaw = await guest.ev(`document.documentElement.innerText.includes('${a}') && ${kind === 'number'}`);
    if (guestSaw) problems.push(`the guest's page shows the host's answer ${a}`);
    for (const p of [host, guest]) if (p.logs.some((l) => /EXCEPTION/.test(l))) problems.push('page error: ' + p.logs.find((l) => /EXCEPTION/.test(l)));
    // a used link must not work twice
    if (id === 'deal' && a === 150) { const again = await open(B, link); await sleep(4000); console.log('reopened used link ->', await again.ev(`document.getElementById('status').textContent`), '| run offered:', !(await again.ev(`document.getElementById('join-go').hidden`))); }
  }
  // 3. a circuit that already exists on X Layer, read from the chain by the page
  if (process.env.CHAIN !== '0') {
    const p = await open(A, base + 'try.html');
    await click(p, `input[name="example"][value="chain"] + .dot`); await click(p, `input[name="mode"][value="solo"] + .dot`);
    await type(p, '#processor', '0xb00f10bb4b2f32c561bf90e205e543d0a2395971'); await type(p, '#circuit-id', '1'); await click(p, '#next');
    await stageIs(p, 'input', 40000); await shot(p, 'chain-input');
    const bits = [1, 0, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1];
    await p.ev(`(() => { const boxes = [...document.querySelectorAll('#input-a input'), ...document.querySelectorAll('#input-b input')]; ${JSON.stringify(bits)}.forEach((b, i) => { boxes[i].checked = !!b; }); return boxes.length; })()`);
    await click(p, '#go'); await stageIs(p, 'result', 90000); await shot(p, 'chain-result');
    console.log('chain circuit', await p.ev(`document.getElementById('q-about').textContent`)); console.log('CHAINOUT', bits.join(''), await result(p));
  }
} catch (e) { problems.push('FAILED: ' + e.message); }
console.log(problems.length ? 'PROBLEMS:\n - ' + problems.join('\n - ') : 'NO PROBLEMS'); A.close(); B.close();
