import test from 'node:test';
import assert from 'node:assert/strict';
import { recoverTypedDataAddress } from 'viem';
import { createWalletGateway } from '../browser/wallet.mjs';
import { endpointTypedData } from '../src/session.mjs';
import { fixture,accounts,NOW,digest } from './fixtures/session.mjs';
const s=fixture(),config={chainId:s.chainId,adapter:s.adapter};
function provider() {
  const listeners=new Map(), calls=[];
  return {calls,accounts:[s.client],chain:'0xc4',sign:async data=>accounts[0].signTypedData(data),
    on(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},
    removeListener(name,fn){listeners.get(name)?.delete(fn);},
    emit(name){for(const fn of listeners.get(name)??[])fn();},
    async request({method,params}) {
      calls.push({method,params});
      if(method==='eth_requestAccounts'||method==='eth_accounts')return this.accounts;
      if(method==='eth_chainId')return this.chain;
      if(method==='eth_signTypedData_v4')return this.sign(JSON.parse(params[1]));
      if(method==='eth_sendTransaction')return digest(999);
      throw new Error('Unexpected wallet method '+method);
    }};
}
const typed=()=>endpointTypedData(s,0,digest(100),NOW);
const tx=()=>({chainId:196n,account:s.client,to:s.escrow,value:0n,data:'0x12345678'});

test('wallet is idle until explicit connect and produces a real typed signature without holding keys',async()=>{
  const p=provider(),w=createWalletGateway(p,config);assert.equal(p.calls.length,0);
  await w.connect();assert.equal(w.account,s.client);assert.equal(w.active,true);
  const data=typed(),signature=await w.signTypedData(data);
  assert.equal(await recoverTypedDataAddress({...data,signature}),s.client);
  assert.equal(p.calls.filter(c=>c.method==='eth_sendTransaction').length,0);w.close();
});
test('wrong chain, changed account and disconnect prevent further signing or submission',async()=>{
  for(const event of ['accountsChanged','chainChanged','disconnect']) {
    const p=provider();let invalidations=0;const w=createWalletGateway(p,config,()=>invalidations++);await w.connect();p.emit(event);
    assert.equal(invalidations,1);await assert.rejects(()=>w.signTypedData(typed()),/Reconnect/);await assert.rejects(()=>w.sendPrepared(tx()),/Reconnect/);w.close();
  }
  const p=provider();p.chain='0x1';const w=createWalletGateway(p,config);
  await assert.rejects(()=>w.connect(),/configured chain/);w.close();
});
test('silent account changes are caught by reads before a wallet confirmation',async()=>{
  const p=provider(),w=createWalletGateway(p,config);await w.connect();p.accounts=[s.provider];
  await assert.rejects(()=>w.sendPrepared(tx()),/changed/);assert.ok(!p.calls.some(c=>c.method==='eth_sendTransaction'));w.close();
});
test('signature domain, participant and transaction account/value/chain are restricted',async()=>{
  const p=provider(),w=createWalletGateway(p,config);await w.connect();
  for(const change of [{domain:{...typed().domain,chainId:1n}},{domain:{...typed().domain,verifyingContract:s.escrow}},{message:{...typed().message,participant:s.provider}}])
    await assert.rejects(()=>w.signTypedData({...typed(),...change}),/context/);
  for(const change of [{account:s.provider},{chainId:1n},{value:1n},{data:'0x'}])await assert.rejects(()=>w.sendPrepared({...tx(),...change}));
  assert.ok(!p.calls.some(c=>c.method==='eth_signTypedData_v4'||c.method==='eth_sendTransaction'));w.close();
});
test('wallet decline propagates and does not auto-retry a paid operation',async()=>{
  const p=provider(),base=p.request; p.request=async function(a){if(a.method==='eth_sendTransaction'){this.calls.push(a);throw Object.assign(new Error('declined'),{code:4001});}return base.call(this,a);};
  const w=createWalletGateway(p,config);await w.connect();await assert.rejects(()=>w.sendPrepared(tx()),/declined/);
  assert.equal(p.calls.filter(c=>c.method==='eth_sendTransaction').length,1);w.close();
});
test('signature metadata is copied before awaits and concurrent requests are blocked',async()=>{
  const p=provider(),w=createWalletGateway(p,config);await w.connect();let resolve,started;
  const ready=new Promise(r=>started=r);p.sign=data=>{started();return new Promise(r=>resolve=()=>r(accounts[0].signTypedData(data)));};
  const original=typed(), signed=w.signTypedData(original);original.message.participant=s.provider;
  await ready;await assert.rejects(()=>w.sendPrepared(tx()),/pending/);resolve();
  assert.equal(await recoverTypedDataAddress({...typed(),signature:await signed}),s.client);w.close();
});
test('account change during signing rejects approval, but a broadcast hash is not lost after a change',async()=>{
  const p=provider(),w=createWalletGateway(p,config);await w.connect();
  p.sign=async data=>{p.emit('accountsChanged');return accounts[0].signTypedData(data);};
  await assert.rejects(()=>w.signTypedData(typed()),/Reconnect/);w.close();
  const p2=provider(),base=p2.request;p2.request=async function(a){const result=await base.call(this,a);if(a.method==='eth_sendTransaction')this.emit('accountsChanged');return result;};
  const w2=createWalletGateway(p2,config);await w2.connect();assert.equal(await w2.sendPrepared(tx()),digest(999));assert.equal(w2.active,false);w2.close();
});

test('provider at index one can sign exact payment terms',async()=>{
  const {buildSettlementReview}=await import('../src/settlement.mjs');
  const review=buildSettlementReview({session:s,output:[1,0,0,1,0],deadline:NOW+300n,deliverable:digest(900)},NOW);
  const p=provider();p.accounts=[s.provider];p.sign=data=>accounts[1].signTypedData(data);
  const w=createWalletGateway(p,config);await w.connect();
  try {assert.equal(await recoverTypedDataAddress({...review.typed,signature:await w.signTypedData(review.typed)}),s.provider);}
  finally {w.close();}
});
