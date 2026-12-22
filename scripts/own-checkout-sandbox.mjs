#!/usr/bin/env node
// Can people pay on TipMe's own page? A MANUAL check of the payment partner's embedded payment
// fields, against its SANDBOX only, run by the owner on their own computer. Never run by CI, an
// agent or a server. Test money only. It opens a small page on this machine; the terminal prints
// PASS / FAIL / LOOK lines and never the key or a payment secret.
// How to run it and what to look at: docs/runbooks/own-checkout-sandbox-check.md
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const SANDBOX_API = 'https://sandbox-api.bachs.io';
export const SCRIPT_ORIGIN = 'https://sandbox-checkout.bachs.io';
const PORT = 4790;
const HOST = `127.0.0.1:${PORT}`;
const AMOUNT = '2000.00';
const TIPME_SHARE = '100.00';

/** Why this machine or key may not run it, or null. */
export function refusal(env) {
  if (
    env.NODE_ENV === 'production' ||
    env.RELEASE_KIND === 'live' ||
    env.PAYMENT_PROVIDER === 'bachs-live' ||
    env.PAYMENTS_LIVE_ENABLED === 'true'
  )
    return 'this looks like a live setup: run it only on your own computer.';
  const key = env.BACHS_SANDBOX_API_KEY ?? '';
  if (!key) return 'BACHS_SANDBOX_API_KEY is not set in .env.';
  if (!/^sk_sandbox_\S+$/.test(key))
    return 'BACHS_SANDBOX_API_KEY must be an sk_sandbox_ key.';
  return null;
}

