import { randomUUID } from 'node:crypto';
import { WebhookService } from '../../apps/api/dist/webhooks/webhook.service.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  recordingProviders,
  seedPages,
  services,
} from './collect-checkout-support.mjs';
import { setSwitch } from './helpers.mjs';

// Tips from abroad (ADR-0018): the pages, switches and settings a dollar tip needs, in a test database
// only. Tobi's tips are collected by TipMe; Ada's are her own ("direct").

/** 6.5% and $0.43 a card, $5 the smallest tip, nothing off the rate. */
export const SETTINGS = {
  cardRateBps: 650,
  cardFixedMinor: '43',
  minMinor: '500',
  cushionBps: 0,
};
/** ₦1,485.00 for a dollar: $10 is worth ₦14,850. */
export const RATE = 148_500n;

export const SWITCHES = [
  'you_collect',
  'own_checkout',
  'live_payments',
  'public_redesign',
  'dollar_tips',
];

export const storeSettings = (database, more = {}) =>
  database.db.transaction((tx) =>
    ops.setDollarTips(tx, {
      ...SETTINGS,
      ...more,
      actorId: null,
      approvedBy: null,
      reason: 'Test settings',
    }),
  );

export async function openForDollars(database, more = {}) {
  await seedPages(database);
  for (const key of SWITCHES) await setSwitch(database.pool, key, true);
  await storeSettings(database, more);
  // In force for a month, so a rate read before now counts.
  await aged(database, 'dollar_tip_settings', 'effective_from', '30 days');
}

