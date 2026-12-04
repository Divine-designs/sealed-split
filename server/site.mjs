import {readFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {normalizeDeployment} from '../src/deployment.mjs';
import {createMailbox} from './mailbox.mjs';

const plainOrigin=url=>url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==='/'&&url.hostname!=='localhost';
export function hostedConfiguration({origin,frontend,deployment,port='8080',host='127.0.0.1'}) {
  const url=new URL(origin);
  if(!plainOrigin(url))
    throw new Error('PUBLIC_ORIGIN must be one HTTPS origin without a path, credentials or parameters.');
  // Optional: the one other origin whose pages may use this service's mailbox (a split deployment).
  const front=frontend?new URL(frontend):null;
  if(front&&(!plainOrigin(front)||front.origin===url.origin))
    throw new Error('FRONTEND_ORIGIN must be one other HTTPS origin without a path, credentials or parameters.');
  const normalized=normalizeDeployment(deployment),rpc=new URL(normalized.rpcUrl);
  if(normalized.chainId!==196n||rpc.protocol!=='https:'||['localhost','127.0.0.1','[::1]'].includes(rpc.hostname)||rpc.hostname.endsWith('.localhost'))
    throw new Error('Hosted deployment requires X Layer and an HTTPS RPC reachable by participants.');
  if(!/^\d+$/.test(String(port))||Number(port)<1024||Number(port)>65535)throw new Error('PORT must be between 1024 and 65535.');
  if(!['127.0.0.1','0.0.0.0'].includes(host))throw new Error('HOST must be 127.0.0.1 or 0.0.0.0 behind a controlled TLS proxy.');
  return Object.freeze({origin:url.origin,...(front?{frontendOrigin:front.origin}:{}),port:Number(port),host,deployment:JSON.stringify(deployment)});
}

const assets=new Map([
  ['/','index.html'],['/index.html','index.html'],['/app.html','app.html'],['/try.html','try.html'],['/trade.html','trade.html'],
  ['/assets/mark.svg','assets/mark.svg'],
]);
const mime={'.html':'text/html; charset=utf-8','.svg':'image/svg+xml'};
const headers={'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff',
  'x-frame-options':'DENY','permissions-policy':'camera=(), microphone=(), geolocation=()'};
function response(body,status=200,type='text/plain; charset=utf-8',extra={}) {
  return new Response(body,{status,headers:{...headers,'content-type':type,...extra}});
}

// Fixed windows and bounded identities. Uses the socket peer, NEVER arbitrary
// X-Forwarded-For. Behind a proxy the limit is shared; edge limits complement it.
export function createTrafficGuard({now=Date.now,windowMs=60000,perPeer=1200,total=6000,roomsPerPeer=8,maxPeers=1024}={}) {
  let peers=new Map(),window=-1,all=0;
  return (peer,createsRoom=false)=>{
    const next=Math.floor(now()/windowMs);
    if(next!==window){peers=new Map();all=0;window=next;}
    if(all>=total)return false;all++;
    let record=peers.get(peer);
    if(!record){if(peers.size>=maxPeers)return false;record={requests:0,creates:0};peers.set(peer,record);}
    if(record.requests>=perPeer)return false;record.requests++;
    if(createsRoom){if(record.creates>=roomsPerPeer)return false;record.creates++;}
    return true;
  };
}

export async function createHostedSite({config,root,now=Date.now,guard=createTrafficGuard({now})}) {
  root=await realpath(root);const files=new Map();
  for(const [url,file] of assets){
    const resolved=await realpath(path.join(root,file));
    if(!resolved.startsWith(root+path.sep))throw new Error('Release asset escapes its root.');
    files.set(url,{data:await readFile(resolved),type:mime[path.extname(file)]});
  }
  const mailbox=createMailbox({origin:config.origin,frontendOrigin:config.frontendOrigin,now});
  return async(request,{peer='unknown'}={})=>{
    const url=new URL(request.url);
    if(url.origin!==config.origin||request.headers.get('host')!==new URL(config.origin).host)
      return response('Host rejected',403);
    if(url.search||url.hash)return response('Unexpected URL parameters',400);
    // No request URLs, auth capabilities, IPs or message contents are logged.
    const creates=request.method==='POST'&&/^\/_sealed\/rooms\/[a-f0-9]{32}$/.test(url.pathname);
    if(!guard(peer,creates))return response('Too many requests; wait before retrying.',429,undefined,{'retry-after':'60'});
    if(url.pathname==='/healthz'&&request.method==='GET')return response('{"status":"ok"}',200,'application/json');
    if(url.pathname.startsWith('/_sealed/')) {
      const result=await mailbox(request);
      for(const [key,value] of Object.entries(headers))result.headers.set(key,value);
      return result;
    }
    if(!['GET','HEAD'].includes(request.method))return response('Method not allowed',405);
    if(url.pathname==='/deployment.json')return response(request.method==='HEAD'?null:config.deployment,200,'application/json');
    const file=files.get(url.pathname);
    if(!file)return response('Not found',404);
    return response(request.method==='HEAD'?null:file.data,200,file.type);
  };
}
