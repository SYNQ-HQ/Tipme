import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  apiCheckoutPage,
  claimApiCheckout,
  createApiCheckout,
  createApiKey,
  createQuote,
  DEMO_PROFILES,
  findApiCheckout,
  findApiKeyByHash,
  hashApiKey,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { setSwitch, startStack, WEB } from './helpers.mjs';

// TipMe's hosted page for public API live checkouts (step 3): Pay makes the quote and the intent
// through today's checkout service, from the supporter's own request, on the mock provider. The
// checkout reads paid or failed from the tip. No payment partner is called.

const [ADA] = DEMO_PROFILES;
const RETURN = 'https://shop.example.com/done?from=tipme';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

let database;
let stack;
let make;
let keyUuid;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_QUOTES_PER_MIN: '1000',
      RATE_LIMIT_INTENTS_PER_MIN: '1000',
    },
  });
  const { key } = await createApiKey(database.db, {
    userId: ADA.userId,
    name: 'Shop',
    mode: 'live',
    kind: 'secret',
    scopes: ['checkouts:write'],
    returnUrls: [RETURN],
  });
  keyUuid = (await findApiKeyByHash(database.db, hashApiKey(key))).uuid;
  const page = await apiCheckoutPage(database.db, ADA.userId, 'ada');
  make = (now = new Date()) =>
    createApiCheckout(database.db, {
      userId: ADA.userId,
      keyUuid,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: 'Bola',
      message: 'A private note',
      returnUrl: RETURN,
      metadata: { order: 'A-1' },
      now,
    });
});
after(async () => {
  await stack.stop();
  await database.close();
});
beforeEach(async () => {
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'live_payments', true);
  await database.pool.query('UPDATE api_keys SET paused_until = NULL');
});

const read = (id) =>
  fetch(`${stack.api}/v1/hosted-checkouts/${id}`, {
    headers: { origin: WEB },
  });
const pay = (id, words) =>
  fetch(`${stack.api}/v1/hosted-checkouts/${id}/pay`, {
    method: 'POST',
    headers: words
      ? { origin: WEB, 'content-type': 'application/json' }
      : { origin: WEB },
    ...(words ? { body: JSON.stringify(words) } : {}),
  });
