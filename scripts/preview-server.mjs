import http from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { normalizeDeployment } from '../src/deployment.mjs';
import { createMailbox } from '../server/mailbox.mjs';

const args=process.argv.slice(2);
const opts={};
for(let i=0;i<args.length;i+=2){if(!['--port','--deployment'].includes(args[i]) || !args[i+1])throw new Error('Usage: npm run preview -- --deployment build/local-deployment.json [--port 4174]');opts[args[i]]=args[i+1];}
const port=Number(opts['--port']??4174);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid local port');
const origin=`http://127.0.0.1:${port}`;
const root=await realpath(fileURLToPath(new URL('../build/browser/',import.meta.url)));
let deployment;
if(opts['--deployment']){
  const raw=JSON.parse(await readFile(path.resolve(opts['--deployment']),'utf8'));
  normalizeDeployment(raw);deployment=JSON.stringify(raw);
}
const mailbox=createMailbox({origin});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8'};
const server=http.createServer(async(req,res)=>{
  try {
    // Loopback only; reject DNS rebinding and off-origin browser writes.
    if(req.headers.host!==`127.0.0.1:${port}`){res.writeHead(403);res.end('Use the printed loopback URL');return;}
    const url=new URL(req.url,origin);
    if(url.origin!==origin){res.writeHead(403);res.end();return;}
    if(url.pathname.startsWith('/_sealed/')){
      if(!['GET','POST','PUT'].includes(req.method)){res.writeHead(405);res.end();return;}
      const request=new Request(url,{method:req.method,headers:req.headers,
        ...(['POST','PUT'].includes(req.method)?{body:Readable.toWeb(req),duplex:'half'}:{})});
      const response=await mailbox(request);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
    let data,type;
    if(url.pathname==='/deployment.json'){
      if(!deployment){res.writeHead(404);res.end('No operator deployment configured');return;}
      data=deployment;type='application/json';
    } else {
      const pathname=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname);
      const candidate=await realpath(path.resolve(root,'.'+pathname));
      if(!candidate.startsWith(root+path.sep)||!mime[path.extname(candidate)]){res.writeHead(404);res.end();return;}
      data=await readFile(candidate);type=mime[path.extname(candidate)];
    }
    res.writeHead(200,{'content-type':type,'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'});
    res.end(req.method==='HEAD'?undefined:data);
  } catch {if(!res.headersSent)res.writeHead(400);res.end('Request could not be completed');}
});
server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=30;
server.on('error',error=>{console.error('Local preview could not start:',error.code);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>console.log(`Sealed Split preview: ${origin}/\nOperator deployment: ${deployment?'configured':'not configured (advanced setup remains available)'}\nEncrypted invitations are memory-only, expire after 30 minutes and disappear on restart.\nThis server is for loopback development, not public hosting.`));
