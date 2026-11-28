// Screenshot the built landing page at desktop and phone sizes and exercise the demo.
import { writeFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
const C = await connect(9333);
for (const [w, h, tag] of [[1440, 900, 'desk'], [390, 844, 'phone']]) {
  const p = await C.page('http://127.0.0.1:4174/');
  await C.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 }, p.sessionId);
  await p.waitFor(`document.readyState === 'complete' && document.getElementById('demo-draw')`);
  const snap = async (name, full) => { await new Promise((r) => setTimeout(r, 400));
    const o = { format: 'png' }; if (full) { const m = await C.send('Page.getLayoutMetrics', {}, p.sessionId); o.captureBeyondViewport = true; o.clip = { x: 0, y: 0, width: w, height: Math.min(m.cssContentSize.height, 9000), scale: full }; }
    const { data } = await C.send('Page.captureScreenshot', o, p.sessionId); writeFileSync(`shots/land-${tag}-${name}.png`, Buffer.from(data, 'base64')); };
  await snap('top'); await snap('full', tag === 'desk' ? 0.5 : 0.8);
  let deal = 0, nodeal = 0;
  for (let i = 0; i < 24; i++) { await p.ev(`document.getElementById('demo-draw').click()`); const t = await p.ev(`document.getElementById('demo-title').textContent`);
    if (/^Deal/.test(t)) { deal++; if (deal === 1) { await new Promise((r) => setTimeout(r, 700)); await p.ev(`document.getElementById('demo').scrollIntoView({block:'center'})`); await snap('demo-deal'); } } else nodeal++;
    await p.ev(`document.getElementById('demo-reset').click()`); }
  await p.ev(`document.getElementById('demo-draw').click(); document.getElementById('demo-reveal').click()`);
  const cells = await p.ev(`[...document.querySelectorAll('#demo-sheet [data-t]')].map((c) => c.textContent.trim())`);
  const overflow = await p.ev(`document.documentElement.scrollWidth > window.innerWidth`);
  console.log(tag, JSON.stringify({ deal, nodeal, revealed: cells, horizontalOverflow: overflow, links: await p.ev(`[...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'))`), errors: p.logs.filter((l) => /EXCEPTION|error/i.test(l)) }));
}
C.close();
