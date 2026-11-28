import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const root = new URL('../', import.meta.url);
const esbuild = await import(pathToFileURL(process.env.ESBUILD_MODULE ?? '/Users/you/Desktop/another-workspace/node_modules/esbuild/lib/main.js'));
const result = await esbuild.build({ absWorkingDir: root.pathname, entryPoints: ['src/session.mjs'],
  bundle: true, write: false, platform: 'browser', format: 'esm', target: 'es2022', legalComments: 'inline' });
const source = result.outputFiles[0].text;
await mkdir(new URL('build/browser/', root), { recursive: true });
await writeFile(new URL('build/browser/session.js', root), source);
const pkg = JSON.parse(await readFile(new URL('node_modules/viem/package.json', root), 'utf8'));
await writeFile(new URL('artifacts/session-browser-build.json', root), JSON.stringify({
  status: 'compiled only; not browser executed', esbuild: esbuild.version, viem: pkg.version,
  bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex'),
  entry: 'src/session.mjs', browserExecuted: false,
}, null, 2) + '\n');
console.log(`Built browser session module: ${Buffer.byteLength(source)} bytes (not runtime validation).`);
