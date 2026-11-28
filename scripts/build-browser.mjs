import './check-source-guards.mjs';
import { readFile, mkdir, writeFile, cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const root = new URL('../', import.meta.url);
const lock = JSON.parse(await readFile(new URL('artifacts/browser-dependency-lock.json', root), 'utf8'));
for (const [name, expected] of Object.entries(lock.files)) {
  const data = await readFile(new URL('.research/browser-deps/node_modules/emp-wasm/' + name, root));
  if (createHash('sha256').update(data).digest('hex') !== expected) throw new Error('Pinned backend modified: ' + name);
}
// The project's own pinned esbuild; ESBUILD_MODULE can point at another copy.
const modulePath = process.env.ESBUILD_MODULE;
const esbuild = await import(modulePath ? pathToFileURL(modulePath) : 'esbuild');
const build = await esbuild.build({
  absWorkingDir: root.pathname, entryPoints: ['browser/probe.mjs'], bundle: true, write: false,
  format: 'iife', platform: 'browser', target: 'es2022', loader: { '.hex': 'text' }, legalComments: 'inline',
});
const bundle = build.outputFiles[0].text;
const template = await readFile(new URL('browser/probe.html', root), 'utf8');
const license = await readFile(new URL('.research/browser-deps/node_modules/emp-wasm/LICENSE', root), 'utf8');
const html = template.replace('<!-- BUNDLE -->', () => `<!--\n${license.replaceAll('--', '—')}\n-->\n<script>${bundle.replace(/<\/script/gi, '<\\/script')}</script>`);
await mkdir(new URL('build/browser/', root), { recursive: true });
await writeFile(new URL('build/browser/engine.html', root), html);
await writeFile(new URL('artifacts/browser-build.json', root), JSON.stringify({
  status: 'Unaudited browser research build', esbuildVersion: esbuild.version,
  htmlBytes: Buffer.byteLength(html), htmlSha256: createHash('sha256').update(html).digest('hex'),
  backend: 'emp-wasm@0.3.2 published workerCode.js', mode: 'mpc',
  browserExecuted: false,
}, null, 2) + '\n');
console.log(`Built standalone browser harness (${Buffer.byteLength(html)} bytes).`);

// Separate participant entry. No automated page knows both participants' inputs.
const participant = await esbuild.build({
  absWorkingDir: root.pathname, entryPoints: ['browser/participant.mjs'], bundle: true, write: false,
  format: 'iife', platform: 'browser', target: 'es2022', loader: { '.hex': 'text' }, legalComments: 'inline',
});
const participantTemplate = await readFile(new URL('browser/participant.html', root), 'utf8');
const participantHtml = participantTemplate.replace('<!-- BUNDLE -->', () => `<script>${participant.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`);
await writeFile(new URL('build/browser/participant.html', root), participantHtml);
await writeFile(new URL('artifacts/participant-browser-build.json', root), JSON.stringify({
  status: 'Engineering lab compiled; browser execution NOT validated',
  esbuildVersion: esbuild.version, htmlBytes: Buffer.byteLength(participantHtml),
  htmlSha256: createHash('sha256').update(participantHtml).digest('hex'),
  browserExecuted: false, realWallet: false, actualRPC: false,
  architecture: 'One page, one ephemeral signing identity, one mask, one worker; signed DTLS fingerprints; simulated job RPC',
}, null, 2) + '\n');
console.log(`Built participant lab (${Buffer.byteLength(participantHtml)} bytes).`);


// Wallet-connected application: no lab-chain or temporary private keys imported.
const app = await esbuild.build({
  absWorkingDir: root.pathname, entryPoints: ['browser/app.mjs'], bundle: true, write: false,
  format: 'iife', platform: 'browser', target: 'es2022', loader: { '.hex': 'text' }, legalComments: 'inline', metafile:true,
});
if(Object.keys(app.metafile.inputs).some(path=>path.endsWith('browser/lab-chain.mjs'))) throw new Error('Synthetic RPC leaked into wallet application');
const appTemplate = await readFile(new URL('browser/app.html',root),'utf8');
const appHtml = appTemplate.replace('<!-- BUNDLE -->', () => `<script>${app.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`);
await writeFile(new URL('build/browser/app.html',root),appHtml);
await writeFile(new URL('artifacts/app-browser-build.json',root),JSON.stringify({
  status:'Wallet/RPC application compiled; browser and real-wallet execution NOT validated',
  htmlBytes:Buffer.byteLength(appHtml),htmlSha256:createHash('sha256').update(appHtml).digest('hex'),
  browserExecuted:false,realWalletExecuted:false,realRPCExecuted:false,syntheticRPCBundled:false,
},null,2)+'\n');
console.log(`Built wallet application (${Buffer.byteLength(appHtml)} bytes).`);

// "Try it" page: the private engine on example circuits. No wallet code and no synthetic RPC.
const tryPage = await esbuild.build({
  absWorkingDir: root.pathname, entryPoints: ['browser/try.mjs'], bundle: true, write: false,
  format: 'iife', platform: 'browser', target: 'es2022', loader: { '.hex': 'text' }, legalComments: 'inline', metafile: true,
});
if(Object.keys(tryPage.metafile.inputs).some(path=>/browser\/(lab-chain|wallet|app|private-peer)\.mjs$/.test(path))) throw new Error('Wallet or lab code leaked into the try page');
const tryTemplate = await readFile(new URL('browser/try.html',root),'utf8');
const tryHtml = tryTemplate.replace('<!-- BUNDLE -->', () => `<script>${tryPage.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`);
await writeFile(new URL('build/browser/try.html',root),tryHtml);
await writeFile(new URL('artifacts/try-browser-build.json',root),JSON.stringify({
  status:'Try page compiled', htmlBytes:Buffer.byteLength(tryHtml), htmlSha256:createHash('sha256').update(tryHtml).digest('hex'), walletRequests:'only on a click, for the optional record step',
},null,2)+'\n');
console.log(`Built try page (${Buffer.byteLength(tryHtml)} bytes).`);

// Trade page: the settlement circuit's draw, then a signed swap of two tokens.
const tradePage = await esbuild.build({
  absWorkingDir: root.pathname, entryPoints: ['browser/trade.mjs'], bundle: true, write: false,
  format: 'iife', platform: 'browser', target: 'es2022', loader: { '.hex': 'text' }, legalComments: 'inline', metafile: true,
});
if(Object.keys(tradePage.metafile.inputs).some(path=>/browser\/(lab-chain|wallet|app|private-peer)\.mjs$/.test(path))) throw new Error('Settlement-app or lab code leaked into the trade page');
const tradeTemplate = await readFile(new URL('browser/trade.html',root),'utf8');
const tradeHtml = tradeTemplate.replace('<!-- BUNDLE -->', () => `<script>${tradePage.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`);
await writeFile(new URL('build/browser/trade.html',root),tradeHtml);
await writeFile(new URL('artifacts/trade-browser-build.json',root),JSON.stringify({
  status:'Trade page compiled', htmlBytes:Buffer.byteLength(tradeHtml), htmlSha256:createHash('sha256').update(tradeHtml).digest('hex'), walletRequests:'only on a click, after a price is agreed',
},null,2)+'\n');
console.log(`Built trade page (${Buffer.byteLength(tradeHtml)} bytes).`);

// Public home page has its own small bundle, with no wallet or MPC dependency.
const landing = await esbuild.build({
  absWorkingDir: root.pathname, entryPoints: ['browser/landing.mjs'], bundle: true, write: false,
  format: 'iife', platform: 'browser', target: 'es2022', metafile: true,
});
if(Object.keys(landing.metafile.inputs).some(path=>path!=='browser/landing.mjs'))throw new Error('Unexpected dependency in public landing page');
const landingTemplate=await readFile(new URL('browser/landing.html',root),'utf8');
const landingCss=await readFile(new URL('browser/landing.css',root),'utf8');
const landingHtml=landingTemplate.replace('<!-- STYLES -->',() => `<style>${landingCss}</style>`)
  .replace('<!-- BUNDLE -->',() => `<script>${landing.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')}</script>`);
await writeFile(new URL('build/browser/index.html',root),landingHtml);
await cp(new URL('browser/assets/',root),new URL('build/browser/assets/',root),{recursive:true});
await writeFile(new URL('artifacts/landing-browser-build.json',root),JSON.stringify({
  status:'Landing page built; visual browser verification pending',
  htmlBytes:Buffer.byteLength(landingHtml),htmlSha256:createHash('sha256').update(landingHtml).digest('hex'),
  browserExecuted:false,walletCodeBundled:false,externalRuntimeRequests:false,
},null,2)+'\n');
console.log(`Built public landing page (${Buffer.byteLength(landingHtml)} bytes).`);
