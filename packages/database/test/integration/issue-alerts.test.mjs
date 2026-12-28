import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { moneyIssuesToTell, openIssue } from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

const NOW = new Date('2026-12-28T09:00:00Z');
const HOUR = 3_600_000;

test('money issues to tell staff about', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const open = async (kind, now = NOW) =>
    (
      await openIssue(database.db, {
        dedupeKey: `${kind}.${randomUUID()}`,
        kind,
        subject: { profileId: ADA },
        now,
      })
    ).id;
  const failed = await open('payout_failed');
  const older = await open(
    'payment_conflict',
    new Date(NOW.getTime() - 47 * HOUR),
  );
  // Not money, too old, closed, on a release-check page, or already posted by its own alert.
  await open('stuck_tip');
  await open('payout_failed', new Date(NOW.getTime() - 49 * HOUR));
  const closed = await open('payout_failed');
  await database.pool.query(
    `UPDATE issues SET status = 'resolved', resolved_at = now(), resolved_by = 'system' WHERE id = $1`,
    [closed],
  );
  const rehearsal = await open('payout_failed');
  await database.pool.query(
    `UPDATE issues SET rehearsal = true WHERE id = $1`,
    [rehearsal],
  );
  for (const kind of [
    'account_takeover_reported',
    'reserve_empty',
    'provider_key_refused',
    'collect_own_money_wait',
    'collect_in_debt',
    'collect_reserve_low',
    'collect_invariant_broken',
    'collect_auto_payout_on',
    'fee_waivers_paused',
  ])
    await open(kind);

  const rows = await moneyIssuesToTell(database.db, { now: NOW });
  // Oldest first, and nothing about whose it is.
  assert.deepEqual(rows, [
    { id: older, kind: 'payment_conflict' },
    { id: failed, kind: 'payout_failed' },
  ]);
});
