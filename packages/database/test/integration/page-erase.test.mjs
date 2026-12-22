import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  balanceOf,
  createPaymentIntent,
  createQuote,
  erasePageContent,
  refuseWhileMoneyIsTheirs,
  sendSupportRequest,
  setAvatar,
  setCover,
} from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

// Account reset, PR A: deletion's money guard and its page-content erase, shared so a reset can run
// the same ones. Deletion's own tests pin that deleting is unchanged; these pin the pieces alone.

const ADA_USER = '00000000-0000-7000-8000-00000000a0a1';

/** An in-memory stand-in for the R2 store. */
function memoryStore() {
  const objects = new Map();
  return {
    endpoint: 'memory://',
    objects,
    async put(key, webp) {
      objects.set(key, Buffer.from(webp));
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async remove(key) {
      objects.delete(key);
    },
  };
}

const webp = (label) => Buffer.from(`RIFF0000WEBPVP8 ${label}`);

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  return { ...database, rows };
}

/** A tip on Ada's page (or another), waiting for payment (no money moved). */
async function aTip(db, handle = 'ada') {
  const quote = await createQuote(db, {
    handle,
    tipMinor: 200000n,
    currency: 'NGN',
  });
  return createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
}

/** Rows written as they are, with triggers and their checks bypassed (as other tests place states). */
async function raw(pool, write) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await write((sql, params) => client.query(sql, params));
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** One balanced posting: `side` on Ada's `code` account, the other side on a clearing account. */
async function post(q, code, side, amountMinor) {
  const account = async (profileId, accountCode) =>
    (
      await q(
        `INSERT INTO ledger_accounts (id, code, kind, currency, profile_id)
         VALUES (gen_random_uuid(), $1, 'liability', 'NGN', $2)
         ON CONFLICT (code, currency, profile_id, business_id, organisation_id, oauth_app_id) DO UPDATE SET code = EXCLUDED.code
         RETURNING id`,
        [accountCode, profileId],
      )
    ).rows[0].id;
  const mine = await account(ADA, code);
  const clearing = await account(null, 'provider_clearing');
  const [{ id: transactionId }] = (
    await q(
      `INSERT INTO ledger_transactions (id, operation_type, operation_key, currency)
       VALUES (gen_random_uuid(), 'payment', $1, 'NGN') RETURNING id`,
      [`test:${randomUUID()}`],
    )
  ).rows;
  const other = side === 'debit' ? 'credit' : 'debit';
  await q(
    `INSERT INTO ledger_entries (id, transaction_id, account_id, profile_id, side, amount_minor, currency)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $6, 'NGN'),
            (gen_random_uuid(), $1, $5, NULL, $7, $6, 'NGN')`,
    [transactionId, mine, ADA, side, clearing, amountMinor, other],
  );
}

const refusal = async (db) => {
  try {
    await db.transaction((tx) => refuseWhileMoneyIsTheirs(tx, ADA));
    return null;
  } catch (error) {
    return error.code ?? String(error);
  }
};

const balance = (database) => balanceOf(database.db, ADA);

