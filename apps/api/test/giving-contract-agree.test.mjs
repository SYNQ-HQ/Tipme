import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as contracts from '@tipme/contracts';
import * as domain from '@tipme/domain';

// Contracts can't import domain, so each keeps its own copy of the Giving tuples (as
// SHARE_OPTIONS_BPS is kept). Schema checks and the rules must never drift apart.
for (const name of ['GIVING_ORG_TYPES', 'GIVING_ROLES', 'GIVING_ICONS']) {
  test(`${name} is the same in contracts and domain`, () => {
    assert.ok(Array.isArray(contracts[name]), `contracts.${name}`);
    assert.deepEqual([...domain[name]], [...contracts[name]]);
  });
}

test('every default category icon is a contracts icon', () => {
  for (const c of domain.GIVING_DEFAULT_CATEGORIES)
    assert.ok(contracts.GIVING_ICONS.includes(c.icon), c.icon);
});
