import test from 'node:test';
import assert from 'node:assert/strict';
import { BrowserAttemptStore, jobAttemptScope } from '../browser/attempt-store.mjs';
import { fakeIndexedDB } from './fixtures/indexed-db.mjs';
import { fixture } from './fixtures/session.mjs';
const hash = n => '0x' + n.toString(16).padStart(64, '0');
const session = fixture(), scope = jobAttemptScope(session);
const store = (db, participant = session.client, jobScope = scope) => new BrowserAttemptStore(participant, db, jobScope);

test('job history survives new sessions, nonces and adapters; replay does not increment it', async () => {
  assert.equal(jobAttemptScope({ ...session, adapterNonce: 20n, sessionNonce: hash(5), adapter: session.provider }), scope);
  const db = fakeIndexedDB(), a = store(db);
  assert.equal(await a.count(), 0); a.acknowledgePriorAttempts(0);
  assert.equal(await a.claim(hash(1)), true); await a.close();
  const b = store(db); assert.equal(await b.count(), 1); b.acknowledgePriorAttempts(1);
  assert.equal(await b.claim(hash(1)), false); assert.equal(await b.count(), 1);
  assert.equal(await b.claim(hash(2)), true); assert.equal(await b.count(), 2);
  assert.equal(await store(db, session.provider).count(), 0);
  assert.equal(await store(db, session.client, jobAttemptScope({ ...session, chainId: 31337n })).count(), 0);
  assert.equal(await store(db, session.client, jobAttemptScope({ ...session, jobId: 2n })).count(), 0);
  for (const [, value] of db.records()) assert.ok(Object.keys(value).every(key => ['count', 'attemptedAt'].includes(key)));
});

test('two tabs reviewing the same count can authorize only one new session', async () => {
  const db = fakeIndexedDB(), a = store(db), b = store(db);
  a.acknowledgePriorAttempts(await a.count()); b.acknowledgePriorAttempts(await b.count());
  const results = await Promise.allSettled([a.claim(hash(1)), b.claim(hash(2))]);
  assert.equal(results.filter(r => r.status === 'fulfilled' && r.value).length, 1);
  assert.match(results.find(r => r.status === 'rejected').reason.message, /history changed/);
  assert.equal(await a.count(), 1);
  b.acknowledgePriorAttempts(1); assert.equal(await b.claim(hash(2)), true);
});

test('missing acknowledgment and failed counter writes leave no partial attempt', async () => {
  const db = fakeIndexedDB(), a = store(db);
  await assert.rejects(a.claim(hash(1)), /history changed/); assert.equal(await a.count(), 0);
  a.acknowledgePriorAttempts(0); db.failNextPut();
  await assert.rejects(a.claim(hash(1)), /Cannot persist attempt/);
  assert.equal(await a.count(), 0); assert.equal(db.records().length, 0);
  assert.equal(await a.claim(hash(1)), true);
});

test('unscoped participant laboratory keeps its existing session replay protection', async () => {
  const a = new BrowserAttemptStore(session.client, fakeIndexedDB());
  assert.equal(await a.claim(hash(1)), true); assert.equal(await a.claim(hash(1)), false);
  await assert.rejects(a.count(), /requires a job scope/);
});
