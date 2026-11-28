// Real app entry/event handlers; fake DOM and RPC/provider boundaries. Not a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {fixture,accounts,approvals,rpcFor,NOW,BLOCK} from './fixtures/session.mjs';
import {stringifySignal} from '../browser/peer-wire.mjs';
import {BrowserAttemptStore,jobAttemptScope} from '../browser/attempt-store.mjs';
import {fakeIndexedDB} from './fixtures/indexed-db.mjs';
import {FakeRTC} from './fixtures/fake-rtc.mjs';
import {createMailbox} from '../server/mailbox.mjs';
import {NodeWebWorker} from '../scripts/node-webworker-shim.mjs';
const root=new URL('../',import.meta.url);
const esbuild=await import(pathToFileURL(process.env.ESBUILD_MODULE??'/Users/you/Desktop/another-workspace/node_modules/esbuild/lib/main.js'));
const source=await readFile(new URL('browser/app.mjs',root),'utf8');
assert.ok(source.includes('createPublicClient, '));
const compiled=await esbuild.build({absWorkingDir:root.pathname,entryPoints:['browser/app.mjs'],bundle:true,write:false,format:'iife',platform:'browser',target:'es2022',loader:{'.hex':'text'},
  plugins:[{name:'test-rpc-boundary',setup(build){build.onLoad({filter:/browser\/app\.mjs$/},()=>({
    contents:source.replace('createPublicClient, ','')+'\nconst createPublicClient=()=>globalThis.__testPublicClient;\n',loader:'js',resolveDir:new URL('browser/',root).pathname,
  }));}}]});
