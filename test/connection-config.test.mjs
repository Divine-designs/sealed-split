import test from 'node:test';
import assert from 'node:assert/strict';
import {connectionConfiguration,PUBLIC_STUN} from '../browser/connection-config.mjs';
import {laboratorySession,validateLaboratoryInvitation} from '../browser/lab-chain.mjs';
import {normalizeSession} from '../src/session.mjs';
import {accounts,NOW} from './fixtures/session.mjs';
test('assisted mode includes documented STUN and relay-only fails without temporary TURN credentials',()=>{
  assert.equal(connectionConfiguration().iceServers[0].urls,PUBLIC_STUN);
  assert.throws(()=>connectionConfiguration({forceRelay:true}),/requires TURN/);
  const turnText=JSON.stringify({iceServers:[{urls:['turn:relay.example:3478?transport=udp','turns:relay.example:443?transport=tcp'],username:'expires:123',credential:'temporary'}]});
  const config=connectionConfiguration({turnText,forceRelay:true});assert.equal(config.iceTransportPolicy,'relay');assert.equal(config.iceServers.length,2);
  assert.deepEqual(connectionConfiguration({mode:'local'}),{iceServers:[],iceTransportPolicy:'all'});
});
test('relay parser rejects credentials with unsupported fields and malformed URLs without echoing secrets',()=>{
  for(const entry of [{urls:'https://relay.example',username:'secret',credential:'secret'}, {urls:'turn:relay.example',apiKey:'permanent-secret'}, {urls:'turn:user:secret@relay.example',username:'a',credential:'b'}, {urls:'turn:relay.example'}]) {
    assert.throws(()=>connectionConfiguration({turnText:JSON.stringify([entry])}),e=>!e.message.includes('secret'));
  }
  assert.throws(()=>connectionConfiguration({turnText:'x'.repeat(16001)}));
});
test('laboratory invitation compares canonical addresses and still rejects altered economic terms',()=>{
  const raw=laboratorySession(accounts[0].address,accounts[1].address,NOW), normalized=normalizeSession(raw,NOW);
  assert.notEqual(raw.escrow,normalized.escrow);
  assert.deepEqual(validateLaboratoryInvitation(raw,accounts[1].address,NOW),normalized);
  assert.deepEqual(validateLaboratoryInvitation(normalized,accounts[1].address.toLowerCase(),NOW),normalized);
  assert.throws(()=>validateLaboratoryInvitation({...raw,options:[0n,250001n,600000n,1000000n]},accounts[1].address,NOW),/scenario/);
});
