import { writeFileSync } from 'node:fs';
import { connect } from './cdp.mjs';
const C = await connect(9333); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const grab = async (url, w, h, sel, name) => { const p = await C.page(url); await C.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 }, p.sessionId); await p.waitFor(`document.readyState === 'complete'`); await sleep(500);
  if (sel) await p.ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'start' })`); await sleep(300); const { data } = await C.send('Page.captureScreenshot', { format: 'png' }, p.sessionId); writeFileSync(`shots/${name}.png`, Buffer.from(data, 'base64')); };
await grab(process.argv[2], 1440, 900, '#why', 'v-desk-why'); await grab(process.argv[2], 390, 844, '#why', 'v-phone-why'); await grab(process.argv[2] + 'try.html', 1440, 900, null, 'v-try-top'); C.close();
