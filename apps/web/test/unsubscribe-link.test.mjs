import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAccountantsEmail } from '../src/lib/unsubscribe-link.ts';

const link = (type) =>
  `${Buffer.from(`00000000-0000-4000-8000-000000000001:${type}`).toString('base64url')}.signature`;

test('only the accountant’s own email gets the words for someone with no account', () => {
  assert.equal(isAccountantsEmail(link('accountant_report_ready')), true);
  for (const other of [link('weekly_report'), '', 'nope', '%%%.x'])
    assert.equal(isAccountantsEmail(other), false, other);
});
