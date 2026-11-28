import {readFile,mkdir,writeFile,copyFile,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const output=path.join(root,'build/hosted-release');
const files=[
  'build/browser/index.html','build/browser/app.html','build/browser/try.html','build/browser/trade.html','build/browser/assets/mark.svg',
  'server/site.mjs','server/http-service.mjs','server/mailbox.mjs','src/deployment.mjs',
  'scripts/serve-hosted.mjs',
];
// Reject stale or mismatched browser artifacts before making a release candidate.
for(const [file,report] of [['app.html','app-browser-build.json'],['index.html','landing-browser-build.json'],['try.html','try-browser-build.json'],['trade.html','trade-browser-build.json']]){
  const bytes=await readFile(path.join(root,'build/browser',file));
  const metadata=JSON.parse(await readFile(path.join(root,'artifacts',report),'utf8'));
  if(createHash('sha256').update(bytes).digest('hex')!==metadata.htmlSha256)throw new Error('Browser build hash mismatch: '+file);
}
await rm(output,{recursive:true,force:true});await mkdir(output,{recursive:true});
const hashes={};
for(const file of files){
  const target=path.join(output,file);await mkdir(path.dirname(target),{recursive:true});await copyFile(path.join(root,file),target);
  hashes[file]=createHash('sha256').update(await readFile(target)).digest('hex');
}
// The release installs runtime dependencies only, so its lockfile drops the build tools.
const lock=JSON.parse(await readFile(path.join(root,'package-lock.json'),'utf8'));
delete lock.packages[''].devDependencies;
for(const [name,entry] of Object.entries(lock.packages))if(entry.dev)delete lock.packages[name];
const lockText=JSON.stringify(lock,null,2)+'\n';await writeFile(path.join(output,'package-lock.json'),lockText);
hashes['package-lock.json']=createHash('sha256').update(lockText).digest('hex');
const source=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
const pkg={name:source.name,private:true,type:'module',scripts:{start:'node scripts/serve-hosted.mjs'},engines:source.engines,dependencies:source.dependencies};
const packageText=JSON.stringify(pkg,null,2)+'\n';await writeFile(path.join(output,'package.json'),packageText);
hashes['package.json']=createHash('sha256').update(packageText).digest('hex');
await writeFile(path.join(output,'RELEASE-SHA256.json'),JSON.stringify(hashes,null,2)+'\n');
await writeFile(path.join(output,'START-HERE.txt'),`Sealed Split hosted rehearsal candidate (unaudited)\n\nInstall: npm ci --omit=dev --ignore-scripts\nStart: PUBLIC_ORIGIN=https://YOUR_DOMAIN DEPLOYMENT_FILE=/path/to/confirmed-deployment.json npm start\n\nDefault listener: 127.0.0.1:8080. A controlled HTTPS proxy must preserve the public Host.\nSet HOST=0.0.0.0 only behind that proxy; restrict direct access to the service port.\nThe health endpoint is /healthz and requires the configured Host. One instance only.\nRooms are memory-only, expire after 30 minutes and disappear on restart.\nNo wallet keys, RPC secrets or deployment manifest are included. The manifest is PUBLIC.\nUse confirmed deployment addresses, not a fork or simulated broadcast manifest.\nWebRTC/TURN connectivity is separate from this mailbox service.\nSee the source README hosting checklist before publication.\n`);
console.log('Prepared '+output+' (no deployment performed; configuration must be supplied separately).');
