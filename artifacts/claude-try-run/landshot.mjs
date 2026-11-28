import { writeFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
const C = await connect(9333); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [w, h, tag] of [[1440, 900, 'desk'], [390, 844, 'phone']]) {
  const p = await C.page(process.argv[2]); await C.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 }, p.sessionId);
  await p.waitFor(`document.readyState === 'complete' && document.getElementById('play-go')`); await sleep(400);
  const snap = async (name, scale) => { const o = { format: 'png' }; if (scale) { const m = await C.send('Page.getLayoutMetrics', {}, p.sessionId); o.captureBeyondViewport = true; o.clip = { x: 0, y: 0, width: w, height: Math.min(m.cssContentSize.height, 12000), scale }; }
    const { data } = await C.send('Page.captureScreenshot', o, p.sessionId); writeFileSync(`shots/v-${tag}-${name}.png`, Buffer.from(data, 'base64')); };
  await snap('top'); await snap('full', tag === 'desk' ? 0.42 : 0.7);
  let yes = 0, no = 0; for (let i = 0; i < 14; i++) { await p.ev(`document.getElementById('play-new').click(); document.getElementById('play-go').click()`); await sleep(850); const t = await p.ev(`document.querySelector('#play-answer strong').textContent`); if (/fit\.$/.test(t) && /^They/.test(t)) yes++; else if (/^No fit/.test(t)) no++; }
  await p.ev(`(() => { const r = document.getElementById('play-range'); r.value = 2000; r.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('play-go').click(); })()`); await sleep(900); await p.ev(`document.getElementById('demo').scrollIntoView({ block: 'center' })`); await snap('yes');
  console.log(tag, JSON.stringify({ yes, no, atMax: await p.ev(`document.querySelector('#play-answer strong').textContent`), you: await p.ev(`document.getElementById('play-you').textContent`), overflow: await p.ev(`document.documentElement.scrollWidth > window.innerWidth`), errors: p.logs.filter((l) => /EXCEPTION/.test(l)) }));
}
C.close();