/** The name and message on a tip, as stored. */
async function wordsOf(tipId) {
  const [row] = (
    await database.pool.query(
      `SELECT t.payer_display_label AS name, m.body AS message
         FROM tips t LEFT JOIN tip_messages m ON m.tip_id = t.id WHERE t.id = $1`,
      [tipId],
    )
  ).rows;
  return row;
}
const pretend = (checkoutUrl, outcome) =>
  fetch(
    `${stack.api}/v1/mock-provider/checkout/${checkoutUrl.split('/mock-checkout/')[1]}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome }),
    },
  );
const receipt = (tipId, token) =>
  fetch(`${stack.api}/v1/tips/${tipId}/status`, {
    headers: { authorization: `Bearer ${token}` },
  });
async function statusOf(publicId, wanted) {
  for (let i = 0; i < 50; i++) {
    const record = await findApiCheckout(database.db, publicId);
    if (record.status === wanted) return record;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return findApiCheckout(database.db, publicId);
}

test('closed while developer_api is off; unknown ids are 404', async () => {
  const checkout = await make();
  await setSwitch(database.pool, 'developer_api', false);
  assert.equal((await read(checkout.publicId)).status, 404);
  assert.equal((await pay(checkout.publicId)).status, 404);
  await setSwitch(database.pool, 'developer_api', true);
  assert.equal((await read('chk_000000000000000000000000')).status, 404);
  assert.equal((await read('nonsense')).status, 404);
  assert.equal((await pay('chk_000000000000000000000000')).status, 404);
});

test('the view shows the tip and the words to edit, never metadata or an internal id', async () => {
  const checkout = await make();
  const response = await read(checkout.publicId);
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.doesNotMatch(text, UUID);
  assert.doesNotMatch(text, /A-1/);
  assert.deepEqual(JSON.parse(text).data, {
    status: 'pending',
    amountMinor: '500000',
    currency: 'NGN',
    recipientDisplayName: ADA.displayName,
    // Who the tip is for, as the public page shows them (board C1). Not a business page.
    recipientHandle: 'ada',
    recipientAvatarPath: ADA.avatarPath,
    recipientVerifiedBusiness: false,
    supporterName: 'Bola',
    // Owner, 20 Dec 2026: the name and message the site sent, pre-filled for the supporter to
    // change or remove before Pay (board C1).
    message: 'A private note',
    // A key's checkout: the page names the return URL's host on its sharing line, not an app.
    appName: null,
    viaApp: false,
    returnUrl: null,
    returnHost: 'shop.example.com',
    expiresAt: checkout.expiresAt.toISOString(),
    // The receipt's tip id only once paid (board C5).
    tipId: null,
  });
});

test('Pay makes the tip with the words the supporter left: changed, or removed', async () => {
  const changed = await make();
  const one = await pay(changed.publicId, {
    supporterName: '  Tobi  ',
    message: ' Thanks for the stream ',
  });
  assert.equal(one.status, 201, await one.clone().text());
  assert.deepEqual(await wordsOf((await one.json()).data.tipId), {
    name: 'Tobi',
    message: 'Thanks for the stream',
  });

  const removed = await make();
  const two = await pay(removed.publicId, { supporterName: '', message: '  ' });
  assert.equal(two.status, 201, await two.clone().text());
  assert.deepEqual(await wordsOf((await two.json()).data.tipId), {
    name: null,
    message: null,
  });

  // A page that sends no words (an older page): the checkout's own, as before.
  const asSent = await make();
  const three = await pay(asSent.publicId, {});
  assert.deepEqual(await wordsOf((await three.json()).data.tipId), {
    name: 'Bola',
    message: 'A private note',
  });
});

test('words past the tip page’s limits are refused, and nothing is claimed', async () => {
  const checkout = await make();
  for (const words of [
    { supporterName: 'x'.repeat(61) },
    { message: 'x'.repeat(281) },
    { message: 'ok', amountMinor: '1' },
  ]) {
    const refused = await pay(checkout.publicId, words);
    assert.equal(refused.status, 400, JSON.stringify(words));
    assert.equal((await refused.json()).error.code, 'VALIDATION_FAILED');
  }
  const record = await findApiCheckout(database.db, checkout.publicId);
  assert.equal(record.status, 'pending');
  assert.equal(record.quoteId, null);
});

test('once Pay made the tip, a later press keeps its words and the view shows them', async () => {
  const checkout = await make();
  const first = await (
    await pay(checkout.publicId, { supporterName: 'Tobi', message: 'First' })
  ).json();
  // Back in the tab, with other words typed somewhere: the same tip and the same payment page.
  const again = await pay(checkout.publicId, {
    supporterName: 'Someone else',
    message: 'Second',
  });
  assert.equal(again.status, 201, await again.clone().text());
  const second = await again.json();
  assert.equal(second.data.tipId, first.data.tipId);
  assert.equal(second.data.checkoutUrl, first.data.checkoutUrl);
  assert.deepEqual(await wordsOf(first.data.tipId), {
    name: 'Tobi',
    message: 'First',
  });
  const paying = (await (await read(checkout.publicId)).json()).data;
  assert.equal(paying.status, 'paying');
  // Ruling m-A: no name on the view once Pay is pressed; the page keeps the supporter's own.
  assert.equal(paying.supporterName, null);
  // Review C-1: the view has no auth (the id is the key, and the site holds it), so the message
  // the supporter typed is never on it once Pay is pressed: messages reach apps only with
  // tips.messages:read.
  assert.equal(paying.message, null);
  assert.doesNotMatch(JSON.stringify(paying), /First|private note/);
  // Once decided, neither the name nor the message is on the page (boards C4, C5, C8 show none).
  assert.ok((await pretend(first.data.checkoutUrl, 'succeed')).ok);
  await statusOf(checkout.publicId, 'paid');
  const paid = (await (await read(checkout.publicId)).json()).data;
  assert.equal(paid.message, null);
  assert.equal(paid.supporterName, null);
});

test('once Pay is pressed, an unauthenticated read carries no supporter name at all', async () => {
  // Ruling m-A (coordinator, 20 Dec 2026): the view has no auth, so after Pay it never carries a
  // name, neither the one typed nor the site's own pre-fill. The page draws C2's line from its state.
  for (const body of [undefined, { supporterName: 'Kemi A.', message: 'Hi' }]) {
    const checkout = await make();
    const pressed = await pay(checkout.publicId, body);
    assert.equal(pressed.status, 201, await pressed.clone().text());
    const paying = (await (await read(checkout.publicId)).json()).data;
    assert.equal(paying.status, 'paying');
    assert.equal(paying.supporterName, null);
    assert.equal(paying.message, null);
    assert.doesNotMatch(JSON.stringify(paying), /Bola|Kemi|private note|"Hi"/);
  }
});

test('two presses at once with different words make one tip, with one press’s words', async () => {
  const checkout = await make();
  const [a, b] = await Promise.all([
    pay(checkout.publicId, { supporterName: 'Tobi', message: 'From A' }),
    pay(checkout.publicId, { supporterName: 'Kemi', message: 'From B' }),
  ]);
  const answers = [await a.json(), await b.json()];
  assert.deepEqual([a.status, b.status], [201, 201], JSON.stringify(answers));
  assert.equal(answers[0].data.tipId, answers[1].data.tipId);
  const words = await wordsOf(answers[0].data.tipId);
  assert.ok(
    (words.name === 'Tobi' && words.message === 'From A') ||
      (words.name === 'Kemi' && words.message === 'From B'),
    JSON.stringify(words),
  );
});

test('while developer_api is off, a bad body or a bad id is a 404, not a validation answer', async () => {
  const checkout = await make();
  await setSwitch(database.pool, 'developer_api', false);
  try {
    const closed = await pay(checkout.publicId, { amountMinor: '1' });
    assert.equal(closed.status, 404);
  } finally {
    await setSwitch(database.pool, 'developer_api', true);
  }
  assert.equal((await pay('nonsense', { amountMinor: '1' })).status, 404);
});

test('a hidden page’s photo is never on the view', async () => {
  const checkout = await make();
  await database.pool.query(
    `UPDATE profiles SET visibility = 'hidden' WHERE id = $1`,
    [ADA.id],
  );
  try {
    const { data } = await (await read(checkout.publicId)).json();
    assert.equal(data.recipientAvatarPath, null);
  } finally {
    await database.pool.query(
      `UPDATE profiles SET visibility = 'public' WHERE id = $1`,
      [ADA.id],
    );
  }
});

test('Pay makes the quote and intent through today’s flow; paid comes from the partner’s signed event', async () => {
  const checkout = await make();
  const before = Number(
    (await database.pool.query('SELECT count(*)::int AS n FROM tips')).rows[0]
      .n,
  );
  const response = await pay(checkout.publicId);
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.match(data.tipId, UUID);
  assert.ok(data.statusToken.length > 20);
  assert.match(data.checkoutUrl, /^http:\/\/localhost:3000\/mock-checkout\//);
  const [tip] = (
    await database.pool.query(
      `SELECT t.profile_id, t.gross_minor, t.payer_display_label, m.body
         FROM tips t LEFT JOIN tip_messages m ON m.tip_id = t.id WHERE t.id = $1`,
      [data.tipId],
    )
  ).rows;
  assert.equal(tip.profile_id, ADA.id);
  assert.equal(tip.gross_minor, '500000');
  assert.equal(tip.payer_display_label, 'Bola');
  assert.equal(tip.body, 'A private note');
  assert.equal(
    Number(
      (await database.pool.query('SELECT count(*)::int AS n FROM tips')).rows[0]
        .n,
    ),
    before + 1,
  );
  assert.equal(
    (await findApiCheckout(database.db, checkout.publicId)).status,
    'paying',
  );
  assert.equal(
    (await (await read(checkout.publicId)).json()).data.status,
    'paying',
  );
  // Pressed again (back button, second tab): the same tip and the same payment page.
  const again = await (await pay(checkout.publicId)).json();
  assert.equal(again.data.tipId, data.tipId);
  assert.equal(again.data.checkoutUrl, data.checkoutUrl);
  // The redirect proves nothing: still paying until the partner's signed event.
  assert.equal((await receipt(data.tipId, data.statusToken)).status, 200);
  const waiting = (await (await receipt(data.tipId, data.statusToken)).json())
    .data;
  assert.equal(waiting.returnUrl, undefined);
  // The receipt names the site from the start: a link back will appear (board C8).
  assert.equal(waiting.returnHost, 'shop.example.com');
  assert.equal((await (await read(checkout.publicId)).json()).data.tipId, null);
  assert.ok((await pretend(data.checkoutUrl, 'succeed')).ok);
  const paid = await statusOf(checkout.publicId, 'paid');
  assert.equal(paid.status, 'paid');
  assert.match(paid.tipPublicId, /^tip_[0-9A-Za-z]{24}$/);
  // The receipt links back to the developer's site with the checkout's id.
  const view = (await (await receipt(data.tipId, data.statusToken)).json())
    .data;
  const back = new URL(view.returnUrl);
  assert.equal(back.origin + back.pathname, 'https://shop.example.com/done');
  assert.equal(back.searchParams.get('from'), 'tipme');
  assert.equal(back.searchParams.get('checkout_id'), checkout.publicId);
  const hosted = (await (await read(checkout.publicId)).json()).data;
  assert.equal(hosted.status, 'paid');
  assert.equal(hosted.returnUrl, view.returnUrl);
  assert.equal(view.returnHost, 'shop.example.com');
  // Paid: the receipt's tip id, so the tab that paid can open it. Never its token.
  assert.equal(hosted.tipId, data.tipId);
  assert.doesNotMatch(JSON.stringify(hosted), new RegExp(data.statusToken));
});

test('two presses at once make one tip', async () => {
  const checkout = await make();
  const [a, b] = await Promise.all([
    pay(checkout.publicId),
    pay(checkout.publicId),
  ]);
  const answers = [await a.json(), await b.json()];
  assert.deepEqual([a.status, b.status], [201, 201], JSON.stringify(answers));
  assert.equal(answers[0].data.tipId, answers[1].data.tipId);
  const intents = await database.pool.query(
    `SELECT count(*)::int AS n FROM payment_intents i
       JOIN api_checkouts c ON c.quote_id = i.quote_id WHERE c.public_id = $1`,
    [checkout.publicId],
  );
  assert.equal(intents.rows[0].n, 1);
});

test('a declined payment reads failed', async () => {
  const checkout = await make();
  const { data } = await (await pay(checkout.publicId)).json();
  await pretend(data.checkoutUrl, 'decline');
  assert.equal((await statusOf(checkout.publicId, 'failed')).status, 'failed');
});

test('the live payments hold closes Pay; after it lifts, Pay works', async () => {
  const checkout = await make();
  await setSwitch(database.pool, 'live_payments', false);
  const held = await pay(checkout.publicId);
  assert.equal(held.status, 409);
  assert.equal((await held.json()).error.code, 'TIPPING_NOT_OPEN');
  assert.equal(
    (await findApiCheckout(database.db, checkout.publicId)).status,
    'pending',
  );
  await setSwitch(database.pool, 'live_payments', true);
  assert.equal((await pay(checkout.publicId)).status, 201);
});

test('a claim whose quote expired before its intent is released and paid with a fresh quote', async () => {
  const checkout = await make();
  const stale = await createQuote(database.db, {
    handle: 'ada',
    tipMinor: 500_000n,
    currency: 'NGN',
  });
  await claimApiCheckout(
    database.db,
    checkout.publicId,
    stale.quoteId,
    new Date(),
  );
  await database.pool.query(
    `UPDATE tip_quotes SET expires_at = now() - interval '1 second' WHERE id = $1`,
    [stale.quoteId],
  );
  const response = await pay(checkout.publicId);
  assert.equal(response.status, 201, await response.clone().text());
  const record = await findApiCheckout(database.db, checkout.publicId);
  assert.equal(record.status, 'paying');
  assert.notEqual(record.quoteId, stale.quoteId);
});

test('an expired checkout, or one of a paused key, can’t be paid', async () => {
  const old = await make(new Date(Date.now() - 3_700_000));
  const refused = await pay(old.publicId);
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error.code, 'TIP_NOT_PAYABLE');
  const view = (await (await read(old.publicId)).json()).data;
  assert.equal(view.status, 'expired');
  assert.match(view.returnUrl, /checkout_id=chk_/);

  const fresh = await make();
  await database.pool.query(
    `UPDATE api_keys SET paused_until = now() + interval '1 hour' WHERE id = $1`,
    [keyUuid],
  );
  const paused = await pay(fresh.publicId);
  assert.equal(paused.status, 409);
  assert.equal((await paused.json()).error.code, 'TIPPING_NOT_OPEN');
  assert.equal(
    (await findApiCheckout(database.db, fresh.publicId)).status,
    'pending',
  );
});
