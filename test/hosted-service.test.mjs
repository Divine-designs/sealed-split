import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {webcrypto} from 'node:crypto';
import {hostedConfiguration,createHostedSite,createTrafficGuard} from '../server/site.mjs';
import {createNodeHandler} from '../server/http-service.mjs';
import {openInviteChannel,parseInviteLink} from '../browser/invite-channel.mjs';
import {fixture} from './fixtures/session.mjs';
const origin='https://settle.example',s=fixture();
const deployment={version:1,chainId:'196',rpcUrl:'https://rpc.example',escrow:s.escrow,adapter:s.adapter,processor:s.processor,circuitId:'7'};
const config=hostedConfiguration({origin,deployment});
async function setup(options={}) {
  const root=await mkdtemp(path.join(tmpdir(),'sealed-host-'));
  await mkdir(path.join(root,'assets'));
  for(const f of ['index.html','app.html','try.html','trade.html','assets/mark.svg'])await writeFile(path.join(root,f),f);
  const handle=await createHostedSite({config,root,...options});
  return {root,handle,close:()=>rm(root,{recursive:true,force:true}),fetcher:async(url,init={})=>{
    const headers=new Headers(init.headers);headers.set('host',new URL(origin).host);headers.set('origin',origin);
    return handle(new Request(url,{...init,headers}),{peer:'127.0.0.1'});
  }};
}
test('hosted configuration requires an explicit HTTPS origin and public X Layer manifest',()=>{
  for(const value of ['http://settle.example','https://settle.example/path','https://u:p@settle.example','https://settle.example/?a=1','https://localhost'])
    assert.throws(()=>hostedConfiguration({origin:value,deployment}));
  for(const change of [{chainId:'31337'},{rpcUrl:'http://127.0.0.1:8545'},{rpcUrl:'https://localhost'},{unexpected:'secret'}])
    assert.throws(()=>hostedConfiguration({origin,deployment:{...deployment,...change}}));
  assert.throws(()=>hostedConfiguration({origin,deployment,port:'0'}));
  assert.throws(()=>hostedConfiguration({origin,deployment,host:'public.example'}));
  assert.equal(config.host,'127.0.0.1');assert.equal(config.port,8080);
});
test('hosted assets and health expose only the release allowlist with safe response headers',async()=>{
  const site=await setup();try {
    const health=await site.fetcher(origin+'/healthz');assert.deepEqual(await health.json(),{status:'ok'});
    assert.deepEqual(await (await site.fetcher(origin+'/deployment.json')).json(),deployment);
    const page=await site.fetcher(origin+'/app.html');assert.equal(page.headers.get('x-frame-options'),'DENY');assert.equal(page.headers.get('referrer-policy'),'no-referrer');
    assert.equal(await page.text(),'app.html');
    assert.equal(await (await site.fetcher(origin+'/app.html',{method:'HEAD'})).text(),'');
    const icon=await site.fetcher(origin+'/assets/mark.svg');assert.equal(icon.status,200);assert.equal(icon.headers.get('content-type'),'image/svg+xml');assert.equal(icon.headers.get('x-content-type-options'),'nosniff');
    assert.equal((await site.fetcher(origin+'/assets/common-ground.png')).status,404);
    assert.equal(await (await site.fetcher(origin+'/try.html')).text(),'try.html');assert.equal(await (await site.fetcher(origin+'/trade.html')).text(),'trade.html');
    for(const target of ['/engine.html','/participant.html','/session.js','/.env','/package.json','/%2e%2e/server/site.mjs'])
      assert.equal((await site.fetcher(origin+target)).status,404);
    assert.equal((await site.fetcher(origin+'/app.html?rpc=evil')).status,400);
    assert.equal((await site.handle(new Request(origin+'/healthz',{headers:{host:'evil.example'}}))).status,403);
    assert.equal((await site.fetcher(origin+'/app.html',{method:'POST'})).status,405);
  }finally{await site.close();}
});
test('hosted mailbox supports encrypted invitations and expires them; restart loses rooms safely',async()=>{
  let time=1000;const site=await setup({now:()=>time});try {
    const channel=await openInviteChannel({pageUrl:origin+'/app.html',fetcher:site.fetcher,crypto:webcrypto});
    await channel.send('offer',{signed:'invitation'});
    const provider=await openInviteChannel({pageUrl:origin+'/app.html',fetcher:site.fetcher,crypto:webcrypto,invite:parseInviteLink(channel.link)});
    assert.deepEqual(await provider.receive('offer'),{signed:'invitation'});
    const restarted=await createHostedSite({config,root:site.root,now:()=>time});
    const invite=parseInviteLink(channel.link),url=origin+'/_sealed/rooms/'+invite.id+'/offer';
    assert.equal((await restarted(new Request(url,{headers:{host:'settle.example',authorization:'Bearer '+invite.capability}}))).status,404);
    time+=1800001;await assert.rejects(provider.receive('offer'),/expired/);
  }finally{await site.close();}
});
test('traffic guard bounds creations, request totals and identity growth, resetting by window',async()=>{
  let time=0;const guard=createTrafficGuard({now:()=>time,windowMs:100,perPeer:3,total:5,roomsPerPeer:1,maxPeers:2});
  assert.equal(guard('a',true),true);assert.equal(guard('a',true),false);
  assert.equal(guard('a'),true);assert.equal(guard('a'),false);
  assert.equal(guard('b'),true);assert.equal(guard('c'),false);
  time=100;assert.equal(guard('c',true),true);
  const bounded=createTrafficGuard({maxPeers:1});assert.equal(bounded('a'),true);assert.equal(bounded('b'),false);
  const site=await setup({guard:()=>false});try {
    const reply=await site.fetcher(origin+'/healthz');assert.equal(reply.status,429);assert.equal(reply.headers.get('retry-after'),'60');
  }finally{await site.close();}
});
async function invoke(handler,{url='/healthz',host='settle.example',method='GET',body,extra={}}={}){
  const req=Readable.from(body?[Buffer.from(body)]:[]);req.url=url;req.method=method;req.headers={host,...extra};req.socket={remoteAddress:'127.0.0.1'};
  let status,headers,data;
  const res={headersSent:false,writeHead(code,h){status=code;headers=h;this.headersSent=true;},end(value){data=value;}};
  await handler(req,res);return {status,headers,data:data?.toString()??''};
}
test('HTTP bridge preserves the configured origin and ignores forwarded identity headers',async()=>{
  let seen;
  const handler=createNodeHandler({origin,handle:async(request,context)=>{seen={url:request.url,context,body:request.method==='PUT'?await request.text():null};return Response.json({ok:true});}});
  assert.equal((await invoke(handler,{extra:{'x-forwarded-for':'attacker-chosen','x-forwarded-host':'evil.example'}})).status,200);
  assert.deepEqual(seen.context,{peer:'127.0.0.1'});assert.equal(seen.url,origin+'/healthz');
  for(const url of ['https://evil.example/','//evil.example/','/\\evil.example/'])assert.notEqual((await invoke(handler,{url})).status,200);
  assert.equal((await invoke(handler,{host:'evil.example'})).status,403);
  assert.equal((await invoke(handler,{method:'DELETE'})).status,405);
  assert.equal((await invoke(handler,{method:'PUT',url:'/_sealed/rooms/abc/offer',body:'ciphertext'})).status,200);
  assert.equal(seen.body,'ciphertext');
});

test('an expired in-flight write cannot delete a replacement room with the same id',async()=>{
  const {createMailbox}=await import('../server/mailbox.mjs');
  let time=0;const handle=createMailbox({origin,now:()=>time,ttlMs:10});
  const room=origin+'/_sealed/rooms/'+'aa'.repeat(16);
  const auth={origin,authorization:'Bearer '+'bb'.repeat(32)};
  assert.equal((await handle(new Request(room,{method:'POST',headers:auth}))).status,201);
  let release;const stream=new ReadableStream({start(controller){release=()=>{
    controller.enqueue(new TextEncoder().encode(JSON.stringify({v:1,iv:'00'.repeat(12),ciphertext:'A'.repeat(24)})));controller.close();
  };}});
  const pending=handle(new Request(room+'/offer',{method:'PUT',headers:auth,body:stream,duplex:'half'}));
  time=11;
  const replacement={origin,authorization:'Bearer '+'cc'.repeat(32)};
  assert.equal((await handle(new Request(room,{method:'POST',headers:replacement}))).status,201);
  release();assert.equal((await pending).status,404);
  const read=await handle(new Request(room+'/offer',{headers:replacement}));
  assert.equal(read.status,200);assert.deepEqual(await read.json(),{message:null});
});