/** Every request goes to the sandbox, or not at all. */
export async function sandboxOnlyFetch(url, init = {}) {
  if (new URL(url).origin !== SANDBOX_API)
    throw new Error(`refused: ${new URL(url).origin} is not the sandbox`);
  return fetch(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
}

/** The policy the real page would ship, so a blocked load shows here first. */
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
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Own checkout check</title>
<style>body{font:16px/1.5 system-ui;max-width:460px;margin:32px auto;padding:0 16px;color:#0b0b0b}
button{font:inherit;padding:12px 18px;border-radius:999px;border:1px solid #0b0b0b;background:#fff;margin:4px 4px 4px 0;cursor:pointer}
button.main{background:#7a32f9;border-color:#7a32f9;color:#fff}label{display:block;margin-top:12px;font-weight:600}
input{font:inherit;width:100%;box-sizing:border-box;padding:10px;border:1px solid #767676;border-radius:8px}
.row{display:flex;gap:12px}.row>div{flex:1}pre{background:#f4f1ec;padding:12px;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere}
[hidden]{display:none}</style>
<h1>Own checkout check</h1><p>Test money only. A tip of 2,000 naira.</p>
<div><button data-start="collect">Start: TipMe collects</button><button data-start="direct">Start: creator collects</button><button data-start="plain">Start: partner’s example</button></div>
<main id="pay" hidden>
<label for="email">Email</label><input id="email" type="email" autocomplete="email">
<p id="paid" hidden>This payment is paid. Press a Start button above for a new one.</p>
<div><button data-method="card">Card</button><button data-method="bank_transfer">Bank transfer</button></div>
<div id="card" hidden><div id="number"></div>
<div class="row"><div><div id="expiry"></div></div><div><div id="cvc"></div></div></div></div>
<div id="verification"></div><pre id="transfer" hidden></pre>
<button class="main" id="confirm">Pay</button><button id="cancel">Cancel this attempt</button><button id="result">Check result</button>
</main><h2>What happened</h2><pre id="log" role="log"></pre>
<script src="${SCRIPT_ORIGIN}/v1/bachs.js"></script><script src="/page.js"></script></html>`;

/** Runs in the browser. Kept as one function so it is linted; served as text at /page.js. */
/* global document, window, sessionStorage */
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

  const transfer = (info) => {
    if (info?.type !== 'bank_transfer') return;
    $('transfer').hidden = false;
    $('transfer').textContent = [
      `Bank: ${info.bank}`,
      `Account number: ${info.accountNumber}`,
      `Account name: ${info.accountName}`,
      `Amount: ${info.amount} ${info.currency}`,
      `Until: ${info.expiresAt}`,
    ].join('\n');
  };
  /** A paid payment takes nothing more: only Check result is left, and a reload does not reopen it. */
  const paid = (yes) => {
    for (const it of document.querySelectorAll(
      '[data-method], #confirm, #cancel',
    ))
      it.hidden = yes;
    $('paid').hidden = !yes;
    if (yes) sessionStorage.removeItem('secret');
  };
  async function open(clientSecret) {
    if (!window.Bachs) throw new Error('The partner’s script did not load.');
    const opened = await window.Bachs().initCheckout({
      clientSecret,
      appearance: { variables: { colorPrimary: '#7a32f9' } },
    });
    for (const box of boxes.splice(0)) box.destroy();
    checkout = opened;
    paid(false);
    $('card').hidden = true;
    $('transfer').hidden = true;
    $('pay').hidden = false;
    log(`Opened. Ways to pay: ${checkout.paymentMethods.join(', ')}`);
    for (const type of ['processing', 'succeeded', 'failed', 'error'])
      checkout.on(type, (d) => {
        log(
          `Event: ${type}${d?.error?.message ? ` (${d.error.message})` : ''}`,
        );
        if (type !== 'succeeded' || checkout !== opened) return;
        $('card').hidden = true;
        paid(true);
        log('Paid. For another test, press a Start button.');
      });
    checkout.on('change', (s) => {
      if (s.verification) log(`The bank asks for: ${s.verification.type}`);
      transfer(s.instructions);
    });
    boxes = [checkout.create('verification')];
    await boxes[0].mount('#verification');
    transfer(checkout.instructions);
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
      sessionStorage.setItem('secret', made.clientSecret);
      sessionStorage.setItem(
        'payment',
        JSON.stringify({ id: made.checkoutId, kind: button.dataset.start }),
      );
      log(`Session ${made.checkoutId}`);
      await open(made.clientSecret);
    });
  for (const button of document.querySelectorAll('[data-method]'))
    button.onclick = act(async () => {
      const card = button.dataset.method === 'card';
      for (const box of boxes.splice(1)) box.destroy();
      await checkout.updateCurrency('NGN');
      await checkout.updatePaymentMethod(button.dataset.method);
      $('card').hidden = !card;
      if (card)
        for (const [type, id] of [
          ['cardNumber', 'number'],
          ['cardExpiry', 'expiry'],
          ['cardCvc', 'cvc'],
        ]) {
          const box = checkout.create(type);
          boxes.push(box);
          await box.mount(`#${id}`);
        }
      log(`Paying by ${button.textContent}`);
    });
  $('confirm').onclick = act(async () => {
    if (!checkout.email) await checkout.updateEmail($('email').value);
    log('Pay pressed. Waiting for the partner…');
    const from = Date.now();
    // The partner itself waits about 4 seconds here for its price, then refuses.
    const result = await checkout.confirm();
    log(
      `Took ${((Date.now() - from) / 1000).toFixed(1)} s. Method: ${checkout.method}. Price from the partner: ${checkout.quoteExpiresAt ? 'yes' : 'NONE'}`,
    );
    log(
      `Answer: ${result.error?.message ?? result.paymentIntent?.status ?? result.status}`,
    );
    transfer(result.instructions ?? checkout.instructions);
  });
  $('cancel').onclick = act(async () =>
    log(`Cancelled: ${await checkout.cancelPayment()}`),
  );
  $('result').onclick = act(async () =>
    log(
      `The partner says: ${JSON.stringify(await post('/result', JSON.parse(sessionStorage.getItem('payment') ?? '{}')))}`,
    ),
  );
  const kept =
    sessionStorage.getItem('payment') && sessionStorage.getItem('secret');
  if (kept) {
    log('Reopening the payment you started before this reload.');
    open(kept).catch((error) => {
      sessionStorage.removeItem('secret');
      log(`Could not reopen it: ${error.message}`);
    });
  }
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

const without =
  (...names) =>
  (body) =>
    Object.fromEntries(
      Object.entries(body).filter(([name]) => !names.includes(name)),
    );
/** What our request has that the partner's embedded example does not, one at a time. */
const SUSPECTS = [
  ['without customer_creation', without('customer_creation')],
  ['without customer_bears_fee', without('customer_bears_fee')],
  ['without either', without('customer_creation', 'customer_bears_fee')],
];

/** Answers `{ status, headers, body }` for one request; the server below only carries it. */
export function createHandler({ apiKey, account, fetchImpl, log }) {
  let last = null;
  const say = (outcome, check, seen) =>
    log(`${outcome.padEnd(5)} ${check}: ${seen}`);
  const json = (status, value) => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  });

  async function partner(method, path, { as, key, body } = {}) {
    const response = await fetchImpl(`${SANDBOX_API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${apiKey}`,
        accept: 'application/json',
        'content-type': 'application/json',
        ...(as ? { 'X-Account-Id': as } : {}),
        ...(key ? { 'idempotency-key': key } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const parsed = await response.json().catch(() => null);
    return { status: response.status, data: parsed?.data ?? parsed ?? {} };
  }

  async function start(kind) {
    const direct = kind === 'direct';
    if (direct && !account)
      return json(400, {
        error: 'Start the script with --account=acct_… to check this one.',
      });
    const as = direct ? account : undefined;
    const plain = kind === 'plain';
    const name = direct
      ? 'creator collects'
      : plain
        ? 'partner’s own example'
        : 'TipMe collects';
    let reference;
    let body;
    const create = (key) =>
      partner('POST', '/v1/checkout-sessions', { as, key, body });
    /** A fresh request each time: a refused reference or key is never sent again. */
    const attempt = (change) => {
      reference = randomUUID();
      body = change({
        ui_mode: 'embedded',
        pricing: { amount: AMOUNT, currency: 'NGN' },
        reference,
        // The partner refuses a localhost or private address here (seen 22 Dec 2026).
        success_url: 'https://usetipme.xyz/tip/sandbox',
        // "plain" sends only what the partner's own example sends.
        ...(plain
          ? { customer: { email: 'test@example.com', name: 'Test Person' } }
          : { customer_creation: 'if_required' }),
        payment_method_types: ['NGN_CARD', 'NGN_BANK_TRANSFER'],
        ...(direct
          ? { platform_fee: TIPME_SHARE }
          : plain
            ? {}
            : { customer_bears_fee: false }),
      });
      return create(`own-checkout-${reference}`);
    };
    let made = await attempt((full) => full);
    const refused = made.data.client_secret ? null : reasonOf(made);
    if (refused && made.status === 400) {
      say('LOOK', `E1 refused as sent, ${name}`, refused);
      for (const [label, change] of SUSPECTS) {
        made = await attempt(change);
        if (made.data.client_secret) {
          say('LOOK', 'E1 cause', `accepted ${label}`);
          break;
        }
        say('LOOK', `E1 still refused ${label}`, reasonOf(made));
      }
    }
    const secret = made.data.client_secret;
    say(
      secret && made.data.checkout_url === null ? 'PASS' : 'FAIL',
      `E1 embedded payment, ${name}`,
      secret
        ? `HTTP ${made.status} ${made.data.status} ${made.data.checkout_id}`
        : reasonOf(made),
    );
    if (!secret)
      return json(502, { error: `The partner refused it: ${refused}` });
    const again = await create(`own-checkout-${reference}`);
    say(
      again.data.client_secret === secret ? 'PASS' : 'FAIL',
      'E2 asking again with the same key returns the same payment',
      `HTTP ${again.status}`,
    );
    const second = await create(`own-checkout-${reference}-hosted`);
    say(
      second.status >= 400 ? 'PASS' : 'LOOK',
      'E3 a second payment for the same tip is refused',
      reasonOf(second),
    );
    last = { id: made.data.checkout_id, as };
    return json(200, { checkoutId: last.id, clientSecret: secret });
  }

  /** The page names its payment, so a restart of this script does not lose it. */
  async function result({ id, kind } = {}) {
    if (!last && /^[\w-]+$/.test(id ?? ''))
      last = { id, as: kind === 'direct' ? account : undefined };
    if (!last) return json(400, { error: 'Start a payment first.' });
    const { status, data } = await partner(
      'GET',
      `/v1/checkout-sessions/${encodeURIComponent(last.id)}`,
      { as: last.as },
    );
    // A read says "succeeded" (seen 22 Dec 2026); the partner's webhook says "paid".
    const paid = ['succeeded', 'paid'].includes(data.payment_status);
    say(
      paid ? 'PASS' : 'LOOK',
      'E4 the partner’s own record says paid',
      `HTTP ${status} ${data.status ?? ''} ${data.payment_status ?? ''}`,
    );
    say(
      'LOOK',
      'E5 reading a payment returns its secret again',
      data.client_secret ? 'yes' : 'no: TipMe must keep it for reloads',
    );
    return json(200, {
      status: data.status ?? null,
      paymentStatus: data.payment_status ?? null,
      amount: data.amount ?? null,
      currency: data.currency ?? null,
    });
  }

  return async ({ method, path, host, body }) => {
    if (host !== HOST) return json(403, { error: 'Open it at http://' + HOST });
    const { pathname } = new URL(path, `http://${HOST}`);
    try {
      if (method === 'POST' && pathname === '/session')
        return await start(JSON.parse(body ?? '{}').kind);
      if (method === 'POST' && pathname === '/result')
        return await result(JSON.parse(body ?? '{}'));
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
    console.error(`own-checkout-sandbox: ${why}`);
    process.exit(2);
  }
  const account = process.argv
    .find((value) => value.startsWith('--account='))
    ?.slice('--account='.length);
  if (account && !/^acct_\w+$/.test(account)) {
    console.error('own-checkout-sandbox: --account must look like acct_…');
    process.exit(2);
  }
  const handle = createHandler({
    apiKey: process.env.BACHS_SANDBOX_API_KEY,
    account,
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