const html=await readFile(new URL('browser/app.html',root),'utf8');
function element() {
  return {value:'',checked:false,disabled:false,hidden:false,textContent:'',children:[],setAttribute(){},scrollIntoView(){},
    append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},querySelectorAll(){
      const inputs=[];const walk=node=>{if(node.type==='checkbox')inputs.push(node);for(const child of node.children??[])walk(child);};walk(this);return inputs;
    }};
}
function page(indexedDB=fakeIndexedDB(), {onSign,party=1,href,fetcher}={}) {
  const s=fixture(),calls=[],elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],element()]));
  elements.get('connection-mode').value='assisted';
  const body=element(),events=new Map(),document={body,getElementById:id=>{assert.ok(elements.has(id),id);return elements.get(id);},createElement:()=>element(),createTextNode:s=>({textContent:s})};
  const base=rpcFor(s),overrides={};
  const rpc={...base,call:async()=>({data:'0x'}),getBlock:async({blockNumber=BLOCK})=>base.getBlock({blockNumber}),
    getBytecode:async({address})=>[s.client,s.provider].includes(address)?'0x':'0x6000',
    readContract:async args=>{
      if(Object.hasOwn(overrides,args.functionName))return overrides[args.functionName];
      const values={paused:false,decimals:6,symbol:'TEST'};
      if(Object.hasOwn(values,args.functionName))return values[args.functionName];return base.readContract(args);
    }};
  const wallet={on(){},removeListener(){},request:async({method,params})=>{
    calls.push({method,params});
    if(method==='eth_accounts'||method==='eth_requestAccounts')return [party===0?s.client:s.provider];
    if(method==='eth_chainId')return '0xc4';
    if(method==='eth_signTypedData_v4'){await onSign?.();return accounts[party].signTypedData(JSON.parse(params[1]));}
    throw new Error('Unexpected wallet request '+method);
  }};
  const context=vm.createContext({document,ethereum:wallet,__testPublicClient:rpc,crypto:webcrypto,isSecureContext:true,
    indexedDB,RTCPeerConnection:FakeRTC,
    ...(href?{location:new URL(href)}:{}),fetch:fetcher,AbortController,AbortSignal,btoa,atob,Worker:NodeWebWorker,
    Date:class extends Date{static now(){return Number(NOW)*1000;}},setTimeout,clearTimeout,queueMicrotask,Uint8Array,Uint32Array,ArrayBuffer,DataView,
    TextEncoder,TextDecoder,URL,Blob,performance,structuredClone,console,addEventListener:(name,fn)=>events.set(name,fn)});
  context.window=context;vm.runInContext(compiled.outputFiles[0].text,context);
  const get=id=>elements.get(id),click=id=>get(id).onclick();
  return {get,click,calls,overrides,close:()=>events.get('pagehide')?.(),async load(){
    get('deployment').value=JSON.stringify({version:1,chainId:'196',rpcUrl:'https://example.invalid',escrow:s.escrow,adapter:s.adapter,processor:s.processor,circuitId:'7'});
    await click('load-deployment');assert.equal(get('connect').disabled,false,get('status').textContent);
    await click('connect');get('job-id').value='1';await click('load-job');
  }};
}
async function invitation() {
  const s=fixture(),[approval]=await approvals(s);
  return {version:1,kind:'offer',session:s,approval,description:{type:'offer',sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 '+approval.dtlsFingerprint.slice(2).match(/../g).join(':')+'\r\n'}};
}
const signatureCount=p=>p.calls.filter(c=>c.method==='eth_signTypedData_v4').length;

test('configured main apps establish an authenticated private session through one invitation link',async()=>{
  const origin='http://127.0.0.1:4174',s=fixture();
  const raw={version:1,chainId:'196',rpcUrl:'https://example.invalid',escrow:s.escrow,adapter:s.adapter,processor:s.processor,circuitId:'7'};
  const handler=createMailbox({origin,now:()=>Number(NOW)*1000});
  const fetcher=async(url,init={})=>{
    if(new URL(url).pathname==='/deployment.json')return Response.json(raw);
    const headers=new Headers(init.headers);headers.set('origin',origin);return handler(new Request(url,{...init,headers}));
  };
  const buyer=page(fakeIndexedDB(),{party:0,href:origin+'/app.html',fetcher});let provider;
  try {
    await buyer.click('load-site');assert.equal(buyer.get('connect').disabled,false);assert.equal(buyer.calls.length,0);
    buyer.overrides.symbol='USD₮0';
    await buyer.click('connect');buyer.get('job-id').value='1';await buyer.click('load-job');
    const tokenRow=buyer.get('job-summary').children.find(row=>row.children[0].textContent==='Payment token');
    assert.equal(tokenRow.children[1].textContent,'USDT0 · '+s.token);
    await buyer.click('prepare-session');await buyer.click('share-invitation');
    const link=buyer.get('share-link').value;assert.match(link,/#invite=v1\./,buyer.get('status').textContent);
    assert.equal(signatureCount(buyer),1);
    provider=page(fakeIndexedDB(),{party:1,href:link,fetcher});
    await provider.click('load-site');await provider.click('connect');
    assert.equal(signatureCount(provider),0,'loading a shared invitation must never sign');
    assert.equal(provider.get('job-id').value,'1');assert.equal(provider.get('accept').disabled,false,provider.get('status').textContent);
    await provider.click('accept');
    for(let i=0;i<50 && buyer.get('choices').disabled;i++)await new Promise(r=>setTimeout(r,50));
    assert.equal(buyer.get('choices').disabled,false,buyer.get('invite-status').textContent);
    assert.equal(provider.get('choices').disabled,false);
    for(const p of [buyer,provider]){for(const input of p.get('choice-list').querySelectorAll('input'))input.checked=true;await p.click('compute');}
    for(let i=0;i<80 && !buyer.get('result').textContent.includes('Both accepted');i++)await new Promise(r=>setTimeout(r,50));
    assert.match(buyer.get('result').textContent,/Both accepted/);assert.match(provider.get('result').textContent,/Both accepted/);
    assert.equal(signatureCount(buyer),1);assert.equal(signatureCount(provider),1,'session completion must not sign a payment');
  }finally{buyer.close();provider?.close();}
});

test('declining the linked session signature publishes no offer and does not retry the wallet',async()=>{
  const origin='http://127.0.0.1:4174',handler=createMailbox({origin}),requests=[];
  const fetcher=async(url,init={})=>{
    requests.push({url:String(url),method:init.method});
    const headers=new Headers(init.headers);headers.set('origin',origin);return handler(new Request(url,{...init,headers}));
  };
  const p=page(fakeIndexedDB(),{party:0,href:origin+'/app.html',fetcher,onSign:()=>{throw Object.assign(new Error('declined'),{code:4001});}});
  try {
    await p.load();await p.click('prepare-session');await p.click('share-invitation');
    assert.equal(signatureCount(p),1);assert.match(p.get('status').textContent,/Wallet request declined/);
    assert.equal(p.get('share-link').value,'');assert.equal(p.get('signal-out').value,'');
    assert.ok(requests.every(r=>r.method!=='PUT'));
  } finally {p.close();}
});

test('main page refreshes history and clears consent after a competing tab authorizes during signing',async()=>{
  const db=fakeIndexedDB(),s=fixture(),history=new BrowserAttemptStore(s.provider,db,jobAttemptScope(s));
  history.acknowledgePriorAttempts(0);await history.claim('0x'+'66'.repeat(32));
  const p=page(db,{onSign:async()=>{
    history.acknowledgePriorAttempts(1);await history.claim('0x'+'99'.repeat(32));
  }});
  try {
    await p.load();p.get('signal-in').value=stringifySignal(await invitation());await p.click('review-invitation');
    await p.click('accept');assert.equal(signatureCount(p),0);
    p.get('retry-consent').checked=true;await p.click('accept');
    assert.equal(signatureCount(p),1);
    assert.match(p.get('status').textContent,/Local attempt history changed/);
    assert.match(p.get('attempt-history').textContent,/2 prior authorized/);
    assert.equal(p.get('retry-consent').checked,false);
    assert.equal(p.get('accept').disabled,true);assert.equal(p.get('choices').disabled,true);
    assert.equal(p.get('signal-out').value,'');assert.equal(await history.count(),2);
  } finally {p.close();await history.close();}
});

test('main page lets the checksummed provider load its job and verifies buyer before enabling signing',async()=>{
  const p=page();try {
    assert.equal(p.calls.length,0);await p.load();
    assert.match(p.get('job-details').textContent,new RegExp(fixture().provider));
    assert.equal(p.get('negotiation').hidden,false,p.get('status').textContent);
    p.get('signal-in').value=stringifySignal(await invitation());await p.click('review-invitation');
    assert.equal(p.get('accept').disabled,false,p.get('status').textContent);assert.match(p.get('status').textContent,/Buyer signature and job verified/);
    assert.equal(signatureCount(p),0,'review must not request any provider signature');
  }finally{p.close();}
});
test('main page rejects changed menu before a signature and retires previous reviewed invitations',async()=>{
  const p=page();try {
    await p.load();const good=await invitation();p.get('signal-in').value=stringifySignal(good);await p.click('review-invitation');
    assert.equal(p.get('accept').disabled,false);
    const bad=structuredClone(good);bad.session.options[1]+=1n;
    p.get('signal-in').value=stringifySignal(bad);await p.click('review-invitation');
    assert.equal(p.get('accept').disabled,true);assert.match(p.get('status').textContent,/signature rejected/);
    assert.doesNotMatch(p.get('session-details').textContent,/cumulativeProviderOptions/);
    await p.click('accept');assert.equal(signatureCount(p),0);assert.equal(p.get('signal-out').value,'');
    p.get('signal-in').value=stringifySignal(good);await p.click('review-invitation');
    assert.equal(p.get('accept').disabled,false);p.get('signal-in').value='changed text';p.get('signal-in').oninput();
    assert.equal(p.get('accept').disabled,true);assert.equal(signatureCount(p),0);
  }finally{p.close();}
});
test('main page rechecks job at accept and clears reviewed state if nonce changed',async()=>{
  const p=page();try {
    await p.load();p.get('signal-in').value=stringifySignal(await invitation());await p.click('review-invitation');
    p.overrides.nonces=1n;await p.click('accept');
    assert.equal(signatureCount(p),0);assert.equal(p.get('accept').disabled,true);assert.match(p.get('status').textContent,/revoked.*Reload/);
  }finally{p.close();}
});

test('main page blocks a repeated job session before wallet signing until acknowledged',async()=>{
  const db=fakeIndexedDB(),s=fixture(),history=new BrowserAttemptStore(s.provider,db,jobAttemptScope(s));
  history.acknowledgePriorAttempts(0);await history.claim('0x'+'77'.repeat(32));await history.close();
  const p=page(db);try {
    await p.load();p.get('signal-in').value=stringifySignal(await invitation());await p.click('review-invitation');
    await p.click('accept');assert.equal(signatureCount(p),0);
    assert.match(p.get('status').textContent,/retry warning/);assert.equal(p.get('retry-warning').hidden,false);
    assert.match(p.get('attempt-history').textContent,/1 prior/);
    p.get('retry-consent').checked=true;
    const otherTab=new BrowserAttemptStore(s.provider,db,jobAttemptScope(s));
    otherTab.acknowledgePriorAttempts(1);await otherTab.claim('0x'+'88'.repeat(32));await otherTab.close();
    await p.click('accept');assert.equal(signatureCount(p),0);assert.equal(p.get('retry-consent').checked,false);
    assert.match(p.get('attempt-history').textContent,/2 prior/);
    p.get('retry-consent').checked=true;await p.click('accept');assert.equal(signatureCount(p),1,p.get('status').textContent);
  }finally{p.close();}
});


test('expired main app hides negotiation and prepares a buyer refund without submitting it',async()=>{
  const buyer=page(fakeIndexedDB(),{party:0}),provider=page();
  try {
    const s=fixture(),j=await rpcFor(s).readContract({functionName:'getJob',blockNumber:BLOCK});
    for(const p of [buyer,provider]){
      p.overrides.getJob={...j,expiredAt:Number(NOW-1n)};
      p.overrides.pendingClaimHash='0x'+'00'.repeat(32);
      await p.load();
      assert.equal(p.get('negotiation').hidden,true);
      assert.equal(p.get('recovery-panel').hidden,false);
      assert.match(p.get('job-expiry').textContent,/deadline passed/);
    }
    assert.equal(provider.get('recover-refund').hidden,true);
    await buyer.click('recover-refund');
    assert.equal(buyer.get('tx-review').hidden,false,buyer.get('status').textContent);
    assert.match(buyer.get('transaction-details').textContent,/Return the remaining/);
    assert.equal(buyer.calls.filter(c=>c.method==='eth_sendTransaction').length,0);
    await buyer.click('cancel-tx');assert.equal(buyer.get('tx-review').hidden,true);
    buyer.overrides.pendingClaimHash='0x'+'11'.repeat(32);
    await buyer.click('recover-refund');
    assert.match(buyer.get('status').textContent,/transaction hash/);
    assert.equal(buyer.get('tx-review').hidden,true);
  }finally{buyer.close();provider.close();}
});
