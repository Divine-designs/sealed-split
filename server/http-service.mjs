import http from 'node:http';
import {Readable} from 'node:stream';

// Export the bridge separately so origin and body handling can be tested without
// opening a socket. The upstream proxy must preserve Host and terminate HTTPS.
export function createNodeHandler({origin,handle}) {
  const allowedHost=new URL(origin).host;
  return async(req,res)=>{
    try {
      if(req.headers.host!==allowedHost){res.writeHead(403);res.end('Host rejected');return;}
      if(typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')){
        res.writeHead(400);res.end('Invalid request target');return;
      }
      const url=new URL(req.url,origin);
      if(url.origin!==origin){res.writeHead(403);res.end('Origin rejected');return;}
      if(!['GET','HEAD','PUT','POST'].includes(req.method)){res.writeHead(405);res.end();return;}
      const headers=new Headers();
      for(const [name,value] of Object.entries(req.headers))if(value!==undefined)headers.set(name,Array.isArray(value)?value.join(','):value);
      const controller=new AbortController();
      const abort=()=>controller.abort();req.once('aborted',abort);
      try {
        const request=new Request(url,{method:req.method,headers,signal:controller.signal,
          ...(['PUT','POST'].includes(req.method)?{body:Readable.toWeb(req),duplex:'half'}:{})});
        const result=await handle(request,{peer:req.socket?.remoteAddress??'unknown'});
        res.writeHead(result.status,Object.fromEntries(result.headers));
        res.end(req.method==='HEAD'?undefined:Buffer.from(await result.arrayBuffer()));
      }finally{req.removeListener('aborted',abort);}
    }catch{if(!res.headersSent)res.writeHead(400);res.end('Request could not be completed');}
  };
}
export function createHTTPService(options) {
  const server=http.createServer({maxHeaderSize:8192},createNodeHandler(options));
  server.requestTimeout=15000;server.headersTimeout=10000;
  server.keepAliveTimeout=5000;server.maxHeadersCount=30;
  server.maxConnections=128;server.maxRequestsPerSocket=100;
  // Also bound idle request bodies; requestTimeout is not an idle timeout.
  server.setTimeout(15000,socket=>socket.destroy());
  return server;
}
