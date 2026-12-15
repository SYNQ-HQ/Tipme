import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adminRoleLine, adminsSay } from '../src/lib/poster-giving-admins.ts';

// The poster Admins' decisions (the Giving board's G18 under the Giving home's "Set up."), as pure
// functions. Every word is today's (GIVING_COPY.setup.admins).

const LEAD =
  'The people who help run this organisation on TipMe. Each joins with their own account.';
const FREE =
  'Free has the owner and 1 admin. Giving Pro adds more admins, branch admins, and Finance and Viewer roles.';

test('adminsSay: Pro says today’s lead, “Each joins with their own account.” highlighted', () => {
  assert.deepEqual(adminsSay({ pro: true, lead: LEAD, freeLimit: FREE }), {
    before: 'The people who help run this organisation on TipMe. ',
    em: 'Each joins with their own account.',
    after: '',
  });
});

test('adminsSay: Free says today’s Free limit instead (board G18.6), “Giving Pro” highlighted', () => {
  assert.deepEqual(adminsSay({ pro: false, lead: LEAD, freeLimit: FREE }), {
    before: 'Free has the owner and 1 admin. ',
    em: 'Giving Pro',
    after: ' adds more admins, branch admins, and Finance and Viewer roles.',
  });
});

test('adminRoleLine: the role, its branch, and the paused line on one small line (board G18.5)', () => {
  assert.equal(
    adminRoleLine({ role: 'HQ admin', branch: '', paused: '' }),
    'HQ admin',
  );
  assert.equal(
    adminRoleLine({ role: 'Branch admin', branch: 'at Ikeja', paused: '' }),
    'Branch admin at Ikeja',
  );
  assert.equal(
    adminRoleLine({
      role: 'Branch admin',
      branch: 'at Ikeja',
      paused: 'Paused: no access until Giving Pro is renewed.',
    }),
    'Branch admin at Ikeja · Paused: no access until Giving Pro is renewed.',
  );
});
