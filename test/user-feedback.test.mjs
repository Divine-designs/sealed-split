import test from 'node:test';
import assert from 'node:assert/strict';
import { actionError, progressText } from '../browser/user-feedback.mjs';
test('revoked approvals and changed amounts get actionable explanations', () => {
  assert.match(actionError(new Error('Stale job field: adapterNonce')), /revoked.*Reload/);
  assert.doesNotMatch(actionError(new Error('Stale job field: adapterNonce')), /adapterNonce/);
  assert.match(actionError(new Error('Stale job field: priorSettled')), /payment amounts changed/);
  assert.match(actionError({ cause: { code: 4001 } }), /declined/);
  assert.equal(actionError(new Error('x'.repeat(1000))).length, 350);
  assert.match(actionError(new Error('Failed to fetch')), /service could not be reached/);
  assert.match(actionError(new Error('Invalid session lifetime')), /expired or has an invalid deadline/);
});
test('progress distinguishes completion, interruption and unavailable timing without a percentage', () => {
  const data = { elapsedMs: 6500, sentBytes: 2048, receivedBytes: 1024, stage: 'computing' };
  assert.equal(progressText({ ...data, elapsedMs: null }), '');
  assert.match(progressText(data), /6s elapsed.*2 KiB produced; 1 KiB received/);
  assert.doesNotMatch(progressText(data), /%/);
  assert.match(progressText({ ...data, stage: 'complete' }), /See the result below/);
  assert.doesNotMatch(progressText({ ...data, stage: 'complete' }), /payment|approval/i);
  assert.match(progressText({ ...data, stage: 'complete', elapsedMs: 450 }), /under 1s elapsed/);
  assert.match(progressText({ ...data, stage: 'aborted' }), /not a no-deal result/);
});
