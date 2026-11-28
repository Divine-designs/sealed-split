import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMechanisms } from '../src/mechanism-analysis.mjs';

test('ascending monetary rule reveals provider cutoff on every successful buyer view', () => {
  for (let n = 2; n <= 8; n++) {
    const data = analyzeMechanisms(n).rules.ascending.roles.buyer;
    assert.equal(data.successfulViews, data.successfulViewsIdentifyingThreshold);
  }
});

test('hidden-choice output still identifies thresholds at boundary inputs', () => {
  const { buyer, provider } = analyzeMechanisms(5).rules['hidden-random-choice'].roles;
  assert.deepEqual(buyer.views.find(v => v.own === 4 && v.observed === 0).possible, [0]);
  assert.deepEqual(provider.views.find(v => v.own === 0 && v.observed === 4).possible, [4]);
  assert.deepEqual(buyer.views.find(v => v.own === 4 && v.observed === null).possible, [5]);
  assert.deepEqual(provider.views.find(v => v.own === 0 && v.observed === null).possible, [-1]);
});

test('hidden choice has exactly the feasibility bounds implied by a selected outcome', () => {
  for (let n = 2; n <= 8; n++) {
    const roles = analyzeMechanisms(n).rules['hidden-random-choice'].roles;
    for (const v of roles.buyer.views.filter(v => v.observed !== null)) {
      assert.deepEqual(v.possible, Array.from({ length: v.observed + 1 }, (_, i) => i));
    }
    for (const v of roles.provider.views.filter(v => v.observed !== null)) {
      assert.deepEqual(v.possible, Array.from({ length: n - v.observed }, (_, i) => v.observed + i));
    }
  }
});

test('center-first reduces some inference but cannot promise threshold hiding', () => {
  const { buyer, provider } = analyzeMechanisms(5).rules['center-first'].roles;
  assert(buyer.successfulViewsIdentifyingThreshold > 0);
  assert(provider.successfulViewsIdentifyingThreshold > 0);
  assert(buyer.successfulViewsIdentifyingThreshold < buyer.successfulViews);
  assert(provider.successfulViewsIdentifyingThreshold < provider.successfulViews);
});
