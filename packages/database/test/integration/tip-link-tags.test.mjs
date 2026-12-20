import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  createPaymentIntent,
  createQuote,
  exportMyTipsCsv,
  myTipDetail,
  listApiTips,
  markAttemptInitiated,
  publicLiveTip,
  recordProviderEvent,
  tipLinkTagsOf,
} from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

// A tip link's source tag (public API step 7, plan Task 5): kept beside the tip in the intent's own
// transaction, shown to the page owner in Tips, the CSV and the public API's tip.

async function paidTip(db, { tag, key = randomUUID() } = {}) {
  const quote = await createQuote(db, {
    handle: 'ada',
    tipMinor: 500000n,
    currency: 'NGN',
  });
  const intent = await createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: key,
    ...(tag === undefined ? {} : { tag }),
  });
  const reference = `mock_pay_${randomUUID()}`;
  await markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'mock',
    providerReference: reference,
  });
  await recordProviderEvent(db, {
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference: reference,
    amountMinor: 500000n,
    currency: 'NGN',
    providerFeeMinor: 7500n,
    signatureVerified: true,
    payload: {},
  });
  return { ...intent, quoteId: quote.quoteId, key };
}

test('a tip keeps its link tag; a malformed one is dropped and the tip goes through', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  await database.fresh();
  const tagged = await paidTip(db, { tag: 'menu' });
  const bad = await paidTip(db, { tag: 'Menu page!' });
  const none = await paidTip(db);
  const tags = await tipLinkTagsOf(db, [tagged.tipId, bad.tipId, none.tipId]);
  assert.deepEqual([...tags], [[tagged.tipId, 'menu']]);
  // The database refuses a tag that breaks the rule, whoever writes it.
  await assert.rejects(
    database.pool.query(
      `INSERT INTO tip_link_tags (tip_id, tag) VALUES ($1, 'Bad Tag')`,
      [none.tipId],
    ),
  );
});

test('a replay keeps the first tip’s tag, once', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  await database.fresh();
  const quote = await createQuote(db, {
    handle: 'ada',
    tipMinor: 500000n,
    currency: 'NGN',
  });
  const key = randomUUID();
  const first = await createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: key,
    tag: 'menu',
  });
  // The tag is not in the request fingerprint: the same request with another tag replays.
  const again = await createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: key,
    tag: 'blog',
  });
  assert.equal(again.tipId, first.tipId);
  const { rows } = await database.pool.query(
    `SELECT tag FROM tip_link_tags WHERE tip_id = $1`,
    [first.tipId],
  );
  assert.deepEqual(rows, [{ tag: 'menu' }]);
});

test('the owner sees the tag in Tips, the CSV and the public API tip', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  await database.fresh();
  const tagged = await paidTip(db, { tag: 'table-4' });
  await paidTip(db);

  const detail = await myTipDetail(db, ADA, tagged.tipId);
  assert.equal(detail.linkTag, 'table-4');

  const { csv } = await exportMyTipsCsv(db, ADA);
  const [header, newest, older] = csv.split('\r\n');
  assert.ok(header.endsWith(',Note,Source tag'), header);
  assert.ok(newest.endsWith(','), newest);
  assert.ok(older.endsWith(',table-4'), older);

  const page = await listApiTips(db, DEMO_PROFILES[0].userId, {
    limit: 10,
    withMessage: false,
  });
  const shown = page.items.map((tip) => publicLiveTip(tip, false));
  assert.deepEqual(
    shown.map((tip) => tip.tag),
    [null, 'table-4'],
  );
});
