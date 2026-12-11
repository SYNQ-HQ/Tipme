import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  confirmGift,
  giftVerifiedOf,
  mailSealing,
  matchCollectGift,
  openSecret,
  pretendGiftCollection,
  reconcileGifts,
  recordGiftEvent,
  startGift,
  unchosenGiftCollection,
} from '../../dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
  seedUser,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

const { createMockProvider } = await import('../../../payments/dist/index.js');
const { Redis } = createRequire(
  new URL('../../../payments/package.json', import.meta.url),
)('ioredis');

// TipMe Giving, Task 18 (spec §4.2, §6.1, §8, §9a): the collection boundary. A gift starts only for
// an organisation taking gifts, at an address the page resolves, within the platform minimum and the
// staff maximum, and with nothing the organisation didn't ask for. The receipt email is sealed before
// it is stored. A gift becomes `successful` only from a read-back that matches it, once.

const sealing = mailSealing(Buffer.alloc(32, 7));
const WEB = 'http://localhost:3000';
const EMAIL = 'giver.example@example.com';
const MIN = 60_000;
const tokenOf = (giftId) => `token-for-${giftId}-padded-to-twenty`;

/** The pretend boundary, by hand: records every call, answers what each reference was told. */
function fakeCollection({ name = 'fake' } = {}) {
  const calls = [];
  const answers = new Map();
  let n = 0;
  return {
    name,
    calls,
    answers,
    async start(input) {
      calls.push(input);
      // A little later, as a real partner answers, so parallel starts overlap.
      await new Promise((resolve) => setTimeout(resolve, 20));
      n += 1;
      const providerReference = `fake_gift_${input.giftId}`;
      return {
        providerReference,
        checkoutUrl: `/pay/${providerReference}`,
        expiresAt: new Date(Date.now() + 30 * MIN),
      };
    },
    async verify(reference) {
      // A read-back always carries what the partner took (a paid direct gift is booked with it).
      return {
        feeMinor: 0n,
        ...(answers.get(reference) ?? {
          status: 'pending',
          amountMinor: 0n,
          currency: 'NGN',
        }),
      };
    },
    started: () => n,
  };
}

