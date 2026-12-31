#!/usr/bin/env node
// Can someone abroad tip in dollars on TipMe's own page? A MANUAL check against the payment
// partner's SANDBOX only, run by the owner on their own computer. Never run by CI, an agent or a
// server. Test money only. The terminal prints PASS / LOOK / FAIL lines and never the key, a
// payment secret or a customer's details.
// How to run it and what to look at: docs/runbooks/abroad-sandbox-check.md
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import {
  SANDBOX_API,
  SCRIPT_ORIGIN,
  refusal,
  sandboxOnlyFetch,
} from './own-checkout-sandbox.mjs';

const PORT = 4791;
const HOST = `127.0.0.1:${PORT}`;
/** A $10 tip with a $1.16 card fee, as the approved screens show it. */
const CHARGE = '11.16';
/** The tip less TipMe's 5%: what a refund gives back. */
const REFUND = '9.50';
const NAIRA_OPTION = '16500.00';

/** The policy the real page ships, so a blocked load shows here first. */
const POLICY = [
  "default-src 'self'",
  `script-src 'self' ${SCRIPT_ORIGIN}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  `frame-src ${SCRIPT_ORIGIN}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Tips from abroad check</title>
<style>body{font:16px/1.5 system-ui;max-width:460px;margin:32px auto;padding:0 16px;color:#0b0b0b}
button{font:inherit;padding:12px 18px;border-radius:999px;border:1px solid #0b0b0b;background:#fff;margin:4px 4px 4px 0;cursor:pointer}
button.main{background:#7a32f9;border-color:#7a32f9;color:#fff}label{display:block;margin-top:12px;font-weight:600}
input{font:inherit;width:100%;box-sizing:border-box;padding:10px;border:1px solid #767676;border-radius:8px}
pre{background:#f4f1ec;padding:12px;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere}[hidden]{display:none}</style>
<h1>Tips from abroad check</h1><p>Test money only. A $10 tip and a $1.16 card fee.</p>
<div><button data-start="dollars">Start: dollars</button><button data-start="naira-option">Start: dollars, naira beside it</button></div>
<main id="pay" hidden><label for="email">Email</label><input id="email" type="email" autocomplete="email" value="test@example.com">
<div id="card" style="margin-top:12px"></div><div id="verification"></div>
<button class="main" id="confirm">Pay</button></main>
<div><button id="result">Check result</button><button id="rate">Ask for the rate</button><button id="exchange">Exchange $10</button><button id="refund">Refund it</button></div>
<h2>What happened</h2><pre id="log" role="log"></pre>
<script src="${SCRIPT_ORIGIN}/v1/bachs.js"></script><script src="/page.js"></script></html>`;

/** Runs in the browser. Kept as one function so it is linted; served as text at /page.js. */
/* global document, window */
function page() {
  const $ = (id) => document.getElementById(id);
  const log = (text) => {
    $('log').textContent += `${new Date().toLocaleTimeString()}  ${text}\n`;
  };
  const post = async (path, body) => {
    const response = await fetch(path, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  };
  document.addEventListener('securitypolicyviolation', (e) =>
    log(`BLOCKED by our policy: ${e.effectiveDirective} ${e.blockedURI}`),
  );
  let checkout = null;
  let boxes = [];
  async function open(clientSecret) {
    if (!window.Bachs) throw new Error('The partner’s script did not load.');
    for (const box of boxes.splice(0)) box.destroy();
    checkout = await window.Bachs().initCheckout({
      clientSecret,
      appearance: { variables: { colorPrimary: '#7a32f9' } },
    });
    $('pay').hidden = false;
    log(
      `Opened. Ways to pay: ${checkout.paymentMethods.join(', ')}. Currency: ${checkout.currency}`,
    );
    for (const type of ['processing', 'succeeded', 'failed', 'error'])
      checkout.on(type, (d) =>
        log(
          `Event: ${type}${d?.error?.message ? ` (${d.error.message})` : ''}`,
        ),
      );
    checkout.on('change', (s) => {
      if (s.verification) log(`The bank asks for: ${s.verification.type}`);
    });
    await checkout.updateCurrency('USD');
    await checkout.updatePaymentMethod('card');
    const card = checkout.create('card', { fields: 'never' });
    const verification = checkout.create('verification');
    boxes = [card, verification];
    await card.mount('#card');
    await verification.mount('#verification');
    log('The one card box is ready.');
  }
  const act = (work) => async (event) => {
    event.target.disabled = true;
    try {
      await work(event.target);
    } catch (error) {
      log(`Error: ${error.message}`);
    }
    event.target.disabled = false;
  };
  for (const button of document.querySelectorAll('[data-start]'))
    button.onclick = act(async () => {
      const made = await post('/session', { kind: button.dataset.start });
      log(`Session ${made.checkoutId}`);
      await open(made.clientSecret);
    });
  $('confirm').onclick = act(async () => {
    if (!checkout.email) await checkout.updateEmail($('email').value);
    log('Pay pressed. Waiting for the partner…');
    const result = await checkout.confirm();
    log(
      `Answer: ${result.error?.message ?? result.paymentIntent?.status ?? result.status}. Amount shown: ${checkout.amount} ${checkout.amountCurrency ?? checkout.currency}`,
    );
  });
  for (const id of ['result', 'rate', 'exchange', 'refund'])
    $(id).onclick = act(async () =>
      log(`${$(id).textContent}: ${JSON.stringify(await post(`/${id}`))}`),
    );
}

/** The partner's own words for a refusal: its message and field names, never our key. */
const reasonOf = ({ status, data }) =>
  [
    `HTTP ${status} ${data.error_code ?? ''}`.trim(),
    data.detail,
    ...(data.errors ?? []).map((e) => `${e.field}: ${e.message}`),
  ]
    .filter(Boolean)
    .join(' | ');

/** Answers `{ status, headers, body }` for one request; the server below only carries it. */
export function createHandler({ apiKey, fetchImpl, log }) {
  let checkoutId = null;
  let paidCharge = null;
  const say = (outcome, check, seen) =>
    log(`${outcome.padEnd(5)} ${check}: ${seen}`);
  const json = (status, value) => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  });

  async function partner(method, path, { key, body } = {}) {
    const response = await fetchImpl(`${SANDBOX_API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${apiKey}`,
        accept: 'application/json',
        'content-type': 'application/json',
        ...(key ? { 'idempotency-key': key } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const parsed = await response.json().catch(() => null);
    return {
      ok: response.ok,
      status: response.status,
      data: parsed?.data ?? parsed ?? {},
    };
  }

  async function start(kind) {
    const reference = randomUUID();
    const made = await partner('POST', '/v1/checkout-sessions', {
      key: `abroad-${reference}`,
      body: {
        ui_mode: 'embedded',
        pricing: {
          amount: CHARGE,
          currency: 'USD',
          ...(kind === 'naira-option'
            ? { currency_options: { NGN: NAIRA_OPTION } }
            : {}),
        },
        reference,
        // The partner refuses a localhost or private address here (seen 22 Dec 2026).
        success_url: 'https://usetipme.xyz/tip/sandbox',
        customer_creation: 'if_required',
        payment_method_types: ['USD_CARD'],
        customer_bears_fee: false,
      },
    });
    const secret = made.data.client_secret;
    say(
      secret ? 'PASS' : 'FAIL',
      `A1 a dollar price opens on our page (${kind})`,
      secret ? `HTTP ${made.status}` : reasonOf(made),
    );
    if (!secret)
      return json(502, { error: `The partner refused it: ${reasonOf(made)}` });
    checkoutId = made.data.checkout_id;
    paidCharge = null;
    return json(200, { checkoutId, clientSecret: secret });
  }

  async function balances() {
    const held = await partner('GET', '/v1/balances');
    return (
      (held.data.balances ?? [])
        .map(
          (b) =>
            `${b.currency} available ${b.available_balance}, on its way ${b.pending_balance ?? 'not said'}`,
        )
        .join('; ') || reasonOf(held)
    );
  }

  async function result() {
    if (!checkoutId) return json(400, { error: 'Start a payment first.' });
    const session = await partner(
      'GET',
      `/v1/checkout-sessions/${encodeURIComponent(checkoutId)}`,
    );
    const charge = session.data.charge?.payment_id ?? session.data.charge?.id;
    if (!charge) {
      say('LOOK', 'A2 not paid yet', session.data.status ?? reasonOf(session));
      return json(200, { status: session.data.status ?? null });
    }
    const { data } = await partner(
      'GET',
      `/v1/payments/${encodeURIComponent(charge)}`,
    );
    const paid = ['succeeded', 'paid'].includes(data.status);
    const amount = data.amount_paid ?? data.amount;
    if (paid) paidCharge = charge;
    say(
      paid && data.currency === 'USD' && amount === CHARGE ? 'PASS' : 'LOOK',
      'A2 the payment is in dollars, for the exact total',
      `${data.status} ${amount} ${data.currency} ${typeof data.payment_method === 'string' ? data.payment_method : ''}`,
    );
    say(
      data.fees ? 'PASS' : 'LOOK',
      'A3 the exact card cost',
      data.fees
        ? `${data.fees.amount} ${data.fees.currency}, paid by ${data.fee_paid_by ?? 'not said'}`
        : 'none yet: press Check result again in a minute',
    );
    say(
      'LOOK',
      'A4 where it lands',
      `settlement_currency ${data.settlement_currency ?? 'not said'}, settlement_amount ${data.settlement_amount ?? 'not said'}, exchange_rate ${data.exchange_rate ?? 'not said'}`,
    );
    say('LOOK', 'A5 our balances now', await balances());
    // Names only: the values can hold a customer's details.
    say(
      'LOOK',
      'A6 fields on the payment',
      Object.keys(data).sort().join(', '),
    );
    return json(200, {
      status: data.status,
      amount,
      currency: data.currency,
      fee: data.fees ?? null,
    });
  }

  const TEN = { from_currency: 'USD', to_currency: 'NGN', amount: '10.00' };
  const quoteTen = () =>
    partner('POST', '/v1/conversions/quotes', {
      key: `abroad-rate-${randomUUID()}`,
      body: TEN,
    });

  /** What the worker does every hour, once, for $10 of test money. */
  async function exchange() {
    const quote = await quoteTen();
    const quoteId = quote.data.quote_id;
    const made = quoteId
      ? await partner('POST', '/v1/conversions', {
          key: `abroad-exchange-${randomUUID()}`,
          body: { ...TEN, quote_id: quoteId },
        })
      : quote;
    const id = made.data.conversion_id;
    say(
      made.data.status === 'completed' ? 'PASS' : 'LOOK',
      'A9 exchange $10 into naira',
      id
        ? `${made.data.status}, ${made.data.from_amount} USD gave ${made.data.to_amount} NGN`
        : reasonOf(made),
    );
    if (!id) return json(200, { error: reasonOf(made) });
    // An answer that is lost is looked up this way, so both must name the quote.
    const one = await partner(
      'GET',
      `/v1/conversions/${encodeURIComponent(id)}`,
    );
    const list = await partner(
      'GET',
      '/v1/conversions?from_currency=USD&to_currency=NGN&limit=100&offset=0',
    );
    const listed = (list.data.items ?? []).find((c) => c.conversion_id === id);
    const named = (c) =>
      c?.conversion_id !== id
        ? 'not found'
        : c.quote_id === quoteId
          ? 'found with its quote'
          : 'found, but it names no quote';
    say(
      [one.data, listed].every((c) => named(c) === 'found with its quote')
        ? 'PASS'
        : 'LOOK',
      'A10 the exchange can be found again',
      `by its id: ${named(one.data)}; in the list: ${named(listed)}`,
    );
    say('LOOK', 'A5 our balances now', await balances());
    return json(200, { status: made.data.status, naira: made.data.to_amount });
  }

  async function rate() {
    // A quote only: nothing is exchanged unless a conversion names it.
    const quote = await quoteTen();
    const {
      exchange_rate: found,
      to_amount: gets,
      expires_at: until,
    } = quote.data;
    say(
      found ? 'PASS' : 'LOOK',
      'A7 a dollar to naira rate',
      found
        ? `${found}; $10.00 gives ${gets} NGN; good until ${until}, asked at ${new Date().toISOString()}`
        : reasonOf(quote),
    );
    return json(
      200,
      found ? { rate: found, until } : { error: reasonOf(quote) },
    );
  }

  async function refund() {
    if (!paidCharge)
      return json(400, { error: 'Pay, then press Check result first.' });
    const reference = `abroad-refund-${paidCharge}`;
    const back = await partner('POST', '/v1/refunds', {
      key: reference,
      body: {
        charge_id: paidCharge,
        amount: REFUND,
        reference,
        reason: 'Customer requested cancellation',
        idempotency_key: reference,
      },
    });
    say(
      back.data.refund_id ? 'PASS' : 'LOOK',
      'A8 refund the tip, less our fee',
      back.data.refund_id
        ? `${back.data.status} ${back.data.requested_amount ?? REFUND} ${back.data.currency ?? 'currency not said'}`
        : reasonOf(back),
    );
    return json(200, { status: back.data.status ?? reasonOf(back) });
  }

  return async ({ method, path, host, body }) => {
    if (host !== HOST) return json(403, { error: `Open it at http://${HOST}` });
    const { pathname } = new URL(path, `http://${HOST}`);
    try {
      if (method === 'POST') {
        if (pathname === '/session')
          return await start(JSON.parse(body ?? '{}').kind);
        if (pathname === '/result') return await result();
        if (pathname === '/rate') return await rate();
        if (pathname === '/exchange') return await exchange();
        if (pathname === '/refund') return await refund();
      }
    } catch (error) {
      return json(502, { error: `${error.name}: the partner did not answer` });
    }
    if (method === 'GET' && pathname === '/page.js')
      return {
        status: 200,
        headers: { 'content-type': 'text/javascript; charset=utf-8' },
        body: `(${page.toString()})();`,
      };
    if (method === 'GET' && pathname === '/')
      return {
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': POLICY,
          'cache-control': 'no-store',
        },
        body: PAGE,
      };
    return json(404, { error: 'Not found' });
  };
}

function main() {
  const why = refusal(process.env);
  if (why) {
    console.error(`abroad-sandbox: ${why}`);
    process.exit(2);
  }
  const handle = createHandler({
    apiKey: process.env.BACHS_SANDBOX_API_KEY,
    fetchImpl: sandboxOnlyFetch,
    log: (line) => console.log(line),
  });
  createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const answer = await handle({
      method: request.method,
      path: request.url,
      host: request.headers.host,
      body: body || undefined,
    });
    response.writeHead(answer.status, answer.headers).end(answer.body);
  }).listen(PORT, '127.0.0.1', () =>
    console.log(`Open http://${HOST} in your browser. Stop with Ctrl+C.`),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
