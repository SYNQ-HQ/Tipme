import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { seedAdmin, seedOrganisation } from './giving-fixtures.mjs';
import { ADA, useDatabase } from './helpers.mjs';

// Giving phase 2, slice 3b Task 10: what the database itself refuses about an organisation's
// withdrawal, so no later task can book one wrongly.

const refused = (promise, name) =>
  assert.rejects(promise, (error) => {
    assert.match(String(error.constraint ?? error.message), name);
    return true;
  });

test('giving withdrawal schema', async (t) => {
  const database = await useDatabase(t);
  const q = (text, values = []) =>
    database.pool.query(text, values).then((result) => result.rows);
  await database.fresh();
  const { organisationId } = await seedOrganisation(database.pool);

  const payout = (profileId, orgId, key = randomUUID()) =>
    q(
      `INSERT INTO payouts (id, profile_id, organisation_id, amount_minor, currency, status,
         idempotency_key, request_fingerprint)
       VALUES ($1, $2, $3, 100000, 'NGN', 'REQUESTED', $4, 'fp')`,
      [randomUUID(), profileId, orgId, key],
    );
  const waiver = (values) =>
    q(
      `INSERT INTO fee_waivers (id, scope, kind, profile_id, business_id, organisation_id, fee, payer,
         starts_at, reason)
       VALUES ($1, $2, $3, $4, NULL, $5, $6, 'tipme', now(), 'Test rule')`,
      [
        randomUUID(),
        values.scope ?? 'account',
        values.kind ?? 'giving',
        values.profileId ?? null,
        values.organisationId ?? null,
        values.fee ?? 'withdrawal',
      ],
    );

  await t.test('a payout has exactly one owner', async () => {
    await payout(null, organisationId);
    await refused(payout(ADA, organisationId), /payouts_owner/);
    await refused(payout(null, null), /payouts_owner/);
    await payout(ADA, null);
  });

  await t.test('may_withdraw belongs only to an HQ admin', async () => {
    const hq = await seedAdmin(database.pool, organisationId, 'hq_admin');
    const finance = await seedAdmin(database.pool, organisationId, 'finance');
    await q(
      `UPDATE giving_admins SET may_withdraw = true WHERE organisation_id = $1 AND user_id = $2`,
      [organisationId, hq],
    );
    await refused(
      q(
        `UPDATE giving_admins SET may_withdraw = true WHERE organisation_id = $1 AND user_id = $2`,
        [organisationId, finance],
      ),
      /giving_admins_may_withdraw/,
    );
    const [row] = await q(
      `SELECT may_withdraw FROM giving_admins WHERE organisation_id = $1 AND user_id = $2`,
      [organisationId, finance],
    );
    assert.equal(row.may_withdraw, false);
  });

  await t.test(
    'an organisation account waiver covers only giving withdrawals',
    async () => {
      await waiver({ organisationId });
      await refused(
        waiver({ organisationId, fee: 'tip' }),
        /fee_waivers_account/,
      );
      await refused(
        waiver({ organisationId, profileId: ADA }),
        /fee_waivers_account/,
      );
      await refused(
        waiver({ organisationId, kind: 'individual' }),
        /fee_waivers_account/,
      );
      await refused(
        waiver({ scope: 'kind', organisationId }),
        /fee_waivers_account/,
      );
      // The existing person and kind-wide rows are still accepted.
      await waiver({ kind: 'individual', profileId: ADA });
      await waiver({ scope: 'kind', kind: 'giving' });
    },
  );

  await t.test('a giving_withdrawal email code is accepted', async () => {
    await q(
      `INSERT INTO email_codes (id, email, code_hmac, purpose, expires_at, created_at)
       VALUES ($1, 'ada@example.com', 'x', 'giving_withdrawal', now() + interval '1 hour', now())`,
      [randomUUID()],
    );
    await refused(
      q(
        `INSERT INTO email_codes (id, email, code_hmac, purpose, expires_at, created_at)
         VALUES ($1, 'ada@example.com', 'x', 'nonsense', now() + interval '1 hour', now())`,
        [randomUUID()],
      ),
      /email_codes_purpose/,
    );
  });
});