test('giving gifts', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  const setUp = async (options = {}) => {
    await database.fresh();
    const ownerId = await seedUser(database.pool);
    await q(
      `UPDATE users SET email = 'owner.example@example.com', email_verified_at = now() WHERE id = $1`,
      [ownerId],
    );
    const org = await seedOrganisation(database.pool, { ownerId, ...options });
    // The suite's stand-in collection is named 'fake': a direct organisation needs a ready account
    // at that provider too (slice 2's readiness check).
    if (options.merchantAccount !== false)
      await seedOrganisationAccount(database.pool, org.organisationId, {
        provider: 'fake',
      });
    // A checked bank, so an organisation that is or becomes You collect takes gifts.
    await seedOrganisationBank(database.pool, org.organisationId);
    const [{ slug }] = await q(
      `SELECT slug FROM giving_organisations WHERE id = $1`,
      [org.organisationId],
    );
    return { ...org, slug };
  };
  const gift = (org, extra = {}) => ({
    organisation: org.slug,
    category: 'offering',
    amountMinor: '500000',
    shareContact: false,
    source: 'link',
    idempotencyKey: randomUUID(),
    ...extra,
    // The summary's total: the amount, as the giver pays no fee (P2-5).
    totalMinor: extra.totalMinor ?? extra.amountMinor ?? '500000',
  });
  // One collection stands for both routes; a record of the two is passed as it is.
  const routed = (collection) =>
    typeof collection.start === 'function'
      ? { direct: collection, collect: collection }
      : collection;
  const start = (collection, input, now, extra = {}) =>
    startGift(db, routed(collection), sealing, {
      collectOn: true,
      ...extra,
      ...input,
      urls: { webOrigin: WEB },
      receiptTokenOf: tokenOf,
      ...(now ? { now } : {}),
    });
  const refused = async (promise, code) => {
    await assert.rejects(promise, (error) => {
      assert.equal(error.code, code);
      return true;
    });
  };
  const gifts = () => q(`SELECT * FROM giving_gifts ORDER BY created_at`);

  await t.test(
    'a gift starts pending with one checkout; the email is sealed, never stored plain',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      const started = await start(
        collection,
        gift(org, { email: EMAIL, shareContact: true, note: 'For the choir' }),
      );
      const [row] = await gifts();
      assert.equal(started.giftId, row.id);
      assert.equal(started.receiptToken, tokenOf(row.id));
      assert.equal(started.checkoutUrl, `${WEB}/pay/fake_gift_${row.id}`);
      assert.equal(row.status, 'pending');
      assert.equal(row.amount_minor, '500000');
      assert.equal(row.category_id, org.categories.offering);
      assert.equal(row.branch_id, null);
      assert.equal(row.provider, 'fake');
      assert.equal(row.provider_reference, `fake_gift_${row.id}`);
      assert.equal(row.note, 'For the choir');
      assert.equal(row.share_contact, true);
      assert.match(
        row.reference,
        /^TMG-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/,
      );
      // G-R19: sealed before the insert, a masked hint beside it, no plaintext anywhere in the row.
      assert.ok(!JSON.stringify(row).includes(EMAIL));
      assert.ok(!JSON.stringify(row).includes('giver.example'));
      assert.equal(openSecret(sealing.key, row.receipt_email_sealed), EMAIL);
      assert.match(row.receipt_email_hint, /^g•+@example\.com$/);
      assert.equal(
        openSecret(sealing.key, row.receipt_link_sealed),
        `/gift/${row.id}#t=${tokenOf(row.id)}`,
      );
      // One start, on TipMe's terms: bank transfer only while TipMe takes nothing (G12).
      assert.equal(collection.calls.length, 1);
      assert.deepEqual(collection.calls[0], {
        giftId: row.id,
        amountMinor: 500_000n,
        currency: 'NGN',
        paymentMethods: ['bank_transfer'],
        successUrl: `${WEB}/gift/${row.id}`,
        cancelUrl: `${WEB}/gift/${row.id}`,
        idempotencyKey: `tipme-gift-${row.id}`,
        organisationId: org.organisationId,
        feeMinor: BigInt(row.fee_minor),
      });
    },
  );

  await t.test(
    "an organisation whose route account isn't ready takes no new gift, and a repeat start is refused too",
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      const notReady = async () => false;
      // A gift started while the account was ready.
      const first = gift(org);
      await start(collection, first);
      assert.equal(collection.started(), 1);
      // A new gift: refused, nothing stored, the partner never asked.
      await refused(
        start(collection, gift(org), undefined, { accountCheck: notReady }),
        'GIVING_NOT_TAKING_GIFTS',
      );
      // A repeat start of the first gift is judged on the gift's own route, and refused too.
      await refused(
        start(collection, first, undefined, { accountCheck: notReady }),
        'GIVING_NOT_TAKING_GIFTS',
      );
      assert.equal((await gifts()).length, 1);
      assert.equal(collection.started(), 1);
      // The default check answers ready: the repeat start is answered as before.
      const again = await start(collection, first);
      assert.equal(again.giftId, (await gifts())[0].id);
    },
  );

  await t.test('a gift stores its price snapshot when it starts', async () => {
    const org = await setUp();
    await start(fakeCollection(), gift(org, { amountMinor: '600000' }));
    const [row] = await gifts();
    assert.equal(row.fee_bps, 300);
    assert.equal(row.fee_minor, '18000');
    assert.equal(row.organisation_minor, '582000');
  });

  await t.test(
    "the collection is told whose gift it is and TipMe's fee",
    async () => {
      const org = await setUp({ plan: 'free' });
      const collection = fakeCollection();
      await start(collection, gift(org, { amountMinor: '1000000' }));
      assert.equal(collection.calls.length, 1);
      assert.equal(collection.calls[0].organisationId, org.organisationId);
      assert.equal(collection.calls[0].feeMinor, 30_000n);
    },
  );

  await t.test('a new gift is priced at the rates in force', async () => {
    const org = await setUp({ plan: 'free' });
    await start(fakeCollection(), gift(org, { amountMinor: '1000000' }));
    const [row] = await gifts();
    assert.equal(row.fee_bps, 300);
    assert.equal(row.fee_minor, '30000');
  });

  await t.test(
    'a repeat start keeps its snapshot when the rates change',
    async () => {
      const org = await setUp({ plan: 'free' });
      const now = new Date(Date.now() - 10_000);
      const input = gift(org, { amountMinor: '1000000' });
      const collection = fakeCollection();
      await start(collection, input, now);
      await q(`UPDATE giving_organisations SET plan = 'pro' WHERE id = $1`, [
        org.organisationId,
      ]);
      const again = await start(
        collection,
        input,
        new Date(now.getTime() + 10 * MIN),
      );
      const rows = await gifts();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].fee_bps, 300);
      assert.equal(rows[0].fee_minor, '30000');
      assert.equal(again.giftId, rows[0].id);
      assert.equal(rows[0].amount_minor, '1000000');
    },
  );

  await t.test(
    'card is offered only when the fee covers the card cost (P2-11)',
    async () => {
      const methodsFor = async (plan, amountMinor) => {
        const org = await setUp({ plan });
        const collection = fakeCollection();
        await start(collection, gift(org, { amountMinor }));
        return collection.calls[0].paymentMethods;
      };
      assert.deepEqual(await methodsFor('free', '599900'), ['bank_transfer']);
      assert.deepEqual(await methodsFor('free', '600000'), [
        'bank_transfer',
        'card',
      ]);
      assert.deepEqual(await methodsFor('pro', '1199800'), ['bank_transfer']);
      assert.deepEqual(await methodsFor('pro', '1200000'), [
        'bank_transfer',
        'card',
      ]);
    },
  );

  await t.test(
    'a repeat start keeps the snapshot it was made with',
    async () => {
      const org = await setUp({ plan: 'pro' });
      // Made a little while ago, so the repeat start doesn't wait for the first one's checkout.
      const now = new Date(Date.now() - 10_000);
      const input = gift(org, { amountMinor: '1199800' });
      const collection = fakeCollection();
      const failing = {
        ...collection,
        async start() {
          throw new Error('lost answer');
        },
      };
      await assert.rejects(start(failing, input, now), /lost answer/);
      await q(`UPDATE giving_organisations SET plan = 'free' WHERE id = $1`, [
        org.organisationId,
      ]);
      await start(collection, input, new Date(now.getTime() + 10 * MIN));
      const rows = await gifts();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].fee_bps, 250);
      assert.equal(rows[0].fee_minor, '29995');
      // Pro's fee (29,995) is under the card cost (29,996); a reprice at Free (35,994) would offer card.
      assert.deepEqual(collection.calls[0].paymentMethods, ['bank_transfer']);
    },
  );

  await t.test(
    "a gift copies its organisation's route and starts on that route's collection",
    async () => {
      const org = await setUp({ route: 'collect' });
      const direct = fakeCollection({ name: 'mock' });
      const collect = fakeCollection({ name: 'mock' });
      await start({ direct, collect }, gift(org));
      const [row] = await gifts();
      assert.equal(row.route, 'collect');
      assert.equal(row.provider, 'mock');
      assert.equal(collect.calls.length, 1);
      assert.equal(direct.calls.length, 0);
    },
  );

  await t.test(
    'a direct organisation starts on the direct collection',
    async () => {
      const org = await setUp();
      const direct = fakeCollection({ name: 'mock' });
      const collect = fakeCollection({ name: 'other' });
      await start({ direct, collect }, gift(org), undefined, {
        collectOn: false,
      });
      const [row] = await gifts();
      assert.equal(row.route, 'direct');
      assert.equal(direct.calls.length, 1);
      assert.equal(collect.calls.length, 0);
    },
  );

  await t.test(
    'a collect organisation takes no gifts while giving_collect is off',
    async () => {
      const org = await setUp({ route: 'collect' });
      const collect = fakeCollection();
      await refused(
        start({ direct: fakeCollection(), collect }, gift(org), undefined, {
          collectOn: false,
        }),
        'GIVING_NOT_TAKING_GIFTS',
      );
      assert.equal((await gifts()).length, 0);
      assert.equal(collect.calls.length, 0);
    },
  );

  await t.test(
    'a route with no collection chosen refuses with 503 and stores nothing',
    async () => {
      const org = await setUp({ route: 'collect' });
      await refused(
        start(
          {
            direct: fakeCollection(),
            collect: unchosenGiftCollection('mock'),
          },
          gift(org),
        ),
        'GIVING_COLLECTION_NOT_CHOSEN',
      );
      assert.equal((await gifts()).length, 0);
    },
  );

  await t.test(
    "a repeat start after the organisation's route changed keeps the gift's own route",
    async () => {
      const org = await setUp({ route: 'collect' });
      const now = new Date(Date.now() - 10_000);
      const input = gift(org);
      const direct = fakeCollection({ name: 'mock' });
      const collect = fakeCollection({ name: 'mock' });
      const failing = {
        ...collect,
        async start() {
          throw new Error('lost answer');
        },
      };
      await assert.rejects(
        start({ direct, collect: failing }, input, now),
        /lost answer/,
      );
      await q(
        `UPDATE giving_organisations SET giving_route = 'direct' WHERE id = $1`,
        [org.organisationId],
      );
      await start(
        { direct, collect },
        input,
        new Date(now.getTime() + 10 * MIN),
      );
      const rows = await gifts();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].route, 'collect');
      assert.equal(collect.calls.length, 1);
      assert.equal(direct.calls.length, 0);
    },
  );

  await t.test(
    "a repeat start is judged on the gift's own route: a direct gift survives its organisation moving to collect with the switch off",
    async () => {
      const org = await setUp();
      const now = new Date(Date.now() - 10_000);
      const input = gift(org);
      const direct = fakeCollection({ name: 'mock' });
      const collect = fakeCollection({ name: 'mock' });
      const failing = {
        ...direct,
        async start() {
          throw new Error('lost answer');
        },
      };
      await assert.rejects(
        start({ direct: failing, collect }, input, now),
        /lost answer/,
      );
      await q(
        `UPDATE giving_organisations SET giving_route = 'collect' WHERE id = $1`,
        [org.organisationId],
      );
      const started = await start(
        { direct, collect },
        input,
        new Date(now.getTime() + 10 * MIN),
        { collectOn: false },
      );
      assert.match(started.checkoutUrl, /fake_gift_/);
      const rows = await gifts();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].route, 'direct');
      assert.equal(direct.calls.length, 1);
      assert.equal(collect.calls.length, 0);
      // A new gift is still the organisation's route now: collect, with the switch off.
      await refused(
        start({ direct, collect }, gift(org), undefined, {
          collectOn: false,
        }),
        'GIVING_NOT_TAKING_GIFTS',
      );
    },
  );

  await t.test(
    'a repeat start of a collect gift is refused on its own route after the organisation moves to direct',
    async () => {
      for (const [label, collectOn, collect, code] of [
        [
          'off',
          false,
          fakeCollection({ name: 'mock' }),
          'GIVING_NOT_TAKING_GIFTS',
        ],
        [
          'unwired',
          true,
          unchosenGiftCollection('mock'),
          'GIVING_COLLECTION_NOT_CHOSEN',
        ],
      ]) {
        const org = await setUp({ route: 'collect' });
        const now = new Date(Date.now() - 10_000);
        const input = gift(org);
        const direct = fakeCollection({ name: 'mock' });
        const live = fakeCollection({ name: 'mock' });
        const failing = {
          ...live,
          async start() {
            throw new Error('lost answer');
          },
        };
        await assert.rejects(
          start({ direct, collect: failing }, input, now),
          /lost answer/,
        );
        await q(
          `UPDATE giving_organisations SET giving_route = 'direct' WHERE id = $1`,
          [org.organisationId],
        );
        await refused(
          start(
            { direct, collect },
            input,
            new Date(now.getTime() + 10 * MIN),
            { collectOn },
          ),
          code,
        );
        assert.equal(direct.calls.length, 0, label);
        assert.equal(collect.calls?.length ?? 0, 0, label);
        const rows = await gifts();
        assert.equal(rows.length, 1, label);
        assert.equal(rows[0].provider_reference, null, label);
      }
    },
  );

  await t.test('without an email nothing about one is kept', async () => {
    const org = await setUp();
    await start(fakeCollection(), gift(org));
    const [row] = await gifts();
    assert.equal(row.receipt_email_sealed, null);
    assert.equal(row.receipt_email_hint, null);
    assert.equal(row.receipt_link_sealed, null);
  });

  await t.test(
    'a hidden, archived, unknown or other branch’s category is not found',
    async () => {
      const org = await setUp({
        plan: 'pro',
        branchesOn: true,
        branches: [
          { slug: 'ikeja', name: 'Ikeja' },
          { slug: 'yaba', name: 'Yaba' },
        ],
      });
      await q(`UPDATE giving_categories SET hidden = true WHERE id = $1`, [
        org.categories.tithe,
      ]);
      await q(
        `UPDATE giving_categories SET archived_at = now() WHERE id = $1`,
        [org.categories.welfare],
      );
      await q(`UPDATE giving_categories SET branch_id = $1 WHERE id = $2`, [
        org.branches.ikeja,
        org.categories.thanksgiving,
      ]);
      const collection = fakeCollection();
      for (const input of [
        { category: 'tithe' },
        { category: 'welfare' },
        { category: 'no-such-category' },
        { category: 'thanksgiving' },
        { branch: 'yaba', category: 'thanksgiving' },
        // A category slug is not a branch.
        { branch: 'offering', category: 'other' },
      ])
        await refused(
          start(collection, gift(org, input)),
          'GIVING_CATEGORY_NOT_FOUND',
        );
      assert.equal(collection.calls.length, 0);
      // The branch's own category, at its branch.
      await start(
        collection,
        gift(org, { branch: 'ikeja', category: 'thanksgiving' }),
      );
      const [row] = await gifts();
      assert.equal(row.branch_id, org.branches.ikeja);
      assert.equal(row.category_id, org.categories.thanksgiving);
    },
  );

  await t.test(
    'a branch when branches are not in force: the gift is unbranched, as the page',
    async () => {
      const org = await setUp({
        plan: 'free',
        branchesOn: true,
        branches: [{ slug: 'ikeja', name: 'Ikeja' }],
      });
      await start(fakeCollection(), gift(org, { branch: 'ikeja' }));
      const [row] = await gifts();
      assert.equal(row.branch_id, null);
      assert.equal(row.category_id, org.categories.offering);
    },
  );

  await t.test(
    'the platform minimum and the staff maximum are the server’s',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      await refused(
        start(collection, gift(org, { amountMinor: '199999' })),
        'GIVING_AMOUNT_TOO_SMALL',
      );
      await refused(
        start(collection, gift(org, { amountMinor: '0' })),
        'GIVING_AMOUNT_TOO_SMALL',
      );
      await q(
        `INSERT INTO giving_settings (id, grace_days, max_gift_minor, required_documents, effective_from, reason)
         VALUES (gen_random_uuid(), 14, 1000000, '{registration_certificate,proof_of_authority}', now() - interval '1 minute', 'Test maximum')`,
      );
      await refused(
        start(collection, gift(org, { amountMinor: '1000001' })),
        'GIVING_AMOUNT_TOO_LARGE',
      );
      assert.equal(collection.calls.length, 0);
      assert.equal((await gifts()).length, 0);
      await start(collection, gift(org, { amountMinor: '200000' }));
      await start(collection, gift(org, { amountMinor: '1000000' }));
      assert.equal((await gifts()).length, 2);
    },
  );

  await t.test(
    'a name only when asked for; a purpose only for Other with the question on',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      await refused(
        start(collection, gift(org, { name: 'Example Giver' })),
        'GIVING_NAME_NOT_ASKED',
      );
      await refused(
        start(
          collection,
          gift(org, { category: 'other', purposeNote: 'Choir robes' }),
        ),
        'GIVING_PURPOSE_NOT_ASKED',
      );
      await q(
        `UPDATE giving_organisations SET ask_name = true, other_asks_purpose = true WHERE id = $1`,
        [org.organisationId],
      );
      await refused(
        start(collection, gift(org, { purposeNote: 'Choir robes' })),
        'GIVING_PURPOSE_NOT_ASKED',
      );
      assert.equal(collection.calls.length, 0);
      await start(
        collection,
        gift(org, {
          category: 'other',
          name: 'Example Giver',
          purposeNote: 'Choir robes',
        }),
      );
      const [row] = await gifts();
      assert.equal(row.giver_name, 'Example Giver');
      assert.equal(row.purpose_note, 'Choir robes');
    },
  );

  await t.test(
    'replaying the key of a decided gift answers its receipt, never its closed checkout',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      const input = gift(org);
      const first = await start(collection, input);
      await confirmGift(db, {
        giftId: first.giftId,
        sealing,
        now: new Date(),
        verified: {
          status: 'failed',
          amountMinor: 500_000n,
          currency: 'NGN',
        },
      });
      const again = await start(collection, input);
      assert.deepEqual(again, {
        giftId: first.giftId,
        receiptToken: first.receiptToken,
        checkoutUrl: `${WEB}/gift/${first.giftId}`,
      });
      assert.equal(collection.calls.length, 1);
    },
  );

  await t.test(
    'a reference already taken is drawn again, a bounded number of times',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      const taken = await start(collection, gift(org));
      const [{ reference }] = await q(
        `SELECT reference FROM giving_gifts WHERE id = $1`,
        [taken.giftId],
      );
      const draws = [reference, reference, 'TMG-AAAA-BBBB'];
      const started = await start(collection, {
        ...gift(org),
        newReference: () => draws.shift(),
      });
      const [row] = await q(
        `SELECT reference FROM giving_gifts WHERE id = $1`,
        [started.giftId],
      );
      assert.equal(row.reference, 'TMG-AAAA-BBBB');
      // Always taken: refused after the bounded tries, nothing stored, the partner never asked.
      const before = collection.calls.length;
      await assert.rejects(
        start(collection, { ...gift(org), newReference: () => reference }),
      );
      assert.equal(collection.calls.length, before);
      assert.equal((await gifts()).length, 2);
    },
  );

  await t.test(
    'the same idempotency key twice in parallel: one gift, one start, one checkout',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      const input = gift(org);
      const [a, b] = await Promise.all([
        start(collection, input),
        start(collection, input),
      ]);
      assert.equal(a.giftId, b.giftId);
      assert.equal(a.checkoutUrl, b.checkoutUrl);
      assert.equal(a.receiptToken, b.receiptToken);
      assert.equal(collection.calls.length, 1);
      assert.equal((await gifts()).length, 1);
      // Later, the same answer again without asking the partner.
      const c = await start(collection, input);
      assert.equal(c.checkoutUrl, a.checkoutUrl);
      assert.equal(collection.calls.length, 1);
      // The same key for a different gift is refused.
      await refused(
        start(collection, { ...input, amountMinor: '600000' }),
        'IDEMPOTENCY_CONFLICT',
      );
    },
  );

  await t.test(
    'a start whose answer was lost is asked again with the same key',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      const input = gift(org);
      const lost = {
        ...collection,
        async start(value) {
          collection.calls.push(value);
          throw new Error('no answer');
        },
      };
      await assert.rejects(start(lost, input), /no answer/);
      const [row] = await gifts();
      assert.equal(row.status, 'pending');
      assert.equal(row.provider_reference, null);
      // Asked again a minute later: no first start is still waiting for its answer.
      await q(
        `UPDATE giving_gifts SET created_at = now() - interval '1 minute' WHERE id = $1`,
        [row.id],
      );
      const again = await start(collection, input);
      assert.equal(again.giftId, row.id);
      assert.equal(collection.calls.length, 2);
      assert.equal(
        collection.calls[0].idempotencyKey,
        collection.calls[1].idempotencyKey,
      );
    },
  );

  await t.test(
    'no money flow chosen (O1): refused before anything is stored',
    async () => {
      const org = await setUp();
      const unchosen = unchosenGiftCollection('bachs');
      await refused(start(unchosen, gift(org)), 'GIVING_COLLECTION_NOT_CHOSEN');
      assert.equal((await gifts()).length, 0);
      await refused(
        unchosen.verify('anything'),
        'GIVING_COLLECTION_NOT_CHOSEN',
      );
    },
  );

  await t.test(
    'an unverified organisation is "not taking gifts" whatever the collection',
    async () => {
      const unchosen = unchosenGiftCollection('bachs');
      for (const status of ['pending', 'suspended']) {
        const org = await setUp(status === 'pending' ? { status } : {});
        if (status === 'suspended')
          await q(
            `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'Test suspension' WHERE id = $1`,
            [org.organisationId],
          );
        await refused(start(unchosen, gift(org)), 'GIVING_NOT_TAKING_GIFTS');
        assert.equal((await gifts()).length, 0, status);
      }
      const verified = await setUp();
      await refused(
        start(unchosen, gift(verified)),
        'GIVING_COLLECTION_NOT_CHOSEN',
      );
      assert.equal((await gifts()).length, 0);
    },
  );

  const startOne = async (org, extra = {}) => {
    const collection = fakeCollection();
    const started = await start(collection, gift(org, extra));
    const [row] = await q(`SELECT * FROM giving_gifts WHERE id = $1`, [
      started.giftId,
    ]);
    return { collection, started, row };
  };
  const confirm = (giftId, verified, extra = {}) =>
    confirmGift(db, { giftId, verified, sealing, now: new Date(), ...extra });
  const paid = (amountMinor = 500_000n, extra = {}) => ({
    status: 'succeeded',
    amountMinor,
    currency: 'NGN',
    // What the partner took: a paid direct gift is booked with it.
    feeMinor: 0n,
    method: 'NGN_BANK_TRANSFER',
    ...extra,
  });
  const mail = (type) =>
    q(
      `SELECT dedupe_key, data_sealed, user_id FROM mail_messages WHERE type = $1 ORDER BY created_at`,
      [type],
    );

  await t.test(
    'a matching read-back makes it successful once; the receipt is queued once',
    async () => {
      const org = await setUp();
      const { row } = await startOne(org, { email: EMAIL });
      const first = await confirm(row.id, paid());
      assert.deepEqual(first, {
        outcome: 'successful',
        organisationSlug: org.slug,
      });
      const again = await confirm(row.id, paid());
      assert.equal(again.outcome, 'already');
      const [after] = await q(`SELECT * FROM giving_gifts WHERE id = $1`, [
        row.id,
      ]);
      assert.equal(after.status, 'successful');
      assert.equal(after.method, 'bank_transfer');
      assert.ok(after.verified_at);
      assert.equal(after.failure, null);
      // The link is only kept until the receipt is queued.
      assert.equal(after.receipt_link_sealed, null);
      const receipts = await mail('gift_receipt');
      assert.equal(receipts.length, 1);
      assert.equal(receipts[0].dedupe_key, `gift_receipt:${row.id}`);
      const data = JSON.parse(openSecret(sealing.key, receipts[0].data_sealed));
      assert.deepEqual(data, {
        organisationName: 'Grace Assembly',
        branch: null,
        category: 'Offering',
        amount: '500000',
        reference: row.reference,
        time: row.created_at.toISOString(),
        receiptPath: `/gift/${row.id}#t=${tokenOf(row.id)}`,
      });
    },
  );

  await t.test(
    'the first-gift email goes once per organisation, to its owner',
    async () => {
      const org = await setUp();
      const one = await startOne(org);
      const two = await startOne(org);
      await Promise.all([
        confirm(one.row.id, paid()),
        confirm(two.row.id, paid()),
      ]);
      const firsts = await mail('giving_first_gift');
      assert.equal(firsts.length, 1);
      assert.equal(
        firsts[0].dedupe_key,
        `giving_first_gift:${org.organisationId}`,
      );
      assert.equal(firsts[0].user_id, org.ownerId);
      // No receipt without an email.
      assert.equal((await mail('gift_receipt')).length, 0);
    },
  );

  await t.test(
    'with the giving switch off a paid gift is still recorded and receipted; no first-gift email',
    async () => {
      const org = await setUp();
      const { row } = await startOne(org, { email: EMAIL });
      const result = await confirm(row.id, paid(), { givingOn: false });
      assert.equal(result.outcome, 'successful');
      assert.equal((await mail('gift_receipt')).length, 1);
      assert.equal((await mail('giving_first_gift')).length, 0);
    },
  );

  await t.test(
    'a different amount or currency: failed, amount_mismatch, one issue, no receipt',
    async () => {
      const org = await setUp();
      const { row } = await startOne(org, { email: EMAIL });
      const result = await confirm(row.id, paid(499_999n));
      assert.equal(result.outcome, 'failed');
      assert.equal((await confirm(row.id, paid(499_999n))).outcome, 'already');
      const [after] = await q(`SELECT * FROM giving_gifts WHERE id = $1`, [
        row.id,
      ]);
      assert.equal(after.status, 'failed');
      assert.equal(after.failure, 'amount_mismatch');
      assert.equal(after.receipt_link_sealed, null);
      const issues = await q(
        `SELECT kind, severity, subject, summary FROM issues WHERE kind = 'payment_mismatch'`,
      );
      assert.equal(issues.length, 1);
      assert.equal(issues[0].severity, 'money');
      assert.deepEqual(issues[0].subject, {
        organisationId: org.organisationId,
        giftId: row.id,
      });
      assert.match(issues[0].summary, /gift to a Giving organisation/);
      assert.equal((await mail('gift_receipt')).length, 0);
      // The currency too.
      const other = await startOne(org);
      assert.equal(
        (await confirm(other.row.id, paid(500_000n, { currency: 'USD' })))
          .outcome,
        'failed',
      );
    },
  );

  await t.test(
    'pending or not found is no proof; a decline fails it; after 30 minutes it is not paid',
    async () => {
      const org = await setUp();
      const { row } = await startOne(org);
      for (const status of ['pending', 'not_found'])
        assert.equal(
          (
            await confirm(row.id, {
              status,
              amountMinor: 0n,
              currency: 'XXX',
            })
          ).outcome,
          'still_pending',
        );
      const declined = await startOne(org);
      assert.equal(
        (
          await confirm(declined.row.id, {
            status: 'failed',
            amountMinor: 500_000n,
            currency: 'NGN',
          })
        ).outcome,
        'failed',
      );
      const [failed] = await q(
        `SELECT status, failure FROM giving_gifts WHERE id = $1`,
        [declined.row.id],
      );
      assert.deepEqual(failed, { status: 'failed', failure: 'declined' });
      // Older than 30 minutes and still unknown at the provider: not paid.
      const later = new Date(row.created_at.getTime() + 31 * MIN);
      assert.equal(
        (
          await confirm(
            row.id,
            { status: 'not_found', amountMinor: 0n, currency: 'XXX' },
            { now: later },
          )
        ).outcome,
        'failed',
      );
      const [expired] = await q(
        `SELECT status, failure FROM giving_gifts WHERE id = $1`,
        [row.id],
      );
      assert.deepEqual(expired, { status: 'failed', failure: 'not_paid' });
    },
  );

  await t.test(
    'a late payment after "not paid" or a decline is still recorded: the money was taken',
    async () => {
      const org = await setUp();
      const { row } = await startOne(org, { email: EMAIL });
      await confirm(
        row.id,
        { status: 'not_found', amountMinor: 0n, currency: 'XXX' },
        { now: new Date(row.created_at.getTime() + 31 * MIN) },
      );
      const late = await confirm(row.id, paid());
      assert.equal(late.outcome, 'successful');
      const [after] = await q(
        `SELECT status, failure FROM giving_gifts WHERE id = $1`,
        [row.id],
      );
      assert.deepEqual(after, { status: 'successful', failure: null });
      // The link is kept while the gift is failed, so the late success still sends the receipt, once.
      assert.equal((await confirm(row.id, paid())).outcome, 'already');
      const receipts = await mail('gift_receipt');
      assert.equal(receipts.length, 1);
      assert.equal(receipts[0].dedupe_key, `gift_receipt:${row.id}`);
      const [cleared] = await q(
        `SELECT receipt_link_sealed FROM giving_gifts WHERE id = $1`,
        [row.id],
      );
      assert.equal(cleared.receipt_link_sealed, null);
      // After a decline too; never after a mismatch (that stays failed for staff).
      const declined = await startOne(org, { email: EMAIL });
      await confirm(declined.row.id, {
        status: 'failed',
        amountMinor: 500_000n,
        currency: 'NGN',
      });
      assert.equal(
        (await confirm(declined.row.id, paid())).outcome,
        'successful',
      );
      assert.equal((await mail('gift_receipt')).length, 2);
      const mismatch = await startOne(org);
      await confirm(mismatch.row.id, paid(1n));
      assert.equal((await confirm(mismatch.row.id, paid())).outcome, 'already');
    },
  );

  await t.test(
    'an event is stored once per provider event id, against its gift',
    async () => {
      const org = await setUp();
      const { row } = await startOne(org);
      const event = {
        provider: 'fake',
        providerEventId: `evt_${randomUUID()}`,
        eventType: 'payment.succeeded',
        providerReference: row.provider_reference,
        payload: { id: 'evt', amount: 5n },
      };
      assert.deepEqual(await recordGiftEvent(db, event), { giftId: row.id });
      assert.deepEqual(await recordGiftEvent(db, event), { giftId: row.id });
      const stored = await q(
        `SELECT gift_id, event_type FROM giving_gift_events`,
      );
      assert.deepEqual(stored, [
        { gift_id: row.id, event_type: 'payment.succeeded' },
      ]);
      // Another provider's reference never matches this gift.
      assert.deepEqual(
        await recordGiftEvent(db, {
          ...event,
          provider: 'other',
          providerEventId: `evt_${randomUUID()}`,
        }),
        { giftId: null },
      );
      assert.equal((await q(`SELECT 1 FROM giving_gift_events`)).length, 2);
    },
  );

  await t.test(
    'reconciliation reads back open gifts older than the minimum age, once each',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      const one = await start(collection, gift(org));
      const two = await start(collection, gift(org));
      const old = await start(collection, gift(org));
      await q(
        `UPDATE giving_gifts SET created_at = now() - interval '5 minutes' WHERE id IN ($1, $2)`,
        [one.giftId, two.giftId],
      );
      await q(
        `UPDATE giving_gifts SET created_at = now() - interval '40 minutes' WHERE id = $1`,
        [old.giftId],
      );
      const [r1] = await q(
        `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
        [one.giftId],
      );
      collection.answers.set(r1.provider_reference, paid());
      const [r3] = await q(
        `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
        [old.giftId],
      );
      collection.answers.set(r3.provider_reference, {
        status: 'not_found',
        amountMinor: 0n,
        currency: 'XXX',
      });
      const result = await reconcileGifts(db, {
        collection,
        sealing,
        now: new Date(),
        minAgeMs: 2 * MIN,
      });
      assert.deepEqual(result, {
        checked: 3,
        successful: 1,
        failed: 1,
        errors: 0,
      });
      const rows = await q(
        `SELECT id, status, failure FROM giving_gifts ORDER BY created_at`,
      );
      const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
      assert.equal(byId[one.giftId].status, 'successful');
      assert.equal(byId[two.giftId].status, 'pending');
      assert.deepEqual(
        { status: byId[old.giftId].status, failure: byId[old.giftId].failure },
        { status: 'failed', failure: 'not_paid' },
      );
      // Another provider's gifts are not this collection's to read.
      const other = fakeCollection({ name: 'other' });
      assert.equal(
        (
          await reconcileGifts(db, {
            collection: other,
            sealing,
            now: new Date(),
            minAgeMs: 0,
          })
        ).checked,
        0,
      );
    },
  );

  await t.test('one gift’s trouble never stops the others', async () => {
    const org = await setUp();
    const collection = fakeCollection();
    const a = await start(collection, gift(org));
    const b = await start(collection, gift(org));
    const [ra] = await q(
      `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
      [a.giftId],
    );
    const [rb] = await q(
      `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
      [b.giftId],
    );
    collection.answers.set(rb.provider_reference, paid());
    const flaky = {
      ...collection,
      async verify(reference) {
        if (reference === ra.provider_reference) throw new Error('down');
        return collection.verify(reference);
      },
    };
    const result = await reconcileGifts(db, {
      collection: flaky,
      sealing,
      now: new Date(),
      minAgeMs: 0,
    });
    assert.deepEqual(result, {
      checked: 2,
      successful: 1,
      failed: 0,
      errors: 1,
    });
  });

  await t.test(
    'gifts stuck pending never hold the window: the one not read yet is read first',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      const started = [];
      for (let i = 0; i < 51; i += 1)
        started.push(await start(collection, gift(org)));
      const newest = started.pop();
      // The 50 oldest: an hour old, read a minute ago, and their read-back always throws, so each
      // stays pending. The newest is ten minutes old and never read.
      await q(
        `UPDATE giving_gifts SET created_at = now() - interval '1 hour',
           last_read_at = now() - interval '1 minute' WHERE id = ANY($1::uuid[])`,
        [started.map((s) => s.giftId)],
      );
      await q(
        `UPDATE giving_gifts SET created_at = now() - interval '10 minutes' WHERE id = $1`,
        [newest.giftId],
      );
      const [{ provider_reference: reference }] = await q(
        `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
        [newest.giftId],
      );
      collection.answers.set(reference, paid());
      const reads = [];
      const stuck = {
        ...collection,
        async verify(ref) {
          reads.push(ref);
          if (ref !== reference) throw new Error('read-back down');
          return collection.verify(ref);
        },
      };
      const result = await reconcileGifts(db, {
        collection: stuck,
        sealing,
        now: new Date(),
        minAgeMs: 2 * MIN,
      });
      assert.equal(reads[0], reference);
      assert.deepEqual(result, {
        checked: 50,
        successful: 1,
        failed: 0,
        errors: 49,
      });
      const [{ status }] = await q(
        `SELECT status FROM giving_gifts WHERE id = $1`,
        [newest.giftId],
      );
      assert.equal(status, 'successful');
    },
  );

  await t.test(
    'reconciliation re-reads a not-paid gift for a day, at most hourly, and records a late payment',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      const lateStatus = async (giftId) =>
        (
          await q(`SELECT status, failure FROM giving_gifts WHERE id = $1`, [
            giftId,
          ])
        )[0];
      const reads = [];
      const counting = {
        ...collection,
        async verify(reference) {
          reads.push(reference);
          return collection.verify(reference);
        },
      };
      const failedGift = async (createdAgo, lastReadAgo) => {
        const started = await start(collection, gift(org));
        await q(
          `UPDATE giving_gifts SET status = 'failed', failure = 'not_paid',
             created_at = now() - $2::float8 * interval '1 minute',
             last_read_at = CASE WHEN $3::float8 IS NULL THEN NULL
                                 ELSE now() - $3::float8 * interval '1 minute' END
           WHERE id = $1`,
          [started.giftId, createdAgo, lastReadAgo],
        );
        const [{ provider_reference: reference }] = await q(
          `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
          [started.giftId],
        );
        // Every one of them was paid late, at the partner.
        collection.answers.set(reference, paid());
        return { giftId: started.giftId, reference };
      };
      const recent = await failedGift(120, null);
      const stale = await failedGift(25 * 60, null);
      const justRead = await failedGift(120, 10);
      const result = await reconcileGifts(db, {
        collection: counting,
        sealing,
        now: new Date(),
        minAgeMs: 2 * MIN,
      });
      assert.deepEqual(reads, [recent.reference]);
      assert.deepEqual(result, {
        checked: 1,
        successful: 1,
        failed: 0,
        errors: 0,
      });
      assert.deepEqual(await lateStatus(recent.giftId), {
        status: 'successful',
        failure: null,
      });
      assert.deepEqual(await lateStatus(stale.giftId), {
        status: 'failed',
        failure: 'not_paid',
      });
      assert.deepEqual(await lateStatus(justRead.giftId), {
        status: 'failed',
        failure: 'not_paid',
      });
      // A late read that is still unpaid records when it was read, so the next tick skips it.
      const unpaid = await failedGift(120, null);
      collection.answers.set(unpaid.reference, {
        status: 'failed',
        amountMinor: 0n,
        currency: 'NGN',
        feeMinor: 0n,
      });
      reads.length = 0;
      for (let tick = 0; tick < 2; tick += 1)
        await reconcileGifts(db, {
          collection: counting,
          sealing,
          now: new Date(),
          minAgeMs: 2 * MIN,
        });
      assert.deepEqual(reads, [unpaid.reference]);
      const [{ read }] = await q(
        `SELECT last_read_at > now() - interval '1 minute' AS read FROM giving_gifts WHERE id = $1`,
        [unpaid.giftId],
      );
      assert.equal(read, true);
      assert.deepEqual(await lateStatus(unpaid.giftId), {
        status: 'failed',
        failure: 'not_paid',
      });
    },
  );

  await t.test(
    'a You collect gift on the partner is matched by its id, then its checkout, then its charge',
    async () => {
      const org = await setUp({ route: 'collect' });
      const insert = async ({
        reference,
        charge = null,
        route = 'collect',
        provider = 'bachs',
      }) => {
        const id = randomUUID();
        await q(
          `INSERT INTO giving_gifts (id, organisation_id, category_id, reference, amount_minor,
             currency, status, source, provider, provider_reference, idempotency_key, route,
             fee_bps, fee_minor, organisation_minor, charge_reference)
           VALUES ($1, $2, $3, $4, 600000, 'NGN', 'pending', 'link', $5, $6, $7, $8, 300, 18000,
             582000, $9)`,
          [
            id,
            org.organisationId,
            org.categories.offering,
            `TMG-${id.slice(0, 8).toUpperCase()}`,
            provider,
            reference,
            randomUUID(),
            route,
            charge,
          ],
        );
        return id;
      };
      const a = await insert({ reference: 'platform:cs_a', charge: 'ch_a' });
      const b = await insert({ reference: 'platform:cs_b', charge: 'ch_b' });
      const lost = await insert({ reference: null });
      const direct = await insert({
        reference: 'platform:cs_direct',
        route: 'direct',
      });
      const pretend = await insert({
        reference: 'platform:mock_collect_x',
        provider: 'mock',
      });
      const match = (i) =>
        matchCollectGift(db, {
          providerReference: null,
          operationReference: null,
          chargeReference: null,
          ...i,
        });
      assert.deepEqual(await match({ operationReference: a }), {
        giftId: a,
        providerReference: 'platform:cs_a',
      });
      assert.deepEqual(await match({ operationReference: lost }), {
        giftId: lost,
        providerReference: null,
      });
      // TipMe's own reference outranks another gift's checkout, which outranks another's charge.
      assert.equal(
        (
          await match({
            operationReference: a,
            providerReference: 'platform:cs_b',
          })
        ).giftId,
        a,
      );
      assert.equal(
        (
          await match({
            providerReference: 'platform:cs_b',
            chargeReference: 'ch_a',
          })
        ).giftId,
        b,
      );
      assert.equal((await match({ chargeReference: 'ch_b' })).giftId, b);
      // Only a You collect gift on the partner: never a direct or pretend one.
      assert.equal(await match({ operationReference: direct }), null);
      assert.equal(
        await match({ providerReference: 'platform:cs_direct' }),
        null,
      );
      assert.equal(await match({ operationReference: pretend }), null);
      assert.equal(
        await match({ providerReference: 'platform:mock_collect_x' }),
        null,
      );
      // Nothing to match on, or a reference that isn't one: null.
      assert.equal(await match({}), null);
      assert.equal(await match({ operationReference: 'not-a-uuid' }), null);
      assert.equal(await match({ chargeReference: 'ch_none' }), null);
    },
  );

  // Final review A, I-1: the real pretend provider answers `pending` for an unpaid checkout for as
  // long as it keeps it, never `not_found`. So "not paid" (G8) must also come from age alone.
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
  t.after(() => redis.quit());
  const pretend = () => {
    const mock = createMockProvider({
      redis,
      secret: 'test-secret-that-is-at-least-32-chars!!',
      prefix: `t-${randomUUID().slice(0, 8)}`,
    });
    return { mock, collection: pretendGiftCollection(mock) };
  };
  const age = (giftId, minutes) =>
    q(
      `UPDATE giving_gifts SET created_at = now() - $2::float8 * interval '1 minute' WHERE id = $1`,
      [giftId, minutes],
    );
  const payAtPretend = async (mock, giftId) => {
    const [{ provider_reference: reference }] = await q(
      `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
      [giftId],
    );
    await mock.chooseScenario(reference, 'succeed');
    await mock.markMethod(reference, 'NGN_BANK_TRANSFER');
    await mock.settle(reference);
  };
  const statusOf = async (giftId) =>
    (
      await q(`SELECT status, failure FROM giving_gifts WHERE id = $1`, [
        giftId,
      ])
    )[0];

  await t.test(
    'an abandoned pretend checkout is not paid once its life and the reconcile wait are over; a late payment still counts',
    async () => {
      const org = await setUp();
      const { mock, collection } = pretend();
      const started = await start(collection, gift(org, { email: EMAIL }));
      const [{ provider_reference: reference }] = await q(
        `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
        [started.giftId],
      );
      assert.equal((await collection.verify(reference)).status, 'pending');
      // Inside the checkout's life plus the reconcile wait (2 minutes): it may still be paid.
      await age(started.giftId, 31);
      const early = await reconcileGifts(db, {
        collection,
        sealing,
        now: new Date(),
        minAgeMs: 2 * MIN,
      });
      assert.equal(early.checked, 1);
      assert.deepEqual(await statusOf(started.giftId), {
        status: 'pending',
        failure: null,
      });
      // Past both, still pending at the pretend provider: nobody paid it.
      await age(started.giftId, 33);
      const late = await reconcileGifts(db, {
        collection,
        sealing,
        now: new Date(),
        minAgeMs: 2 * MIN,
      });
      assert.deepEqual(late, {
        checked: 1,
        successful: 0,
        failed: 1,
        errors: 0,
      });
      assert.deepEqual(await statusOf(started.giftId), {
        status: 'failed',
        failure: 'not_paid',
      });
      // The read-back that a webhook triggers decides the same way, with the default wait.
      const other = await start(collection, gift(org));
      await age(other.giftId, 33);
      const [{ provider_reference: otherReference }] = await q(
        `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
        [other.giftId],
      );
      assert.equal(
        (await confirm(other.giftId, await collection.verify(otherReference)))
          .outcome,
        'failed',
      );
      // Paid after all (a late transfer): the existing late path makes it a gift, with its receipt.
      await payAtPretend(mock, started.giftId);
      assert.equal(
        (await confirm(started.giftId, await collection.verify(reference)))
          .outcome,
        'successful',
      );
      assert.deepEqual(await statusOf(started.giftId), {
        status: 'successful',
        failure: null,
      });
      assert.equal((await mail('gift_receipt')).length, 1);
    },
  );

  await t.test(
    'fifty-one abandoned pretend gifts never stop a newer paid one being read back',
    async () => {
      const org = await setUp();
      const { mock, collection } = pretend();
      const abandoned = [];
      for (let i = 0; i < 51; i += 1) {
        const started = await start(collection, gift(org));
        abandoned.push(started.giftId);
        // Oldest first, one second apart, all well past the checkout's life.
        await age(started.giftId, 60 + (51 - i) / 60);
      }
      // Paid at the pretend provider, but its webhook was lost (an API restart, say).
      const paidGift = await start(collection, gift(org));
      await age(paidGift.giftId, 10);
      await payAtPretend(mock, paidGift.giftId);
      for (let tick = 0; tick < 2; tick += 1)
        await reconcileGifts(db, {
          collection,
          sealing,
          now: new Date(),
          minAgeMs: 2 * MIN,
        });
      assert.deepEqual(await statusOf(paidGift.giftId), {
        status: 'successful',
        failure: null,
      });
      const [{ n }] = await q(
        `SELECT count(*)::int AS n FROM giving_gifts WHERE id = ANY($1) AND status = 'failed' AND failure = 'not_paid'`,
        [abandoned],
      );
      assert.equal(n, 51);
    },
  );

  await t.test(
    'a read-back of a collect checkout maps to the gift read: unknown statuses are pending, extras kept',
    () => {
      const read = {
        amountMinor: 600_000n,
        currency: 'NGN',
        feeMinor: 9_000n,
        method: 'NGN_CARD',
        collected: true,
        chargeReference: 'ch_1',
      };
      assert.deepEqual(giftVerifiedOf({ ...read, status: 'review' }), {
        ...read,
        status: 'pending',
      });
      assert.equal(
        giftVerifiedOf({ ...read, status: 'unknown' }).status,
        'pending',
      );
      for (const status of ['succeeded', 'failed', 'pending', 'not_found'])
        assert.equal(giftVerifiedOf({ ...read, status }).status, status);
      assert.deepEqual(
        giftVerifiedOf({
          status: 'succeeded',
          amountMinor: 1n,
          currency: 'NGN',
          feeMinor: 0n,
        }),
        { status: 'succeeded', amountMinor: 1n, currency: 'NGN', feeMinor: 0n },
      );
    },
  );
});
