import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {hostedConfiguration,createHostedSite} from '../server/site.mjs';
import {createHTTPService} from '../server/http-service.mjs';

if(!process.env.PUBLIC_ORIGIN||!process.env.DEPLOYMENT_FILE)throw new Error('Set PUBLIC_ORIGIN and DEPLOYMENT_FILE explicitly. No contracts are deployed by this server.');
const text=await readFile(process.env.DEPLOYMENT_FILE,'utf8');
if(Buffer.byteLength(text)>10000)throw new Error('Deployment file too large');
const config=hostedConfiguration({origin:process.env.PUBLIC_ORIGIN,frontend:process.env.FRONTEND_ORIGIN||undefined,deployment:JSON.parse(text),port:process.env.PORT??'8080',host:process.env.HOST??'127.0.0.1'});
const handle=await createHostedSite({config,root:fileURLToPath(new URL('../build/browser/',import.meta.url))});
const server=createHTTPService({origin:config.origin,handle});
server.on('error',error=>{console.error('Hosted service could not start:',error.code);process.exitCode=1;});
server.listen(config.port,config.host,()=>console.log('Sealed Split service ready behind TLS for '+config.origin+(config.frontendOrigin?' (pages also at '+config.frontendOrigin+')':'')+'; one process, memory-only invitations.'));
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{
  console.log('Stopping service; open invitations will expire.');
  server.close(()=>{process.exitCode=0;});
  setTimeout(()=>{server.closeAllConnections();},5000).unref();
});
