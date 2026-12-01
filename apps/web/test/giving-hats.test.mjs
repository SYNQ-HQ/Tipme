import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentHat, hatHref, hatLabel, hatsOf } from '../src/lib/hats.ts';

// TipMe Giving, Task 10: an organisation someone helps run is a hat in the account menu, from
// `GET /v1/me/giving-roles`, beside their page and their businesses.
const account = (handle) => ({
  userId: 'u',
  email: 'x@example.com',
  emailVerified: true,
  hasProfile: handle !== null,
  handle,
});
const giving = (...organisations) => ({ organisations });
const grace = {
  id: '0190a1b2-0000-7000-8000-000000000001',
  slug: 'grace',
  name: 'Grace Assembly',
  role: 'owner',
  logoPath: null,
};

test('an account with a page and a Giving organisation shows both, the page first', () => {
  const hats = hatsOf(account('ada'), null, giving(grace));
  assert.deepEqual(
    hats.map((hat) => hat.kind),
    ['page', 'giving'],
  );
  assert.equal(hatLabel(hats[1]), 'Grace Assembly');
  assert.equal(hats[1].role, 'owner');
});

test('hatHref for the giving hat opens that organisation', () => {
  const [hat] = hatsOf(account(null), null, giving(grace));
  assert.equal(hatHref(hat), `/dashboard/giving?org=${grace.id}`);
});

test('with Giving off (null) or no organisation, no giving hat; businesses keep their place', () => {
  const roles = {
    manages: [
      {
        businessId: 'b',
        slug: 'b',
        name: 'Suya Spot',
        status: 'verified',
        role: 'owner',
      },
    ],
    works: [],
    invitations: 0,
  };
  assert.deepEqual(
    hatsOf(account('ada'), roles, null).map((hat) => hat.kind),
    ['page', 'owner'],
  );
  assert.deepEqual(
    hatsOf(account('ada'), roles, giving()).map((hat) => hat.kind),
    ['page', 'owner'],
  );
  assert.deepEqual(
    hatsOf(account('ada'), roles, giving(grace)).map((hat) => hat.kind),
    ['page', 'owner', 'giving'],
  );
  // The old two-argument call still works.
  assert.deepEqual(
    hatsOf(account('ada'), roles).map((hat) => hat.kind),
    ['page', 'owner'],
  );
});

test('the Giving pages wear the organisation in ?org=, else the first', () => {
  const other = {
    ...grace,
    id: '0190a1b2-0000-7000-8000-000000000002',
    name: 'Hope Trust',
    role: 'hq_admin',
  };
  const hats = hatsOf(account('ada'), null, giving(grace, other));
  const worn = currentHat(hats, '/dashboard/giving', `?org=${other.id}`);
  assert.equal(worn?.kind, 'giving');
  assert.equal(worn && hatLabel(worn), 'Hope Trust');
  assert.equal(
    currentHat(hats, '/dashboard/giving/codes/print', '').name,
    'Grace Assembly',
  );
  // Registering a new one belongs to the login, like Settings.
  assert.equal(currentHat(hats, '/dashboard/giving/register', ''), null);
  assert.equal(currentHat(hats, '/dashboard', '').kind, 'page');
});
