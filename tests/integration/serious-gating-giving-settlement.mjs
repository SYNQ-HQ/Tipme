// Slice 3's fixtures for ops-serious-gating.test.mjs: one entry per serious action the slice adds.
// ctx is { q, db: () => database.db, person }; each fixture returns { payload, happened }.
// SEAM(slice 3): Task 5 adds the bank name action's fixture here.
import { randomUUID } from 'node:crypto';

export function givingSettlementWired(ctx) {
  const { q } = ctx;
  return {
    // The gift fee per plan: one basis point above the rates in force, each time.
    'giving_fees.change': async () => {
      const latest = async () => {
        const [row] = await q(
          `SELECT free_bps, pro_bps FROM giving_fee_rates
            ORDER BY effective_from DESC, created_at DESC LIMIT 1`,
        );
        return row ? [row.free_bps, row.pro_bps] : [300, 250];
      };
      const [free, pro] = await latest();
      const next = [free + 1, pro + 1];
      return {
        payload: { freeBps: String(next[0]), proBps: String(next[1]) },
        happened: async () =>
          JSON.stringify(await latest()) === JSON.stringify(next),
      };
    },
    // The organisation limits and release wait: one hour more than the wait in force, each time.
    'giving_limits.change': async () => {
      const latest = async () => {
        const [row] = await q(
          `SELECT delay_hours FROM giving_limit_settings
            ORDER BY effective_from DESC, created_at DESC LIMIT 1`,
        );
        return row ? row.delay_hours : 24;
      };
      const next = (await latest()) + 1;
      return {
        payload: {
          dailyLimitMinor: '200000000',
          firstWithdrawalCapMinor: '50000000',
          allowanceMinor: '20000000',
          delayHours: next,
        },
        happened: async () => (await latest()) === next,
      };
    },
    // One organisation's own fee: a made-up organisation, its owner not staff.
    'giving_fee.set': async () => {
      const organisationId = randomUUID();
      const owner = randomUUID();
      await q(`INSERT INTO users (id) VALUES ($1)`, [owner]);
      await q(
        `INSERT INTO giving_organisations (id, slug, name, type, contact_name, contact_email, status,
           verified_at, plan, quick_picks_minor, created_by)
         VALUES ($1, $2, 'Grace Assembly', 'church', 'Test Contact', 'contact@example.com', 'verified',
           now(), 'free', '{200000,500000,1000000}', $3)`,
        [organisationId, `grace-${organisationId.slice(0, 8)}`, owner],
      );
      await q(
        `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES ($1, $2, $3, 'owner')`,
        [randomUUID(), organisationId, owner],
      );
      const latest = async () =>
        (
          await q(
            `SELECT custom_fee_bps FROM giving_organisations WHERE id = $1`,
            [organisationId],
          )
        )[0].custom_fee_bps;
      return {
        payload: { organisationId, customBps: '400' },
        happened: async () => (await latest()) === 400,
      };
    },
  };
}
