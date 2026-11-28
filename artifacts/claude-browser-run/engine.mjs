import { connect } from './cdp.mjs';
const b = await connect(Number(process.argv[2]));
console.log('browser:', b.version);
const p = await b.page(process.argv[3]);
const status = () => p.ev(`document.getElementById('status').textContent`);
await p.waitFor(`!document.getElementById('smoke').disabled && /ready|loaded|Ready/i.test(document.getElementById('status').textContent) || !document.getElementById('smoke').disabled`, 60000);
console.log('status after load:', await status());
for (const [btn, limit] of [['smoke', 120000], ['exhaustive', 600000]]) {
  const t0 = Date.now();
  await p.ev(`document.getElementById('${btn}').click()`);
  await p.waitFor(`!document.getElementById('${btn}').disabled && document.getElementById('report').textContent.trim().startsWith('{')`, limit, 500).catch(async (e) => { console.log('WAIT FAILED:', e.message, '| status:', await status()); });
  console.log(`--- ${btn}: ${((Date.now() - t0) / 1000).toFixed(1)}s | status: ${await status()}`);
  const rep = await p.ev(`document.getElementById('report').textContent`);
  try { const j = JSON.parse(rep); const slim = JSON.stringify(j, (k, v) => (Array.isArray(v) && v.length > 12 ? `[${v.length} items]` : v), 1); console.log(slim.slice(0, 1800)); }
  catch { console.log(rep.slice(0, 600)); }
}
if (p.logs.length) console.log('page console:', p.logs.slice(0, 8));
b.close();