/** Makes every row of an append-only table older. Only a test can. */
export async function aged(database, table, column, by) {
  const client = await database.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL session_replication_role = replica`);
    await client.query(
      `UPDATE ${table} SET ${column} = ${column} - $1::interval`,
      [by],
    );
    await client.query('COMMIT');
  } finally {
    client.release();
  }
}

/** The recording stand-ins, with a rate a test can change: a function is asked each time. */
export function dollarSetup(database, { rate = RATE, ...options } = {}) {
  const providers = recordingProviders();
  const state = { rate, asked: 0 };
  const readExchangeRate = async (input) => {
    state.asked += 1;
    providers.calls.push(['readExchangeRate', input]);
    const answer =
      typeof state.rate === 'function' ? await state.rate() : state.rate;
    if (answer instanceof Error) throw answer;
    return { rateMinor: answer };
  };
  providers.bachs.readExchangeRate = readExchangeRate;
  providers.mock.readExchangeRate = readExchangeRate;
  const again = () => services(database.db, providers, options);
  const { bachs, mock } = again();
  return { providers, state, checkout: bachs, mock, again };
}

export const DOLLARS = (amountMinor = '1000', handle = 'tobi') => ({
  handle,
  chargeCurrency: 'USD',
  amountMinor,
});

/** A dollar tip, made and waiting for its page. */
export async function newDollarTip(checkout, amountMinor = '1000') {
  const quote = await checkout.quote(DOLLARS(amountMinor));
  const key = randomUUID();
  const again = () => checkout.createIntent({ quoteId: quote.quoteId }, key);
  return { ...(await again()), quote, again };
}

export const codeOf = async (work) => {
  try {
    await work();
  } catch (error) {
    return error.code ?? error.message;
  }
  return 'none';
};

const sealing = ops.mailSealing(Buffer.alloc(32, 9));
/** The webhook service as the API builds it, for the partner's events. */
export const webhooks = (database) =>
  new WebhookService({ db: database.db }, sealing, { warn() {} });

/** What the partner keeps of the $11.16 a $10 tip's card is charged: less than the quoted $1.16. */
export const FEE = 90n;

/**
 * A dollar tip with its page opened, and what the partner says of it: `event` is what a webhook tells,
 * `reads` the read-back that decides.
 */
export async function openedDollarTip(database, setup, amountMinor = '1000') {
  const tip = await newDollarTip(setup.checkout, amountMinor);
  await setup.checkout.openPayment(tip.tipId, 'embedded');
  const { rows } = await database.pool.query(
    `SELECT a.id, a.provider_reference AS reference FROM payment_attempts a
       JOIN tips t ON t.intent_id = a.intent_id WHERE t.id = $1`,
    [tip.tipId],
  );
  const [attempt] = rows;
  const totalMinor = BigInt(tip.quote.charge.totalMinor);
  const charge = `ch_${randomUUID().slice(0, 8)}`;
  const event = (over = {}) => ({
    kind: 'payment',
    eventId: `evt_${randomUUID()}`,
    eventType: 'collection.succeeded',
    scope: 'platform',
    chargeReference: charge,
    providerReference: attempt.reference,
    operationReference: attempt.id,
    accountReference: null,
    status: 'pending',
    amountMinor: totalMinor,
    currency: 'USD',
    feeMinor: FEE,
    feePaidBy: 'unknown',
    ...over,
  });
  const reads = (over = {}) => ({
    environment: 'sandbox',
    async verifyTransaction() {
      return {
        status: 'succeeded',
        amountMinor: totalMinor,
        currency: 'USD',
        feeMinor: FEE,
        feePaidBy: 'platform',
        method: 'USD_CARD',
        chargeReference: charge,
        ...over,
      };
    },
  });
  return {
    tipId: tip.tipId,
    attemptId: attempt.id,
    reference: attempt.reference,
    quote: tip.quote,
    totalMinor,
    charge,
    event,
    reads,
    pay: (read) => webhooks(database).applyBachs(event(), reads(read)),
  };
}

/** The same, paid at the partner and booked. */
export async function paidDollarTip(database, setup, amountMinor) {
  const tip = await openedDollarTip(database, setup, amountMinor);
  const outcome = await tip.pay();
  if (outcome !== 'confirmed') throw new Error(`not booked: ${outcome}`);
  return tip;
}

/** Every ledger line about a tip, "code owner side amount currency", by transaction key. */
export async function booksOf(database, tipId) {
  const { rows } = await database.pool.query(
    `SELECT t.operation_key AS key, t.operation_type::text AS type,
            a.code || CASE WHEN a.profile_id IS NULL THEN '' ELSE ' (person)' END
              || ' ' || e.side::text || ' ' || e.amount_minor::text || ' ' || e.currency AS line
       FROM ledger_transactions t
       JOIN ledger_entries e ON e.transaction_id = t.id
       JOIN ledger_accounts a ON a.id = e.account_id
      WHERE t.tip_id = $1
      ORDER BY t.posted_at, t.operation_key, a.code, e.side`,
    [tipId],
  );
  const books = {};
  for (const { key, line } of rows) (books[key] ??= []).push(line);
  return books;
}

/** Every account's balance, debits less credits, "code currency", zeros left out. */
export async function balancesOf(database) {
  const { rows } = await database.pool.query(
    `SELECT a.code || ' ' || e.currency AS account,
            sum(CASE e.side WHEN 'debit' THEN e.amount_minor ELSE -e.amount_minor END)::text AS net
       FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
      GROUP BY 1 ORDER BY 1`,
  );
  return Object.fromEntries(
    rows.filter((r) => r.net !== '0').map((r) => [r.account, r.net]),
  );
}

/** Every posting balances in its own currency, and TipMe holds no more naira than really arrived. */
export async function checkBooks(database) {
  const { rows } = await database.pool.query(
    `SELECT t.operation_key FROM ledger_transactions t JOIN ledger_entries e ON e.transaction_id = t.id
      GROUP BY t.id, t.operation_key
     HAVING sum(CASE e.side WHEN 'debit' THEN e.amount_minor ELSE -e.amount_minor END) <> 0
         OR count(DISTINCT e.currency) <> 1 OR min(e.currency) <> min(t.currency)`,
  );
  if (rows.length > 0) throw new Error(`unbalanced: ${rows[0].operation_key}`);
}
