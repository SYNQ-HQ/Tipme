import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  seedPages,
  switchOffTranscript,
  WEB_ORIGIN,
} from './collect-checkout-support.mjs';
import {
  aged,
  codeOf,
  DOLLARS,
  dollarSetup,
  newDollarTip,
  openForDollars,
  RATE,
  storeSettings,
  SWITCHES,
} from './dollar-tips-support.mjs';
import { setSwitch } from './helpers.mjs';

/*
 * Tips from abroad (ADR-0018), quoting and opening: the tip stays in naira, the card is charged in
 * dollars, the rate is the payment partner's own, read when someone tips, and nothing is guessed.
 */

let database;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
before(async () => {
  database = await openTestDatabase();
});
after(async () => {
  await database.close();
});
beforeEach(() => openForDollars(database));

const CLOSED = 'DOLLAR_TIPS_CLOSED';
const count = async (table) =>
  Number((await q(`SELECT count(*) AS n FROM ${table}`))[0].n);

test('a dollar quote: naira for the creator, and what the card is charged on top', async () => {
  const { checkout, providers } = dollarSetup(database);
  const quote = await checkout.quote(DOLLARS());
  assert.equal(quote.currency, 'NGN');
  assert.equal(quote.tipMinor, '1485000');
  assert.equal(quote.payerTotalMinor, '1485000');
  assert.equal(quote.recipientNetMinor, '1410750');
  assert.equal(quote.collectedByTipMe, true);
  assert.deepEqual(quote.charge, {
    currency: 'USD',
    tipMinor: '1000',
    cardFeeMinor: '116',
    totalMinor: '1116',
  });
  assert.deepEqual(providers.calls, [
    ['readExchangeRate', { from: 'USD', to: 'NGN' }],
  ]);
  const [stored] = await q(
    `SELECT c.*, r.rate_minor AS reading, r.used, r.provider, r.environment
       FROM tip_dollar_charges c JOIN dollar_rate_readings r ON r.id = c.reading_id
      WHERE c.quote_id = $1`,
    [quote.quoteId],
  );
  assert.equal(stored.rate_minor, String(RATE));
  assert.equal(stored.reading, String(RATE));
  assert.deepEqual(
    [stored.used, stored.provider, stored.environment],
    [true, 'bachs', 'sandbox'],
  );
});

test('the cushion comes off the rate; the creator’s own naira minimum does not refuse', async () => {
  await storeSettings(database, { cushionBps: 100 });
  await q(
    `UPDATE profiles SET plan = 'pro', min_tip_minor = 5000000,
            tip_presets_minor = '{5000000}' WHERE handle_lower = 'tobi'`,
  );
  const { checkout } = dollarSetup(database);
  // ₦1,485.00 less 1% is ₦1,470.15: $5 is ₦7,350.75, so ₦7,350.
  const quote = await checkout.quote(DOLLARS('500'));
  assert.equal(quote.tipMinor, '735000');
});

test('closed: each switch, no settings, a direct page, and an app or live copy', async () => {
  const { checkout, providers } = dollarSetup(database);
  for (const key of ['own_checkout', 'public_redesign', 'dollar_tips']) {
    await setSwitch(database.pool, key, false);
    assert.equal(await codeOf(() => checkout.quote(DOLLARS())), CLOSED, key);
    await setSwitch(database.pool, key, true);
  }
  assert.equal(
    await codeOf(() => checkout.quote(DOLLARS('1000', 'ada'))),
    CLOSED,
  );
  assert.equal(
    await codeOf(() =>
      checkout.quote(DOLLARS(), {
        app: {
          appId: randomUUID(),
          grantId: randomUUID(),
          asked: null,
          feesOn: false,
        },
      }),
    ),
    CLOSED,
  );
  const live = dollarSetup(database, {
    config: {
      PAYMENT_PROVIDER: 'bachs-live',
      PAYMENTS_LIVE_ENABLED: true,
      LIVE_CHECKOUT_HANDLES: '*',
    },
  });
  assert.equal(await codeOf(() => live.checkout.quote(DOLLARS())), CLOSED);
  // Nothing was asked of the partner, and nothing was written.
  assert.deepEqual(providers.calls, []);
  assert.deepEqual(live.providers.calls, []);
  assert.equal(await count('tip_quotes'), 0);
  assert.equal(
    await codeOf(() => checkout.quote(DOLLARS('499'))),
    'AMOUNT_OUT_OF_RANGE',
  );
  assert.equal(
    await codeOf(() => checkout.quote(DOLLARS('999999999999'))),
    'AMOUNT_OUT_OF_RANGE',
  );
  assert.equal(
    await codeOf(() => checkout.quote(DOLLARS('1000', 'nobody'))),
    'PROFILE_NOT_FOUND',
  );
});