test('erasePageContent clears page content and nothing else', async (t) => {
  const database = await fresh(t);
  const { db, rows } = database;
  const store = memoryStore();

  // Ada's page, full: every kind of content, plus what the erase must leave alone.
  await rows(
    `UPDATE profiles SET plan = 'pro', bio = 'Barista at Yaba', role = 'Barista', craft = 'Coffee',
            note = 'Thank you!', links = $2::jsonb, socials = $3::jsonb,
            cover_design = 'dark', cover_colour = 'ocean', cover_animation = 'drift', cover_motion = 'loop',
            thanks_line = 'You made my day', thanks_style = 'night', thanks_signed = true,
            phone_public = true
      WHERE id = $1`,
    [
      ADA,
      JSON.stringify([{ url: 'https://example.com/menu', label: 'Menu' }]),
      JSON.stringify({ instagram: 'ada.brews' }),
    ],
  );
  await setAvatar(db, ADA_USER, webp('avatar'), store);
  await setCover(db, ADA_USER, webp('cover'), store, [
    { width: 640, webp: webp('cover-640') },
  ]);
  const tip = await aTip(db);
  const [{ id: campaignId }] = await rows(
    `INSERT INTO campaigns (id, profile_id, name, slug) VALUES (gen_random_uuid(), $1, 'Rent', 'rent') RETURNING id`,
    [ADA],
  );
  await rows(
    `INSERT INTO tip_campaigns (tip_id, campaign_id) VALUES ($1, $2)`,
    [tip.tipId, campaignId],
  );
  // A link's source tag is the owner's own label too (public API step 7, review m10); another
  // page's tag stays.
  const tobiTip = await aTip(db, 'tobi');
  await rows(
    `INSERT INTO tip_link_tags (tip_id, tag) VALUES ($1, 'menu'), ($2, 'blog')`,
    [tip.tipId, tobiTip.tipId],
  );
  // Measures go with the page's tips; another page's stays.
  await rows(
    `INSERT INTO tip_measures (tip_id, channel, device)
     VALUES ($1, 'qr', 'mobile'), ($2, 'link', 'desktop')`,
    [tip.tipId, tobiTip.tipId],
  );
  await rows(
    `INSERT INTO monthly_recaps (id, profile_id, month, data) VALUES (gen_random_uuid(), $1, '2026-10', '{}')`,
    [ADA],
  );
  const [{ id: supporterId }] = await rows(
    `INSERT INTO supporters (id, profile_id, key_hash, label, first_at, last_at)
     VALUES (gen_random_uuid(), $1, $2, 'Tobi', now(), now()) RETURNING id`,
    [ADA, Buffer.alloc(32, 1)],
  );
  await rows(
    `INSERT INTO tip_supporters (tip_id, supporter_id) VALUES ($1, $2)`,
    [tip.tipId, supporterId],
  );
  await rows(
    `INSERT INTO page_studios (profile_id, draft, rev) VALUES ($1, '{"v":2,"blocks":[]}', 1)`,
    [ADA],
  );
  const imageId = randomUUID();
  await rows(
    `INSERT INTO studio_images (id, profile_id, width, height) VALUES ($1, $2, 1200, 800)`,
    [imageId, ADA],
  );
  const studioKey = `studio/${ADA}/${imageId}/master.webp`;
  await rows(
    `INSERT INTO studio_image_files (image_id, name, size, object_key) VALUES ($1, 'master', 10, $2)`,
    [imageId, studioKey],
  );
  await sendSupportRequest(db, {
    userId: ADA_USER,
    topic: 'tip',
    body: 'A tip did not show up',
  });

  const [{ object_key: avatarKey }] = await rows(
    'SELECT object_key FROM profile_avatars WHERE profile_id = $1',
    [ADA],
  );
  const [{ object_key: coverKey }] = await rows(
    'SELECT object_key FROM profile_covers WHERE profile_id = $1',
    [ADA],
  );
  const [{ object_key: renditionKey }] = await rows(
    'SELECT object_key FROM profile_cover_renditions WHERE profile_id = $1',
    [ADA],
  );
  assert.ok(
    avatarKey && coverKey && renditionKey,
    'the photos are in the store',
  );

  const kept = async () => ({
    page: (
      await rows(
        `SELECT handle, handle_lower, display_name, page_state, phone_public, email_public, plan
           FROM profiles WHERE id = $1`,
        [ADA],
      )
    )[0],
    tips: await rows(
      'SELECT id, status, intent_id FROM tips WHERE profile_id = $1 ORDER BY id',
      [ADA],
    ),
    supportRequests: await rows(
      'SELECT id, topic, body FROM support_requests WHERE user_id = $1 ORDER BY id',
      [ADA_USER],
    ),
  });
  const before = await kept();
  assert.equal(before.supportRequests.length, 1);
  assert.ok(before.tips.some((row) => row.id === tip.tipId));

  const now = new Date();
  const keys = await db.transaction((tx) =>
    erasePageContent(tx, { profileId: ADA, now }),
  );

  assert.deepEqual(
    [...keys].sort(),
    [avatarKey, coverKey, renditionKey, studioKey].sort(),
    'it returns every object key of the erased photos',
  );
  const [page] = await rows(
    `SELECT role, bio, craft, note, avatar_path, cover_design, cover_colour, cover_animation,
            cover_motion, cover_path, links, socials, thanks_line, thanks_style, thanks_signed
       FROM profiles WHERE id = $1`,
    [ADA],
  );
  assert.deepEqual(page, {
    role: null,
    bio: null,
    craft: null,
    note: null,
    avatar_path: null,
    cover_design: null,
    cover_colour: null,
    cover_animation: null,
    cover_motion: null,
    cover_path: null,
    links: [],
    socials: {},
    thanks_line: null,
    thanks_style: null,
    thanks_signed: false,
  });
  for (const [table, column, id] of [
    ['supporters', 'profile_id', ADA],
    ['tip_supporters', 'supporter_id', supporterId],
    ['tip_campaigns', 'campaign_id', campaignId],
    ['tip_link_tags', 'tip_id', tip.tipId],
    ['tip_measures', 'tip_id', tip.tipId],
    ['campaigns', 'profile_id', ADA],
    ['monthly_recaps', 'profile_id', ADA],
    ['profile_avatars', 'profile_id', ADA],
    ['profile_cover_renditions', 'profile_id', ADA],
    ['profile_covers', 'profile_id', ADA],
    ['page_studios', 'profile_id', ADA],
    ['studio_images', 'profile_id', ADA],
  ]) {
    const [{ n }] = await rows(
      `SELECT count(*)::int AS n FROM ${table} WHERE ${column} = $1`,
      [id],
    );
    assert.equal(n, 0, `${table} has no rows for Ada`);
  }
  assert.deepEqual(
    await kept(),
    before,
    'the handle, name, page state, contact switches, tips and support requests stay',
  );
  assert.deepEqual(
    await rows('SELECT tag FROM tip_link_tags WHERE tip_id = $1', [
      tobiTip.tipId,
    ]),
    [{ tag: 'blog' }],
    'another page’s tag stays',
  );
  assert.deepEqual(
    await rows('SELECT channel FROM tip_measures WHERE tip_id = $1', [
      tobiTip.tipId,
    ]),
    [{ channel: 'link' }],
    'another page’s measure stays',
  );
  // The objects are only named, never removed here: the caller removes them after its commit.
  assert.equal(store.objects.size, 3);
});

