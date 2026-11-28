import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createMailbox,MAX_MESSAGE_BYTES} from '../server/mailbox.mjs';
import {openInviteChannel,parseInviteLink,checkInviteService} from '../browser/invite-channel.mjs';
import {loadSiteDeployment} from '../browser/site-config.mjs';
import {fixture} from './fixtures/session.mjs';
const origin='http://127.0.0.1:4174',pageUrl=origin+'/app.html';
function setup(options={}) {
  const handler=createMailbox({origin,...options}), requests=[];
  const fetcher=async(url,init={})=>{
    requests.push({url:String(url),...init});
    const headers=new Headers(init.headers);headers.set('origin',origin);
    return handler(new Request(url,{...init,headers}));
  };
  return {handler,fetcher,requests};
}
test('encrypted links exchange all four immutable message types without plaintext at the service',async()=>{
  const {fetcher,requests}=setup();await checkInviteService(pageUrl,fetcher);
  const buyer=await openInviteChannel({pageUrl,fetcher,crypto:webcrypto});
  const link=parseInviteLink(buyer.link),provider=await openInviteChannel({pageUrl,fetcher,crypto:webcrypto,invite:link});
  assert.ok(buyer.link.length<250);assert.equal(new URL(buyer.link).search,'');
  const messages={offer:{jobId:'123',description:'private-job-example',signature:'signed-offer'},answer:{signature:'signed-answer'},'buyer-payment':{party:0,signature:'buyer-consent'},'provider-payment':{party:1,signature:'provider-consent'}};
  for(const [slot,message] of Object.entries(messages)){
    assert.equal(await provider.receive(slot),null);
    await Promise.all([buyer.send(slot,message),buyer.send(slot,message)]);
    assert.deepEqual(await provider.receive(slot),message);
    await assert.rejects(buyer.send(slot,{tampered:true}),/Cannot replace/);
  }
  for(const request of requests){
    assert.ok(!request.url.includes('#'));assert.ok(!request.url.includes(link.key));
    if(request.body)assert.doesNotMatch(request.body,/private-job-example|buyer-consent|signed-offer/);
    assert.equal(request.redirect,'error');assert.equal(request.credentials,'omit');
  }
});
test('wrong key, slot substitution and ciphertext modification fail authentication',async()=>{
  const {fetcher,handler}=setup();const sender=await openInviteChannel({pageUrl,fetcher,crypto:webcrypto});
  const invite=parseInviteLink(sender.link);await sender.send('offer',{signature:'signed'});
  const wrong=await openInviteChannel({pageUrl,fetcher,crypto:webcrypto,invite:{...invite,key:'ff'.repeat(32)}});
  await assert.rejects(wrong.receive('offer'),/authentication failed/);
  const auth={authorization:'Bearer '+invite.capability,origin};
  const offerBody=await (await handler(new Request(`${origin}/_sealed/rooms/${invite.id}/offer`,{headers:auth}))).json();
  assert.equal((await handler(new Request(`${origin}/_sealed/rooms/${invite.id}/answer`,{method:'PUT',headers:auth,body:offerBody.message}))).status,200);
  await assert.rejects(sender.receive('answer'),/authentication failed/);
  const corrupt=await openInviteChannel({pageUrl,crypto:webcrypto,invite,fetcher:async()=>{
    const envelope=JSON.parse(offerBody.message);envelope.ciphertext='A'.repeat(envelope.ciphertext.length);
    return Response.json({message:JSON.stringify(envelope)});
  }});
  await assert.rejects(corrupt.receive('offer'),/authentication failed/);
});
test('service rejects off-origin writes, wrong credentials, replacement, oversize and expired messages',async()=>{
  let time=1000;const {handler,fetcher}=setup({now:()=>time,ttlMs:50});
  const sender=await openInviteChannel({pageUrl,fetcher,crypto:webcrypto});const invite=parseInviteLink(sender.link);
  const endpoint=`${origin}/_sealed/rooms/${invite.id}`;
  const auth={authorization:'Bearer '+invite.capability,origin};
  assert.equal((await handler(new Request(endpoint,{method:'POST',headers:{...auth,origin:'https://evil.invalid'}}))).status,403);
  assert.equal((await handler(new Request(endpoint+'/offer',{headers:{...auth,authorization:'Bearer '+'ff'.repeat(32)}}))).status,404);
  await sender.send('offer',{signature:'real'});
  const body=JSON.stringify({v:1,iv:'00'.repeat(12),ciphertext:'A'.repeat(24)});
  assert.equal((await handler(new Request(endpoint+'/offer',{method:'PUT',headers:auth,body}))).status,409);
  assert.equal((await handler(new Request(endpoint+'/answer',{method:'PUT',headers:auth,body:'x'.repeat(MAX_MESSAGE_BYTES+1)}))).status,413);
  time=1051;await assert.rejects(sender.receive('offer'),/expired/);
});
test('bounded capacity and simultaneous writes do not overwrite a room message',async()=>{
  const {fetcher}=setup({maxRooms:1});const a=await openInviteChannel({pageUrl,fetcher,crypto:webcrypto});
  await assert.rejects(openInviteChannel({pageUrl,fetcher,crypto:webcrypto}),/full/);
  const b=await openInviteChannel({pageUrl,fetcher,crypto:webcrypto,invite:parseInviteLink(a.link)});
  const results=await Promise.allSettled([a.send('offer',{value:1}),b.send('offer',{value:2})]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.deepEqual(await b.receive('offer'),{value:results[0].status==='fulfilled'?1:2});
});
test('waiting is cancellable and bounded without another signature or fresh session',async()=>{
  const {fetcher}=setup(),controller=new AbortController();
  const channel=await openInviteChannel({pageUrl,fetcher,crypto:webcrypto,signal:controller.signal});
  const waiting=channel.waitFor('answer',Date.now()+10000);controller.abort();
  await assert.rejects(waiting,/cancelled/);
  const other=await openInviteChannel({pageUrl,fetcher,crypto:webcrypto});
  await assert.rejects(other.waitFor('answer',Date.now()-1),/expired/);
});
test('site configuration is fixed to its origin and ignores invitation-supplied RPC parameters',async()=>{
  const s=fixture(),raw={version:1,chainId:'196',rpcUrl:'https://rpc.example.invalid',escrow:s.escrow,adapter:s.adapter,processor:s.processor,circuitId:'7'};
  let fetched;
  const config=await loadSiteDeployment(pageUrl+'?rpcUrl=https://evil.invalid#other',async(url,init)=>{fetched=String(url);assert.equal(init.redirect,'error');return Response.json(raw);});
  assert.equal(fetched,origin+'/deployment.json');assert.equal(config.rpcUrl,raw.rpcUrl+'/');
  await assert.rejects(loadSiteDeployment(pageUrl,async()=>new Response('missing',{status:404})),/no configured deployment/);
  assert.throws(()=>parseInviteLink(pageUrl+'#invite=malformed'),/Invalid/);
  await assert.rejects(loadSiteDeployment('http://evil.invalid/app.html'),/HTTPS/);
});