test('no settings stored: closed, and the partner is not asked', async () => {
  await seedPages(database);
  for (const key of SWITCHES) await setSwitch(database.pool, key, true);
  assert.equal(await count('dollar_tip_settings'), 0);
  const { checkout, providers } = dollarSetup(database);
  assert.equal(await codeOf(() => checkout.quote(DOLLARS())), CLOSED);
  assert.deepEqual(providers.calls, []);
});

test('a reading under five minutes old is used again; an older one never is', async () => {
  const { checkout, state } = dollarSetup(database);
  await checkout.quote(DOLLARS());
  state.rate = RATE + 1000n;
  assert.equal((await checkout.quote(DOLLARS())).tipMinor, '1485000');
  assert.equal(state.asked, 1);
  await agedReadings('4 minutes 50 seconds');
  await checkout.quote(DOLLARS());
  assert.equal(state.asked, 1);
  await agedReadings('20 seconds');
  // ₦1,495.00 now.
  assert.equal((await checkout.quote(DOLLARS())).tipMinor, '1495000');
  assert.equal(state.asked, 2);
  // It can't be read: the last good one is six minutes old, and is not used instead.
  await agedReadings('6 minutes');
  state.rate = new Error('no answer');
  assert.equal(await codeOf(() => checkout.quote(DOLLARS())), CLOSED);
  assert.equal(await count('dollar_rate_readings'), 2);
});

const agedReadings = (by) =>
  aged(database, 'dollar_rate_readings', 'read_at', by);

test('many quotes at once ask the partner once', async () => {
  const { checkout, state } = dollarSetup(database);
  state.rate = () =>
    new Promise((resolve) => setTimeout(() => resolve(RATE), 100));
  const quotes = await Promise.all(
    Array.from({ length: 25 }, () => checkout.quote(DOLLARS())),
  );
  assert.equal(state.asked, 1);
  assert.equal(await count('dollar_rate_readings'), 1);
  assert.deepEqual([...new Set(quotes.map((x) => x.tipMinor))], ['1485000']);
  // The next one, after a failure, asks again.
  await agedReadings('6 minutes');
  state.rate = new Error('no answer');
  assert.deepEqual(
    await Promise.all(
      [1, 2, 3].map(() => codeOf(() => checkout.quote(DOLLARS()))),
    ),
    [CLOSED, CLOSED, CLOSED],
  );
  state.rate = RATE;
  await checkout.quote(DOLLARS());
});

test('a slow answer: the quote refuses after five seconds, holding no database connection', async () => {
  const { checkout, state } = dollarSetup(database);
  let asked;
  const reached = new Promise((resolve) => (asked = resolve));
  state.rate = () => {
    asked();
    return new Promise((resolve) => {
      setTimeout(() => resolve(RATE), 8000).unref();
    });
  };
  const from = Date.now();
  const answer = codeOf(() => checkout.quote(DOLLARS()));
  assert.equal(
    await Promise.race([reached.then(() => 'asked'), answer]),
    'asked',
  );
  const [{ n }] = await q(
    `SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND state = 'idle in transaction'`,
  );
  assert.equal(n, 0);
  assert.equal(await answer, CLOSED);
  const took = Date.now() - from;
  assert.ok(took >= 4900 && took < 6500, `took ${took} ms`);
  assert.equal(await count('tip_quotes'), 0);
});

