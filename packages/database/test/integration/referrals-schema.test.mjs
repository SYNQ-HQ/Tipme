import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  const [{ user_id: ada }] = await rows(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  const [{ user_id: tobi }] = await rows(
    'SELECT user_id FROM profiles WHERE id = $1',
    [TOBI],
  );
  const query = (sql, params) => database.pool.query(sql, params);
  const code = (userId, text, off = null) =>
    query(
      `INSERT INTO referral_codes (id, code, user_id, switched_off_at) VALUES ($1, $2, $3, $4) RETURNING id`,
      [randomUUID(), text, userId, off],
    ).then((r) => r.rows[0].id);
  return { ...database, rows, query, code, ada, tobi };
}

test('a code is unique without regard to case', async (t) => {
  const { code, ada, tobi } = await fresh(t);
  await code(ada, 'ab2cd3e');
  await assert.rejects(code(tobi, 'AB2CD3E'), { code: '23505' });
});

test('a user has one live code; a switched-off one does not count', async (t) => {
  const { code, ada } = await fresh(t);
  await code(ada, 'AAAA222', new Date());
  await code(ada, 'BBBB222');
  await assert.rejects(code(ada, 'CCCC222'), { code: '23505' });
});

test('one attribution per user; flag kinds and resolutions are checked', async (t) => {
  const { code, query, rows, ada, tobi } = await fresh(t);
  const codeId = await code(ada, 'AAAA222');
  const attribute = () =>
    query(
      `INSERT INTO referral_attributions (id, user_id, code_id, referrer_user_id, basis)
       VALUES ($1, $2, $3, $4, 'cookie') RETURNING id`,
      [randomUUID(), tobi, codeId, ada],
    ).then((r) => r.rows[0].id);
  const attributionId = await attribute();
  await assert.rejects(attribute(), { code: '23505' });
  await assert.rejects(
    query(
      `INSERT INTO referral_attributions (id, user_id, code_id, referrer_user_id, basis)
       VALUES ($1, $2, $3, $4, 'guess')`,
      [randomUUID(), ada, codeId, ada],
    ),
    { code: '23514' },
  );
  const flag = (kind) =>
    query(
      `INSERT INTO referral_flags (id, attribution_id, kind) VALUES ($1, $2, $3)`,
      [randomUUID(), attributionId, kind],
    );
  await assert.rejects(flag('other'), { code: '23514' });
  await flag('same_bank');
  await assert.rejects(flag('same_bank'), { code: '23505' });
  await assert.rejects(
    query(`UPDATE referral_flags SET resolution = 'maybe'`),
    { code: '23514' },
  );
  await query(`UPDATE referral_flags SET resolution = 'cleared'`);
  assert.equal(
    (await rows('SELECT count(*)::int AS n FROM referral_flags'))[0].n,
    1,
  );
});

test('a person has one open BRM period, and any number of ended ones', async (t) => {
  const { query, ada, tobi } = await fresh(t);
  const period = (userId, endsOn) =>
    query(
      `INSERT INTO referral_brms (id, user_id, display_name, starts_on, ends_on, created_by)
       VALUES ($1, $2, 'Ada', '2026-01-01', $3, $4)`,
      [randomUUID(), userId, endsOn, tobi],
    );
  await period(ada, '2026-03-31');
  await period(ada, null);
  await assert.rejects(period(ada, null), { code: '23505' });
});

test('device marks are stored against a code', async (t) => {
  const { code, query, ada } = await fresh(t);
  const codeId = await code(ada, 'AAAA222');
  await query(
    `INSERT INTO referral_device_marks (id, device_hash, code_id, expires_at)
     VALUES ($1, 'h', $2, now() + interval '30 days')`,
    [randomUUID(), codeId],
  );
});

test('settings hold exactly one row, 2 / 200000 / 90, and only one can exist', async (t) => {
  const { rows, query } = await fresh(t);
  const found = await rows(
    'SELECT id, min_tips, min_total_minor::text AS total, window_days FROM referral_settings',
  );
  assert.deepEqual(found, [
    { id: 1, min_tips: 2, total: '200000', window_days: 90 },
  ]);
  await assert.rejects(query('INSERT INTO referral_settings (id) VALUES (2)'), {
    code: '23514',
  });
});

test('a money floor of zero is accepted; a negative one is not', async (t) => {
  const { rows, query } = await fresh(t);
  await query('UPDATE referral_settings SET min_total_minor = 0');
  assert.equal(
    (await rows('SELECT min_total_minor::text AS n FROM referral_settings'))[0]
      .n,
    '0',
  );
  await assert.rejects(
    query('UPDATE referral_settings SET min_total_minor = -1'),
    { code: '23514' },
  );
  await assert.rejects(query('UPDATE referral_settings SET min_tips = 0'), {
    code: '23514',
  });
});

