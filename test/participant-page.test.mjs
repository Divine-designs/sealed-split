// Actual participant entry + real signatures + fake DOM/IndexedDB/RTC.
// This covers page event wiring; it does NOT claim to be browser validation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { FakeRTC } from './fixtures/fake-rtc.mjs';
const esbuild=await import(pathToFileURL(process.env.ESBUILD_MODULE??'/Users/you/Desktop/another-workspace/node_modules/esbuild/lib/main.js'));
const root=new URL('../',import.meta.url);
const compiled=await esbuild.build({absWorkingDir:root.pathname,entryPoints:['browser/participant.mjs'],bundle:true,write:false,format:'iife',platform:'browser',target:'es2022',loader:{'.hex':'text'}});
const html=await readFile(new URL('browser/participant.html',root),'utf8');
function fakeIDB() {
  const keys=new Set();
  const db={close(){},transaction(){
    const tx={objectStore:()=>({add(_value,key){const req={};queueMicrotask(()=>{
      if(keys.has(key)){req.error={name:'ConstraintError'};req.onerror?.({preventDefault(){},stopPropagation(){}});}
      else{keys.add(key);req.onsuccess?.();}tx.oncomplete?.();});return req;}})};return tx;
  }};
  return {open(){const req={result:db};queueMicrotask(()=>req.onsuccess?.());return req;}};
}
function page(role) {
  const elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{value:'',checked:false,disabled:false,hidden:false,textContent:'',focus(){},select(){},querySelectorAll(){return [];}}]));
  elements.get('role').value=String(role);elements.get('connection-mode').value='assisted';
  const document={getElementById:id=>{if(!elements.has(id))throw new Error('Unknown page element '+id);return elements.get(id);}};
  const context=vm.createContext({document,navigator:{userAgent:'Node page wiring test'},crypto:webcrypto,isSecureContext:true,indexedDB:fakeIDB(),RTCPeerConnection:FakeRTC,
    setTimeout,clearTimeout,queueMicrotask,Uint8Array,Uint32Array,ArrayBuffer,DataView,TextEncoder,TextDecoder,URL,Blob,performance,structuredClone,console,
    addEventListener(){}});
  context.window=context;vm.runInContext(compiled.outputFiles[0].text,context);
  return {get:id=>elements.get(id),click:id=>elements.get(id).onclick(),close:()=>elements.get('close').onclick()};
}
test('actual participant page offer -> accept handlers accept genuine checksummed invitations',async()=>{
  const a=page(0),b=page(1);
  try {
    await a.click('identity');await b.click('identity');a.get('provider').value=b.get('address').value;
    await a.click('offer');assert.ok(a.get('outgoing').value.length>100);
    b.get('incoming').value=a.get('outgoing').value;await b.click('accept');
    assert.ok(b.get('outgoing').value.length>100,b.get('status').textContent);
    a.get('incoming').value=b.get('outgoing').value;await a.click('accept');await new Promise(r=>setTimeout(r,0));
    assert.equal(a.get('choices').disabled,false);assert.equal(b.get('choices').disabled,false);
    assert.match(b.get('status').textContent,/authenticated/);
    const settings=FakeRTC.instances.at(-1).config;
    assert.equal(settings.iceServers[0].urls,'stun:stun.cloudflare.com:3478');
    await a.click('approve-payment');assert.match(a.get('payment-status').textContent,/Tick the consent box/);assert.equal(a.get('payment-outgoing').value,'');
  }finally{a.close();b.close();}
});
test('actual participant page refuses an altered invitation instead of weakening equality checks',async()=>{
  const a=page(0),b=page(1);
  try {
    await a.click('identity');await b.click('identity');a.get('provider').value=b.get('address').value;await a.click('offer');
    const offer=JSON.parse(a.get('outgoing').value);offer.session.options[1]='250001';
    b.get('incoming').value=JSON.stringify(offer);await b.click('accept');
    assert.equal(b.get('outgoing').value,'');assert.match(b.get('status').textContent,/fixed laboratory job terms/);
  }finally{a.close();b.close();}
});