test('a jump of more than 10% closes dollar tips and raises one issue, until staff accept it', async () => {
  const { checkout, state } = dollarSetup(database);
  await checkout.quote(DOLLARS());
  const step = async (rate, by = '6 minutes') => {
    await agedReadings(by);
    state.rate = rate;
    return codeOf(() => checkout.quote(DOLLARS()));
  };
  // Exactly 10% is not a jump; a kobo more is, either way.
  assert.equal(await step(163_350n), 'none');
  assert.equal(await step(179_686n), CLOSED);
  const asked = state.asked;
  assert.equal(await codeOf(() => checkout.quote(DOLLARS())), CLOSED);
  assert.equal(state.asked, asked, 'a jump just read is not asked again');
  assert.equal(await step(147_014n), CLOSED);
  const open = () =>
    q(
      `SELECT summary, severity FROM issues WHERE kind = 'dollar_rate_jump' AND status = 'open'`,
    );
  const [issue, more] = await open();
  assert.equal(more, undefined);
  assert.equal(issue.severity, 'money');
  assert.match(issue.summary, /₦1,633\.50.*₦1,796\.86/);
  assert.equal(await count('tip_quotes'), 2);
  // Staff store the settings again: the rate now is compared with nothing from before.
  // A second later, so a database clock slightly behind this machine's doesn't put it before.
  await agedReadings('1 second');
  await storeSettings(database);
  assert.equal(await codeOf(() => checkout.quote(DOLLARS())), 'none');
  assert.equal((await open()).length, 0);
  const [{ rate_minor: used }] = await q(
    `SELECT rate_minor FROM dollar_rate_readings WHERE used ORDER BY created_at DESC LIMIT 1`,
  );
  assert.equal(used, '147014');
});

test('settings just stored count at once, though this copy’s clock is a minute behind', async (t) => {
  const { checkout } = dollarSetup(database);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() - 60_000 });
  await storeSettings(database, { minMinor: '1001' });
  assert.equal(
    await codeOf(() => checkout.quote(DOLLARS('1000'))),
    'AMOUNT_OUT_OF_RANGE',
  );
});

test('a day after the last good rate there is nothing to compare with', async () => {
  const { checkout, state } = dollarSetup(database);
  await checkout.quote(DOLLARS());
  await agedReadings('24 hours 1 minute');
  state.rate = 300_000n;
  assert.equal((await checkout.quote(DOLLARS())).tipMinor, '3000000');
});

test('paying opens our own page’s card box in dollars, once, and never the partner’s page', async () => {
  const { checkout, providers, again } = dollarSetup(database);
  const tip = await newDollarTip(checkout);
  assert.equal(tip.checkoutUrl, `${WEB_ORIGIN}/pay/${tip.tipId}`);
  providers.calls.length = 0;
  assert.equal(
    await codeOf(() => checkout.openPayment(tip.tipId, 'hosted')),
    'PAYMENT_START_REJECTED',
  );
  assert.deepEqual(providers.calls, []);
  // Two tabs, on two copies of the API.
  const answers = await Promise.allSettled([
    checkout.openPayment(tip.tipId, 'embedded'),
    again().bachs.openPayment(tip.tipId, 'embedded'),
  ]);
  assert.ok(answers.some((a) => a.status === 'fulfilled'));
  const opened = await checkout.openPayment(tip.tipId, 'embedded');
  assert.equal(opened.ui, 'embedded');
  const [attempt] = await q(`SELECT id FROM payment_attempts`);
  const starts = providers.calls.filter(([name]) => /initialize/.test(name));
  assert.deepEqual(starts, [
    [
      'bachs.initializeCollectCheckout',
      {
        attemptId: attempt.id,
        amountMinor: 1116n,
        currency: 'USD',
        successUrl: `${WEB_ORIGIN}/tip/${tip.tipId}`,
        cancelUrl: `${WEB_ORIGIN}/tip/${tip.tipId}`,
        idempotencyKey: `tipme-checkout-${attempt.id}`,
        paymentMethods: ['international_card'],
        ui: 'embedded',
      },
    ],
  ]);
  // Even a hosted ask now gets the payment that is open.
  assert.equal(
    (await checkout.openPayment(tip.tipId, 'hosted')).ui,
    'embedded',
  );
});

