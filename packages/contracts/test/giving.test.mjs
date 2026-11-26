import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FEATURE_SWITCH_CATALOGUE,
  GIVING_AUDIT_ACTIONS,
  GIVING_ICONS,
  GIVING_ORG_TYPES,
  GIVING_ROLES,
  GIVING_VERIFICATION_STATES,
  featureSwitchBuilt,
} from '../dist/index.js';

test('the giving switch is a money switch, off, and not built', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.giving;
  assert.equal(entry.label, 'TipMe Giving');
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.notBuilt, true);
  assert.deepEqual(entry.env, { name: 'GIVING', on: 'on', off: 'off' });
  assert.equal(featureSwitchBuilt('giving'), false);
});

test('the shared Giving tuples hold what the schema checks need', () => {
  assert.deepEqual(GIVING_ORG_TYPES, [
    'church',
    'mosque',
    'other_religious',
    'ngo_charity',
    'other',
  ]);
  assert.equal(GIVING_ROLES.length, 5);
  assert.ok(GIVING_ICONS.length >= 6);
  assert.ok(GIVING_AUDIT_ACTIONS.includes('category.delete'));
  assert.equal(new Set(GIVING_AUDIT_ACTIONS).size, GIVING_AUDIT_ACTIONS.length);
  assert.deepEqual(GIVING_VERIFICATION_STATES, [
    'not_started',
    'draft',
    'submitted',
    'more_needed',
    'approved',
  ]);
});