test('sessions can carry a device fingerprint', async (t) => {
  const { rows } = await fresh(t);
  const [{ data_type: type, is_nullable: nullable }] = await rows(
    `SELECT data_type, is_nullable FROM information_schema.columns
      WHERE table_name = 'sessions' AND column_name = 'device_fingerprint'`,
  );
  assert.equal(type, 'text');
  assert.equal(nullable, 'YES');
});

test('the migration gives the owner role both referral permissions', async (t) => {
  const { rows, query } = await fresh(t);
  // A reset empties the roles; an owner that existed before the migration is topped up by it: replay that step.
  await query(
    `INSERT INTO roles (id, name, system) VALUES ('owner', 'Owner', true) ON CONFLICT DO NOTHING`,
  );
  const migration = readFileSync(
    new URL('../../drizzle/0146_referrals.sql', import.meta.url),
    'utf8',
  );
  const grants = migration
    .split('--> statement-breakpoint')
    .map((statement) =>
      statement
        .split('\n')
        .filter((line) => !line.startsWith('--'))
        .join('\n')
        .trim(),
    )
    .filter((statement) =>
      statement.startsWith('INSERT INTO role_permissions'),
    );
  assert.ok(grants.length > 0, 'the migration grants the owner role');
  for (const grant of grants) await query(grant);
  const found = await rows(
    `SELECT permission FROM role_permissions WHERE role_id = 'owner' ORDER BY 1`,
  );
  assert.deepEqual(
    found.map((r) => r.permission),
    ['referrals.manage', 'referrals.view'],
  );
});

test('notifications take the five referral kinds, once per referral and kind', async (t) => {
  const { code, query, ada, tobi } = await fresh(t);
  const codeId = await code(ada, 'AAAA222');
  const attributionId = await query(
    `INSERT INTO referral_attributions (id, user_id, code_id, referrer_user_id, basis)
     VALUES ($1, $2, $3, $4, 'cookie') RETURNING id`,
    [randomUUID(), tobi, codeId, ada],
  ).then((r) => r.rows[0].id);
  const notice = (kind) =>
    query(
      `INSERT INTO notifications (id, user_id, kind, referral_attribution_id, title, body)
       VALUES ($1, $2, $3, $4, 'Title', 'Body')`,
      [randomUUID(), ada, kind, attributionId],
    );
  await notice('referral_signed_up');
  await assert.rejects(notice('referral_signed_up'), { code: '23505' });
  await notice('referral_page_live');
  // First tip (owner, 18 Dec 2026): a kind of its own, told once per referral.
  await notice('referral_first_tip');
  await assert.rejects(notice('referral_first_tip'), { code: '23505' });
  await assert.rejects(notice('referral_reward'), { code: '23514' });
});

test('the migration keeps every earlier notification kind', () => {
  // Found by content, not by number, so a renumber or a union at merge time keeps this honest.
  const dir = new URL('../../drizzle/', import.meta.url);
  const kindsIn = (file) => {
    const found =
      /ADD CONSTRAINT "notifications_kind" CHECK \(kind IN \(([^)]*)\)\)/.exec(
        readFileSync(new URL(file, dir), 'utf8'),
      );
    return found ? found[1].match(/'[^']+'/g).map((k) => k.slice(1, -1)) : null;
  };
  const withKinds = readdirSync(dir)
    .filter((file) => /^\d{4}_.*\.sql$/.test(file))
    .sort()
    .map((file) => ({ file, kinds: kindsIn(file) }))
    .filter(({ kinds }) => kinds !== null);
  const at = withKinds.findIndex(({ kinds }) =>
    kinds.includes('referral_brm_made'),
  );
  assert.ok(at > 0, 'a migration adds the referral kinds after an earlier one');
  const earlier = withKinds[at - 1].kinds;
  const now = withKinds[at].kinds;
  const referral = [
    'referral_brm_made',
    'referral_brm_ended',
    'referral_signed_up',
    'referral_page_live',
    'referral_qualified',
  ];
  assert.deepEqual([...now].sort(), [...earlier, ...referral].sort());
  assert.equal(new Set(now).size, now.length, 'no kind is listed twice');
});

test('welcomed_at starts empty and referral_summary starts on', async (t) => {
  const { rows, query, ada, tobi } = await fresh(t);
  await query(
    `INSERT INTO referral_brms (id, user_id, display_name, starts_on, created_by)
     VALUES ($1, $2, 'Ada', '2026-01-01', $3)`,
    [randomUUID(), ada, tobi],
  );
  await query(`INSERT INTO mail_preferences (user_id) VALUES ($1)`, [ada]);
  assert.equal(
    (await rows('SELECT welcomed_at FROM referral_brms'))[0].welcomed_at,
    null,
  );
  assert.equal(
    (await rows('SELECT referral_summary FROM mail_preferences'))[0]
      .referral_summary,
    true,
  );
});