test('the rate or settings moving after the quote changes nothing', async () => {
  const { checkout, state, providers } = dollarSetup(database);
  const quote = await checkout.quote(DOLLARS());
  await agedReadings('6 minutes');
  state.rate = 150_000n;
  await storeSettings(database, {
    cardRateBps: 900,
    cushionBps: 500,
    minMinor: '2000',
  });
  await checkout.quote(DOLLARS('2000'));
  const tip = await checkout.createIntent(
    { quoteId: quote.quoteId },
    randomUUID(),
  );
  await checkout.openPayment(tip.tipId, 'embedded');
  const [, start] = providers.calls.find(([name]) => /initialize/.test(name));
  assert.equal(start.amountMinor, 1116n);
  const [row] = await q(
    `SELECT gross_minor, currency FROM tips WHERE id = $1`,
    [tip.tipId],
  );
  assert.deepEqual([row.gross_minor, row.currency], ['1485000', 'NGN']);
});

test('closed after the quote: no new tip; one already made can still be paid', async () => {
  const { checkout } = dollarSetup(database);
  const made = await newDollarTip(checkout);
  const quote = await checkout.quote(DOLLARS());
  for (const key of ['dollar_tips', 'own_checkout'])
    await setSwitch(database.pool, key, false);
  assert.equal(
    await codeOf(() =>
      checkout.createIntent({ quoteId: quote.quoteId }, randomUUID()),
    ),
    CLOSED,
  );
  const again = await made.again();
  assert.equal(again.tipId, made.tipId);
  assert.equal(again.checkoutUrl, made.checkoutUrl);
  assert.equal(
    (await checkout.openPayment(made.tipId, 'embedded')).ui,
    'embedded',
  );
});

test('a dollar quote is never paid as a tip made at a business', async () => {
  await setSwitch(database.pool, 'business', true);
  const { checkout } = dollarSetup(database);
  const quote = await checkout.quote(DOLLARS());
  assert.equal(
    await codeOf(() =>
      checkout.createIntent(
        { quoteId: quote.quoteId, businessMemberId: randomUUID() },
        randomUUID(),
      ),
    ),
    CLOSED,
  );
  assert.equal(await count('tips'), 0);
});

test('the pay page says what the card is charged', async () => {
  const { checkout } = dollarSetup(database);
  const tip = await newDollarTip(checkout);
  const view = await checkout.payment(tip.tipId);
  assert.deepEqual(view.charge, {
    currency: 'USD',
    tipMinor: '1000',
    cardFeeMinor: '116',
    totalMinor: '1116',
  });
  assert.equal(view.currency, 'NGN');
  assert.equal(view.amountMinor, '1485000');
  assert.deepEqual(view.methods, ['card']);
  assert.equal('refundFeeMinor' in view, false);
});

test('naira tips are exactly as before, with dollar tips off or open', async () => {
  const off = await switchOffTranscript(database);
  const open = await switchOffTranscript(database, {
    afterSeed: async () => {
      await setSwitch(database.pool, 'dollar_tips', true);
      await storeSettings(database);
    },
  });
  assert.deepEqual(open, off);
  const { checkout, state } = dollarSetup(database);
  const quote = await checkout.quote({
    handle: 'tobi',
    amountMinor: '200000',
    currency: 'NGN',
  });
  assert.equal('charge' in quote, false);
  assert.equal(state.asked, 0);
});
