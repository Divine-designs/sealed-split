import test from 'node:test';
import assert from 'node:assert/strict';
import {createMailbox} from '../server/mailbox.mjs';
import {hostedConfiguration} from '../server/site.mjs';

// A split deployment: the pages live on one origin and proxy /_sealed/ to this service on another.
const SERVICE='https://service.example', PAGES='https://pages.example', ID='a'.repeat(32), KEY='b'.repeat(64);
const envelope=JSON.stringify({v:1,iv:'c'.repeat(24),ciphertext:'QUJDREVGR0hJSktMTU5PUFFSU1RVVldY'});
const call=(box,method,path,origin,body)=>box(new Request(SERVICE+path,{method,headers:{authorization:'Bearer '+KEY,...(origin?{origin}:{}),...(body?{'content-length':String(body.length)}:{})},...(body?{body}:{})}));

test('without a frontend origin, only the service\'s own pages may use the mailbox', async()=>{
  const box=createMailbox({origin:SERVICE});
  assert.equal((await call(box,'POST','/_sealed/rooms/'+ID,PAGES)).status,403);
  assert.equal((await call(box,'POST','/_sealed/rooms/'+ID,SERVICE)).status,201);
});
test('with a frontend origin, that origin and the service\'s own are accepted, and no other', async()=>{
  const box=createMailbox({origin:SERVICE,frontendOrigin:PAGES});
  assert.equal((await call(box,'POST','/_sealed/rooms/'+ID,'https://elsewhere.example')).status,403);
  assert.equal((await call(box,'POST','/_sealed/rooms/'+ID,undefined)).status,403,'a room cannot be made without an Origin');
  assert.equal((await call(box,'POST','/_sealed/rooms/'+ID,PAGES)).status,201);
  assert.equal((await call(box,'PUT','/_sealed/rooms/'+ID+'/offer','https://elsewhere.example',envelope)).status,403);
  assert.equal((await call(box,'PUT','/_sealed/rooms/'+ID+'/offer',PAGES,envelope)).status,200);
  const read=await call(box,'GET','/_sealed/rooms/'+ID+'/offer',PAGES);
  assert.equal(read.status,200); assert.equal((await read.json()).message,envelope);
  assert.equal((await call(box,'GET','/_sealed/rooms/'+ID+'/offer','https://elsewhere.example')).status,403);
  const own=createMailbox({origin:SERVICE,frontendOrigin:PAGES});
  assert.equal((await call(own,'POST','/_sealed/rooms/'+ID,SERVICE)).status,201,'the service\'s own pages still work');
});
test('the frontend origin must be a plain HTTPS origin, and not the service itself', ()=>{
  const deployment=JSON.parse(String.raw`{"version":1,"chainId":"196","rpcUrl":"https://rpc.xlayer.tech","escrow":"0xb2db91f46db518bee0a66489a72a5edd81247a5c","adapter":"0x4c77fca933b1805cf4bac90507cafa5fe5c2cc34","processor":"0xb00f10bb4b2f32c561bf90e205e543d0a2395971","circuitId":"7","record":"0x57bad500c5252a25ce4948c72919765892c148b6","swap":"0x4ee1a567c4a7fd37b4d04628127a86f2330291ae"}`);
  const ok=hostedConfiguration({origin:SERVICE,frontend:PAGES,deployment});
  assert.equal(ok.frontendOrigin,PAGES); assert.equal(ok.origin,SERVICE);
  assert.equal(hostedConfiguration({origin:SERVICE,deployment}).frontendOrigin,undefined);
  for(const bad of ['http://pages.example','https://pages.example/path','https://user@pages.example','https://pages.example/?x=1',SERVICE])
    assert.throws(()=>hostedConfiguration({origin:SERVICE,frontend:bad,deployment}),/FRONTEND_ORIGIN/,bad);
});
