import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  collectGiftCollection,
  confirmGift,
  giftPaymentView,
  mailSealing,
  openGiftPayment,
  reconcileGifts,
  startGift,
} from '../../dist/index.js';
import {
  seedOrganisation,
  seedOrganisationBank,
  seedUser,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Paying a gift on TipMe's own page (owner, 28 Dec 2026; spec 2026-12-22-own-checkout-design, for
// gifts): with the switch on, a gift TipMe collects opens nothing when it is made. Its page opens its
// one payment, for whichever page asked first, and everything that refuses a new gift is checked again.

const sealing = mailSealing(Buffer.alloc(32, 7));
const WEB = 'http://localhost:3000';
const MIN = 60_000;
const tokenOf = (giftId) => `token-for-${giftId}-padded-to-twenty`;
const pageOf = (giftId) => `${WEB}/give/pay/${giftId}`;

/** The partner by hand. Asked twice with one key it answers one payment, as the real one does. */
function partner({ name = 'mock', slow = 20 } = {}) {
  const calls = [];
  const byKey = new Map();
  const sessions = new Map();
  const made = {
    name,
    calls,
    sessions,
    fail: null,
    checkoutScriptUrl: '/script.js',
    async initializeCollectCheckout(input) {
      calls.push(input);
      await new Promise((resolve) => setTimeout(resolve, slow));
      const error = made.fail;
      made.fail = null;
      if (error && !error.taken) throw error;
      if (!byKey.has(input.idempotencyKey)) {
        const reference = `platform:cs_${byKey.size + 1}`;
        byKey.set(input.idempotencyKey, reference);
        sessions.set(reference, {
          ...(input.ui === 'embedded'
            ? { ui: 'embedded', clientSecret: `secret_${randomUUID()}` }
            : {
                ui: 'hosted',
                checkoutUrl: `https://partner.test/${reference}`,
              }),
          open: true,
          expiresAt: new Date(Date.now() + 30 * MIN),
        });
      }
      if (error) throw error;
      const providerReference = byKey.get(input.idempotencyKey);
      const { clientSecret, checkoutUrl, expiresAt } =
        sessions.get(providerReference);
      return {
        providerReference,
        checkoutUrl: checkoutUrl ?? null,
        ...(clientSecret ? { clientSecret } : {}),
        expiresAt,
      };
    },
    async readCheckoutSession(reference) {
      const session = sessions.get(reference);
      if (!session) throw new Error('no such checkout');
      return session;
    },
    async verifyTransaction() {
      return {
        status: 'pending',
        amountMinor: 0n,
        currency: 'NGN',
        feeMinor: 0n,
      };
    },
  };
  return made;
}

test('paying a gift on TipMe’s own page', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  const setUp = async ({ route = 'collect', ...options } = {}) => {
    await database.fresh();
    const ownerId = await seedUser(database.pool);
    const org = await seedOrganisation(database.pool, {
      ownerId,
      route,
      ...options,
    });
    await seedOrganisationBank(database.pool, org.organisationId);
    const [{ slug }] = await q(
      `SELECT slug FROM giving_organisations WHERE id = $1`,
      [org.organisationId],
    );
    const bank = partner();
    return { org: { ...org, ownerId, slug }, bank, both: wired(bank) };
  };
  const wired = (bank) => {
    const collect = collectGiftCollection(bank);
    const direct = {
      name: 'mock',
      start: async (input) => ({
        providerReference: `mock_gift_${input.giftId}`,
        checkoutUrl: `/mock-checkout/mock_gift_${input.giftId}`,
        expiresAt: new Date(),
      }),
      verify: async () => ({ status: 'pending' }),
    };
    return { direct, collect };
  };
  const give = (both, org, extra = {}) =>
    startGift(db, both, sealing, {
      organisation: org.slug,
      category: 'offering',
      amountMinor: '500000',
      totalMinor: extra.amountMinor ?? '500000',
      shareContact: false,
      source: 'link',
      idempotencyKey: randomUUID(),
      collectOn: true,
      ownPage: true,
      urls: { webOrigin: WEB },
      receiptTokenOf: tokenOf,
      ...extra,
    });
  const open = (both, giftId, ui = 'embedded', extra = {}) =>
    openGiftPayment(db, both, {
      giftId,
      ui,
      ownPage: true,
      held: false,
      collectOn: true,
      webOrigin: WEB,
      ...extra,
    });
  const rowOf = async (giftId) =>
    (await q(`SELECT * FROM giving_gifts WHERE id = $1`, [giftId]))[0];
  const refused = (promise, code) =>
    assert.rejects(promise, (error) => {
      assert.equal(error.code, code);
      return true;
    });

  await t.test(
    'on: making a gift opens nothing and answers our page; asked, it opens once',
    async () => {
      const { org, bank, both } = await setUp();
      const key = randomUUID();
      const started = await give(both, org, { idempotencyKey: key });
      assert.equal(started.checkoutUrl, pageOf(started.giftId));
      assert.deepEqual(bank.calls, []);
      assert.equal((await rowOf(started.giftId)).provider_reference, null);

      const opened = await open(both, started.giftId);
      assert.equal(opened.ui, 'embedded');
      assert.match(opened.clientSecret, /^secret_/);
      assert.ok(Date.parse(opened.expiresAt) > Date.now());
      assert.deepEqual(bank.calls, [
        {
          attemptId: started.giftId,
          amountMinor: 500000n,
          currency: 'NGN',
          successUrl: `${WEB}/gift/${started.giftId}`,
          cancelUrl: `${WEB}/gift/${started.giftId}`,
          idempotencyKey: `tipme-gift-${started.giftId}`,
          paymentMethods: bank.calls[0].paymentMethods,
          ui: 'embedded',
        },
      ]);
      assert.ok(bank.calls[0].paymentMethods.includes('bank_transfer'));
      const row = await rowOf(started.giftId);
      assert.equal(row.provider_reference, 'platform:cs_1');
      // Nowhere in the database is what lets a browser pay it.
      assert.equal(JSON.stringify(row).includes(opened.clientSecret), false);

      // Again, for either page, and with the switch off since: the one payment.
      for (const [ui, ownPage] of [
        ['embedded', true],
        ['hosted', true],
        ['embedded', false],
      ])
        assert.deepEqual(
          await open(both, started.giftId, ui, { ownPage }),
          opened,
        );
      // The same start again answers the same clean address, whatever the switch says now.
      for (const ownPage of [true, false])
        assert.deepEqual(
          await give(both, org, { idempotencyKey: key, ownPage }),
          started,
        );
      assert.equal(bank.calls.length, 1);
    },
  );

  await t.test(
    'off, or a gift paid straight to the organisation: the partner’s page, as before',
    async () => {
      const { org, bank, both } = await setUp();
      const off = await give(both, org, { ownPage: false });
      assert.equal(off.checkoutUrl, 'https://partner.test/platform:cs_1');
      assert.equal('ui' in bank.calls[0], false);
      assert.equal((await rowOf(off.giftId)).checkout_url, off.checkoutUrl);
      // Someone who writes our page's address for it still ends on the page it was opened for.
      assert.deepEqual(await open(both, off.giftId), {
        ui: 'hosted',
        checkoutUrl: off.checkoutUrl,
      });
      assert.equal(bank.calls.length, 1);

      const direct = await setUp({ route: 'direct' });
      const own = await give(direct.both, direct.org);
      assert.equal(
        own.checkoutUrl,
        `${WEB}/mock-checkout/mock_gift_${own.giftId}`,
      );
      assert.deepEqual(direct.bank.calls, []);
    },
  );

  await t.test(
    'turned off before it was opened: the partner’s page',
    async () => {
      const { org, bank, both } = await setUp();
      const { giftId } = await give(both, org);
      assert.deepEqual(
        await open(both, giftId, 'embedded', { ownPage: false }),
        {
          ui: 'hosted',
          checkoutUrl: 'https://partner.test/platform:cs_1',
        },
      );
      assert.equal(bank.calls.length, 1);
    },
  );

  await t.test(
    'two tabs at once, whichever page each asks for: one payment, one answer',
    async () => {
      for (const pair of [
        ['embedded', 'embedded'],
        ['embedded', 'hosted'],
        ['hosted', 'embedded'],
      ]) {
        const { org, bank, both } = await setUp();
        const { giftId } = await give(both, org);
        const [a, b] = await Promise.all(
          pair.map((ui) => open(both, giftId, ui)),
        );
        assert.deepEqual(a, b);
        assert.equal(bank.sessions.size, 1);
        assert.equal(bank.calls.length, 1);
      }
    },
  );

  await t.test(
    'a lost answer is asked again for the same page with the same key, even when the other is wanted',
    async () => {
      const { org, bank, both } = await setUp();
      const { giftId } = await give(both, org);
      bank.fail = Object.assign(new Error('timed out'), { taken: true });
      await assert.rejects(open(both, giftId), /timed out/);
      assert.equal((await rowOf(giftId)).provider_reference, null);
      const again = await open(both, giftId, 'hosted');
      assert.equal(again.ui, 'embedded');
      assert.equal(bank.sessions.size, 1);
      assert.deepEqual(
        bank.calls.map(({ ui, idempotencyKey }) => [ui, idempotencyKey]),
        [
          ['embedded', `tipme-gift-${giftId}`],
          ['embedded', `tipme-gift-${giftId}`],
        ],
      );
    },
  );

  await t.test(
    'a payment a webhook recorded after a lost answer is the one handed out',
    async () => {
      const { org, bank, both } = await setUp();
      const { giftId } = await give(both, org);
      bank.fail = Object.assign(new Error('timed out'), { taken: true });
      await assert.rejects(open(both, giftId));
      await q(
        `UPDATE giving_gifts SET provider_reference = 'platform:cs_1' WHERE id = $1`,
        [giftId],
      );
      assert.equal((await open(both, giftId)).ui, 'embedded');
      assert.equal(bank.calls.length, 1);
    },
  );

  await t.test(
    'everything that refuses a new gift refuses opening one, and asks the partner nothing',
    async () => {
      const cases = [
        ['LIVE_PAYMENTS_HELD', async () => ({ held: true })],
        ['GIVING_NOT_TAKING_GIFTS', async () => ({ collectOn: false })],
        [
          'GIVING_NOT_TAKING_GIFTS',
          ({ org }) =>
            q(
              `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'checking' WHERE id = $1`,
              [org.organisationId],
            ),
        ],
        [
          'GIVING_NOT_TAKING_GIFTS',
          ({ org }) =>
            q(`UPDATE users SET deleted_at = now() WHERE id = $1`, [
              org.ownerId,
            ]),
        ],
        [
          'GIVING_NOT_TAKING_GIFTS',
          async () => ({ accountCheck: async () => false }),
        ],
        [
          'GIVING_CATEGORY_NOT_FOUND',
          ({ org }) =>
            q(
              `UPDATE giving_categories SET hidden = true
                 WHERE organisation_id = $1 AND slug = 'offering'`,
              [org.organisationId],
            ),
        ],
        [
          'GIFT_NOT_PAYABLE',
          async () => ({ now: new Date(Date.now() + 31 * MIN) }),
        ],
        [
          'GIFT_NOT_PAYABLE',
          ({ giftId }) =>
            q(
              `UPDATE giving_gifts SET status = 'failed', failure = 'not_paid' WHERE id = $1`,
              [giftId],
            ),
        ],
      ];
      for (const [code, change] of cases) {
        const { org, bank, both } = await setUp();
        const { giftId } = await give(both, org);
        const extra = await change({ org, giftId });
        await refused(
          open(both, giftId, 'embedded', Array.isArray(extra) ? {} : extra),
          code,
        );
        assert.deepEqual(bank.calls, [], code);
        assert.equal((await rowOf(giftId)).provider_reference, null, code);
      }
      const { both } = await setUp();
      await refused(open(both, randomUUID()), 'GIFT_NOT_FOUND');
    },
  );

  await t.test(
    'an open payment is still handed out while payments are held or the organisation has closed',
    async () => {
      const { org, bank, both } = await setUp();
      const { giftId } = await give(both, org);
      const opened = await open(both, giftId);
      await q(
        `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'checking' WHERE id = $1`,
        [org.organisationId],
      );
      assert.deepEqual(
        await open(both, giftId, 'embedded', { held: true }),
        opened,
      );
      // Over at the partner: nothing is handed out.
      bank.sessions.set('platform:cs_1', {
        ui: 'embedded',
        clientSecret: null,
        open: false,
        expiresAt: null,
      });
      await refused(open(both, giftId), 'GIFT_NOT_PAYABLE');
    },
  );

  await t.test(
    'a gift decided while the partner was answering is not handed out, but its payment is kept',
    async () => {
      const { org } = await setUp();
      const bank = partner({ slow: 300 });
      const both = wired(bank);
      const { giftId } = await give(both, org);
      const asked = open(both, giftId);
      while (bank.calls.length === 0)
        await new Promise((resolve) => setTimeout(resolve, 5));
      await q(
        `UPDATE giving_gifts SET status = 'failed', failure = 'not_paid' WHERE id = $1`,
        [giftId],
      );
      await refused(asked, 'GIFT_NOT_PAYABLE');
      assert.equal((await rowOf(giftId)).provider_reference, 'platform:cs_1');
    },
  );

  await t.test(
    'a payment opened late has its whole half hour before the gift is “not paid”',
    async () => {
      const { org, both } = await setUp();
      const made = Date.now() - 29 * MIN;
      const { giftId } = await give(both, org, { now: new Date(made) });
      await open(both, giftId);
      const verified = {
        status: 'pending',
        amountMinor: 0n,
        currency: 'NGN',
        feeMinor: 0n,
      };
      const at = (minutes, status = 'pending') =>
        confirmGift(db, {
          giftId,
          verified: { ...verified, status },
          sealing,
          now: new Date(made + minutes * MIN),
        });
      assert.equal((await at(45)).outcome, 'still_pending');
      assert.equal((await at(45, 'not_found')).outcome, 'still_pending');
      assert.equal((await at(62)).outcome, 'failed');
      assert.equal((await rowOf(giftId)).failure, 'not_paid');
    },
  );

  await t.test(
    'a gift nobody opened is not paid after 30 minutes',
    async () => {
      const { org, bank, both } = await setUp();
      const made = Date.now() - 33 * MIN;
      const { giftId } = await give(both, org, { now: new Date(made) });
      const totals = await reconcileGifts(db, {
        collection: both.collect,
        sealing,
        now: new Date(),
        minAgeMs: 2 * MIN,
      });
      assert.equal(totals.failed, 1);
      assert.equal((await rowOf(giftId)).failure, 'not_paid');
      assert.deepEqual(bank.calls, []);
    },
  );

  await t.test(
    'what the page shows: names, amount and the ways to pay, nothing about the giver',
    async () => {
      const { org, both } = await setUp();
      const { giftId } = await give(both, org, {
        email: 'giver.example@example.com',
        note: 'A private note',
      });
      const shown = await giftPaymentView(db, giftId);
      assert.equal(shown.gift.status, 'pending');
      assert.equal(shown.gift.organisation.slug, org.slug);
      assert.equal(shown.gift.category, 'Offering');
      assert.equal(shown.gift.branch, null);
      assert.equal(shown.gift.amountMinor, '500000');
      assert.ok(shown.gift.methods.includes('bank_transfer'));
      assert.equal(shown.payment, null);
      assert.doesNotMatch(
        JSON.stringify(shown),
        /giver|private note|g•|example\.com/,
      );
      await open(both, giftId);
      assert.deepEqual((await giftPaymentView(db, giftId)).payment, {
        reference: 'platform:cs_1',
      });
      assert.equal(await giftPaymentView(db, randomUUID()), null);
    },
  );
});