test('refuseWhileMoneyIsTheirs refuses each kind of money', async (t) => {
  const cases = [
    {
      name: 'available',
      kind: 'availableMinor',
      seed: async ({ pool }) =>
        raw(pool, (q) => post(q, 'recipient_payable', 'credit', 1000)),
    },
    {
      name: 'confirming',
      kind: 'confirmingMinor',
      seed: async ({ db, pool }) => {
        const intent = await aTip(db);
        await raw(pool, (q) =>
          q("UPDATE payment_attempts SET status = 'PENDING' WHERE id = $1", [
            intent.attemptId,
          ]),
        );
      },
    },
    {
      name: 'kept',
      kind: 'keptMinor',
      seed: async ({ pool }) =>
        raw(pool, async (q) => {
          await q(
            "UPDATE profiles SET collection_mode = 'collect' WHERE id = $1",
            [ADA],
          );
          await post(q, 'held_for_recipients', 'debit', 1000);
        }),
    },
    {
      name: 'on its way',
      kind: 'onItsWayMinor',
      seed: async ({ pool }) =>
        raw(pool, async (q) => {
          await q(
            "UPDATE profiles SET collection_mode = 'collect', collect_verified_at = now() WHERE id = $1",
            [ADA],
          );
          await post(q, 'held_for_recipients', 'debit', 1000);
        }),
    },
    {
      name: 'refund held',
      kind: 'refundHeldMinor',
      seed: async ({ db, pool }) => {
        const { tipId } = await aTip(db);
        await raw(pool, async (q) => {
          await q(
            "UPDATE profiles SET collection_mode = 'collect', collect_verified_at = now() WHERE id = $1",
            [ADA],
          );
          await post(q, 'held_for_recipients', 'debit', 1000);
          await q(
            `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, provider, environment,
                    amount_minor, currency, status, review_reason, idempotency_key)
             VALUES (gen_random_uuid(), 'share', $1::uuid, $2, 'mock', 'sandbox', 1000, 'NGN',
                     'review', 'refund', 'tipme-collect-' || $1::text)`,
            [tipId, ADA],
          );
        });
      },
    },
    {
      name: 'a held dispute',
      // Fix round 1 (I4): the balance now shows what a dispute holds, as its own part.
      kind: 'disputeHeldMinor',
      only: true,
      seed: async ({ db, pool }) => {
        const { tipId } = await aTip(db);
        await raw(pool, (q) =>
          q(
            `INSERT INTO disputes (id, provider, partner_dispute_id, tip_id, amount_minor, currency,
                    status, held_minor, last_event_at)
             VALUES (gen_random_uuid(), 'mock', $1, $2, 1000, 'NGN', 'open', 1000, now())`,
            [`dsp_${randomUUID()}`, tipId],
          ),
        );
      },
    },
  ];
  for (const each of cases)
    await t.test(`${each.name}: HAS_BALANCE`, async (t) => {
      const database = await fresh(t);
      await each.seed(database);
      const money = await balance(database);
      assert.ok(money[each.kind] > 0n, `the seed is ${each.name} money`);
      // The dispute's money is the only money: every other part is nothing.
      if (each.only)
        assert.ok(
          Object.entries(money).every(
            ([kind, minor]) => kind === each.kind || minor <= 0n,
          ),
          'nothing but the dispute holds money',
        );
      assert.equal(await refusal(database.db), 'HAS_BALANCE');
    });

  await t.test('a zero balance resolves', async (t) => {
    const database = await fresh(t);
    assert.equal(await refusal(database.db), null);
  });

  await t.test('a negative balance (a debt) resolves', async (t) => {
    const database = await fresh(t);
    await raw(database.pool, (q) =>
      post(q, 'recipient_payable', 'debit', 1000),
    );
    assert.ok((await balance(database)).availableMinor < 0n);
    assert.equal(await refusal(database.db), null);
  });
});
