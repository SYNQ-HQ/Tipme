#!/usr/bin/env node
// Moving a person from "Account collects" to "You collect" (spec 2026-12-09, §4.3 and Appendix A):
// a MANUAL, opt-in check, run by the owner, of what the payment partner's SANDBOX does with direct
// accounts when they are used the You collect way. Never run by CI or `pnpm test` (this is not a
// test file; scripts/move-to-collect-sandbox.test.mjs drives it against a fake partner).
//
// Test money only. Every request goes to https://sandbox-api.bachs.io with an `sk_sandbox_` key,
// through one guarded fetch (no redirects, a timeout on each), or not at all. It refuses a
// production-looking environment and NODE_TLS_REJECT_UNAUTHORIZED=0. It never prints the key, an
// email, a name or a bank account number.
//
//   pnpm sandbox:move-check              the real run (builds @tipme/payments first)
//   pnpm sandbox:move-check --dry-run    prints every request it would send, sends none (also builds)
//
// Options: --wait-minutes=N (how long it waits for the four checkouts to be paid, default 20, max
// 60) and --out-dir=<dir> (where the JSON result goes; default: the tipme-notes folder beside the
// repository). Full steps and what to send back: docs/runbooks/move-to-collect-sandbox-check.md.
//
// What it does, with TipMe's own adapter code (packages/payments) wherever TipMe has a method:
//   Q1-today  an account made as today: createRecipientAccount (merchant card collection +
//             PAYOUT_CONFIGURATION), holdLocalCurrency, setManualPayouts. Two direct checkouts
//             (initializePayment, with TipMe's share) for the owner to pay with a test card. Then
//             reads the account (capabilities, configurations, requirements) and its balances; if
//             `transfers` is not active, asks for it (requestPayoutCapabilities: POST
//             /v1/accounts/{id}) and reads again; then sends a You collect transfer from TipMe's
//             balance (sendCollectTransfer) and reads the balances again.
//   Q1-old    an account made as TipMe made direct accounts before a292901b (1 Nov 2026) asked for
//             recipient at creation (ddd3f566's body: merchant only), through the adapter's own
//             client. The same two payments; then what the payout setup (ensurePayoutSetup) does for
//             such an account:
//             payoutCapability, requestPayoutCapabilities only if that reads missing, setManualPayouts;
//             then the same transfer. A new payout_destination (or name) due, restricting payouts only,
//             is expected there (the sandbox account has no bank) and is reported, not failed.
//   Q2        not testable: the sandbox documents no way to open or lose a dispute (see Q2_DOCS).
//   Q3a       not testable: the bank-name check does not run in the sandbox (see Q3A_DOCS).
//   Q3b       the partner's documented sandbox test bank added twice to today's account
//             (addPayoutDestination, two different idempotency keys): the same destination id, or new?
//   Q5        a receive-only person account as You collect makes one (createReceiveOnlyPersonAccount,
//             then the same payout setup): does it owe anything beyond the name and a payout destination?
//   Q7        the same test bank as that person account's fields.payout_destination (POST
//             /v1/accounts/{id}) while Q1-today already has it: accepted or refused, with the code.
//   Q6b       inside Q1-old, before its capabilities are asked for: a ₦50 sweep back to TipMe
//             (collectToPlatform, as the account, destination "self") while `transfers` is not active.
//   Q6        after Q1-old's transfer: the same sweep of its available balance less a ₦100 buffer;
//             the account's balances before and after, and TipMe's change.
//   Q8        GET /v1/accounts/{id}/closure-check on Q1-old after the sweep: a read only (never DELETE).
// Verdicts: FAIL only for a documented refusal or a wrong result (a capability switched off, new
// due-now fields, balances moving other than by the transfer). Anything that stops a check without
// an answer (no response, a timeout, 401, 429, 5xx, TipMe's own sandbox balance) is INCOMPLETE.
// Nothing is deleted: the docs give no sandbox clean-up for accounts, and destinations are harmless.
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SANDBOX_ORIGIN = 'https://sandbox-api.bachs.io';
const NAME = 'move-to-collect-sandbox';
const TAG = 'tipme-move-check';
const USER_AGENT = 'TipMe/1.0 (+https://usetipme.xyz)';
const DRY_RUN_KEY = 'sk_sandbox_dry_run_placeholder';

// Test money: two ₦1,000 tips per account, TipMe's ₦50 share on each (5%), and ₦50 sent back.
const TIP_MINOR = 100_000n;
const TIPME_SHARE_MINOR = 5_000n;
const TRANSFER_MINOR = 5_000n;
const PAYMENTS_PER_ACCOUNT = 2;
// What the two payments should leave in the account's available balance: the tips less TipMe's
// share, with the processing fee on TipMe (`responsibilities.fees.collector: platform`).
const EXPECTED_CREDIT_MINOR =
  BigInt(PAYMENTS_PER_ACCOUNT) * (TIP_MINOR - TIPME_SHARE_MINOR);
const POLL_MS = 10_000;
const SETTLE_MS = 3_000;
const DEFAULT_WAIT_MINUTES = 20;
const REQUEST_TIMEOUT_MS = 15_000;
const RETURN_URL = 'https://usetipme.xyz/tip/sandbox';
/**
 * Each account's contact email: one per run and per account, with no `+` alias and on no TipMe
 * domain, which the partner refuses with `email_not_persons_own` ("It has a `+` alias, or it is your
 * email, a teammate's, or on your company domain": /connect/accounts). example.com is reserved for
 * examples (RFC 2606), so it reaches nobody. Never printed (PRIVATE_FIELD).
 */
const contactEmail = (runId, which) => `${runId}-${which}@example.com`;
/** Why a refused create is INCOMPLETE: it refuses the check's own test data, not the question. */
const SETUP_REFUSED =
  'a refusal of the check’s own setup (its test email or other fields it chose), not an answer: see the runbook';
// https://docs.bachs.io/connect/testing.md, sandbox withdrawals: `bank_transfer` completed is
// `bank_code: "999"`, `account_number: "0001112223"`. Public test values, still never printed.
const TEST_BANK = { bankCode: '999', accountNumber: '0001112223' };

/** The two account shapes Q1 checks. */
const SHAPES = [
  {
    key: 'today',
    id: 'Q1-today',
    title:
      'an account made as today (merchant + recipient at creation) takes payments, then a platform → account transfer',
  },
  {
    key: 'old',
    id: 'Q1-old',
    title:
      'an old direct account (merchant-only, capabilities added later) takes payments, then a platform → account transfer',
  },
];

/** The partner's own words that make Q2 unanswerable in the sandbox (read 9 Dec 2026). */
export const Q2_DOCS = [
  'https://docs.bachs.io/integrate/sandbox.md "Test payment outcomes": test cards for declined, insufficient funds, expired card and processing error only ("Any other card number succeeds."), and for refunds "send `simulated_outcome` as `success` or `failed`". No dispute or chargeback outcome.',
  'https://docs.bachs.io/connect/disputes.md: the API lists, reads and answers disputes; it has no create endpoint, so a dispute cannot be opened or lost on purpose.',
  'https://docs.bachs.io/connect/balances.md: "A transfer or withdrawal above `available_balance` is rejected rather than creating a debt." "A lost dispute is the one exception to the floor."',
  'https://docs.bachs.io/connect/refunds.md: "A refund the debited party cannot fund is refused, not queued or partially applied." So a refund cannot drive an account negative either.',
];
/** The partner's own words that make Q3a unanswerable in the sandbox. */
export const Q3A_DOCS = [
  'https://docs.bachs.io/connect/requirements.md, the payout_destination shape: "The check does not run in the sandbox."',
  'https://docs.bachs.io/connect/testing.md: "In sandbox, any name is accepted."',
];
/** What the sandbox cannot show even when Q1 passes (https://docs.bachs.io/connect/testing.md). */
const SANDBOX_LIMITS = [
  'review timing: "Sandbox grants capabilities at once, so you never see an account wait for review."',
  'requirements: "Sandbox grants do not exercise the complete live requirements and review flow."',
  'settlement: a sandbox charge "reaches `available_balance` straight away"; live money waits in `pending_balance`, so the live pending and reserve buckets are not exercised.',
];

const PRODUCTION_HINTS = [
  ['NODE_ENV', (v) => v === 'production'],
  ['RELEASE_KIND', (v) => v === 'live' || v === 'production'],
  ['PAYMENT_PROVIDER', (v) => v === 'bachs-live'],
  ['PAYMENTS_LIVE_ENABLED', (v) => v === 'true'],
];

/** The run's settings from argv and env, or why it must not run. Sends nothing. */
export function checkEnvironment(argv, env) {
  const arg = (name) =>
    argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const dryRun = argv.includes('--dry-run');
  if (!dryRun && !argv.includes('--sandbox'))
    return {
      refused:
        'opt-in only: pass --sandbox (test money, sandbox only) or --dry-run (no network).',
    };
  const hint = PRODUCTION_HINTS.find(([name, looksLive]) =>
    looksLive(env[name] ?? ''),
  );
  if (hint)
    return {
      refused: `refused: ${hint[0]} says this is production. Run it only on a local machine with the sandbox key.`,
    };
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    return {
      refused:
        'refused: NODE_TLS_REJECT_UNAUTHORIZED=0 turns off certificate checks. Unset it and run again.',
    };
  const configured = env.BACHS_SANDBOX_API_KEY ?? '';
  const key = dryRun && configured === '' ? DRY_RUN_KEY : configured;
  if (!key.startsWith('sk_sandbox_') || /\s/.test(key))
    return {
      refused:
        'BACHS_SANDBOX_API_KEY must be set to a one-line sk_sandbox_ key (it is read from .env).',
    };
  const waitText = arg('wait-minutes');
  const waitMinutes =
    waitText === undefined ? DEFAULT_WAIT_MINUTES : Number(waitText);
  if (!Number.isInteger(waitMinutes) || waitMinutes < 1 || waitMinutes > 60)
    return { refused: '--wait-minutes must be a whole number from 1 to 60.' };
  return { dryRun, key, waitMinutes, outDir: arg('out-dir') };
}

/**
 * Every request goes to the sandbox origin, or not at all; never follows a redirect, and always has
 * a timeout, whatever the caller asked for. DELETE is refused outright: this check deletes nothing.
 */
export function sandboxOnlyFetch(fetchImpl, timeoutMs = REQUEST_TIMEOUT_MS) {
  return (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== SANDBOX_ORIGIN)
      return Promise.reject(
        new Error(`refused: ${url.origin} is not the sandbox`),
      );
    const method = String(
      init.method ?? (input instanceof Request ? input.method : 'GET'),
    ).toUpperCase();
    if (method === 'DELETE')
      return Promise.reject(
        new Error('refused: DELETE is refused; this check deletes nothing'),
      );
    const timeout = AbortSignal.timeout(timeoutMs);
    return fetchImpl(url, {
      ...init,
      redirect: 'error',
      signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    });
  };
}

const headerOf = (headers, name) => {
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const found = Object.keys(headers).find(
    (k) => k.toLowerCase() === name.toLowerCase(),
  );
  return found ? headers[found] : undefined;
};

/**
 * A write the adapter sends without a key (holdLocalCurrency's POST) gets one, tagged with the run,
 * so every write in this check can be replayed safely. The adapter's own keys are left alone.
 */
function withWriteKeys(fetchImpl, runId) {
  let count = 0;
  return (url, init = {}) => {
    if (
      (init.method ?? 'GET') === 'GET' ||
      headerOf(init.headers, 'Idempotency-Key')
    )
      return fetchImpl(url, init);
    count += 1;
    const headers =
      init.headers instanceof Headers
        ? Object.fromEntries(init.headers)
        : { ...(init.headers ?? {}) };
    headers['Idempotency-Key'] = `${runId}.write.${count}`;
    return fetchImpl(url, { ...init, headers });
  };
}

/** Remembers each request's HTTP status, so a refusal can be reported with its status. */
function observed(fetchImpl, seen) {
  return async (url, init = {}) => {
    const response = await fetchImpl(url, init);
    seen.set(
      `${init.method ?? 'GET'} ${new URL(String(url)).pathname}`,
      response.status,
    );
    return response;
  };
}

const PRIVATE_FIELD =
  /^(contact_email|email|account_number|account_name|first_name|last_name|phone_number|name)$/;
/** A copy with personal fields blanked, for printing a request body. */
function redacted(value) {
  if (Array.isArray(value)) return value.map(redacted);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      PRIVATE_FIELD.test(k) ? '[redacted]' : redacted(v),
    ]),
  );
}

/**
 * --dry-run's transport: prints each request (never the Authorization header) and answers with a
 * canned sandbox-shaped reply so the whole sequence can be shown. Nothing leaves the machine.
 */
function dryRunTransport(print) {
  const accounts = new Map();
  const received = new Map();
  const paid = new Set();
  let n = 0;
  const reply = (status, body) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const capability = (status) => ({
    status,
    requested: status !== 'unrequested',
  });
  return async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const u = new URL(String(url));
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    const asAccount = headerOf(init.headers, 'X-Account-Id');
    const shown = ['X-Account-Id', 'Idempotency-Key']
      .map((h) => [h, headerOf(init.headers, h)])
      .filter(([, v]) => v)
      .map(([h, v]) => `${h}: ${v}`);
    print(
      `DRY RUN  ${method} ${u.pathname}${u.search}${shown.length ? `  [${shown.join(', ')}]` : ''}`,
    );
    if (body) print(`         body ${JSON.stringify(redacted(body))}`);
    const path = u.pathname;
    n += 1;
    if (method === 'POST' && path === '/v1/accounts') {
      const id = `acct_DRYRUN_${accounts.size + 1}`;
      const recipient = Boolean(body.configuration?.recipient);
      const account = {
        id,
        country: 'NG',
        is_active: true,
        balance_currencies: ['USD'],
        configuration: body.configuration,
        capabilities: {
          ngn_card_collection: capability('active'),
          bank_transfer: capability('active'),
          payouts: capability(recipient ? 'active' : 'unrequested'),
          transfers: capability(recipient ? 'active' : 'unrequested'),
        },
        responsibilities: { fees: { collector: 'platform' } },
        requirements: { currently_due: [], eventually_due: [], past_due: [] },
      };
      accounts.set(id, account);
      return reply(201, account);
    }
    const accountPath = /^\/v1\/accounts\/([^/]+)$/.exec(path);
    if (accountPath && accounts.has(accountPath[1])) {
      const account = accounts.get(accountPath[1]);
      if (method === 'POST' && body?.balance_currencies)
        account.balance_currencies = ['USD', 'NGN'];
      if (method === 'POST' && body?.configuration?.recipient) {
        account.configuration = {
          ...account.configuration,
          ...body.configuration,
        };
        account.capabilities.payouts = capability('active');
        account.capabilities.transfers = capability('active');
      }
      return reply(200, account);
    }
    if (path === '/v1/balance_settings')
      return reply(200, {
        schedule_by_currency: { NGN: { interval: 'manual' } },
      });
    if (method === 'POST' && path === '/v1/payouts/destinations')
      return reply(201, {
        id: `pd_DRYRUN_${n}`,
        status: 'approved',
        is_usable: true,
      });
    if (path === '/v1/payouts/destinations') return reply(200, { items: [] });
    if (method === 'POST' && path === '/v1/checkout-sessions')
      return reply(201, {
        checkout_id: `cs_DRYRUN_${n}`,
        checkout_url: 'https://checkout.sandbox.bachs.io/c/DRYRUN',
        status: 'open',
      });
    if (path.startsWith('/v1/checkout-sessions/')) {
      // Paid on its first read: the account gets the tip less TipMe's share, as in the sandbox.
      if (!paid.has(path)) {
        paid.add(path);
        received.set(
          asAccount,
          (received.get(asAccount) ?? 0n) + TIP_MINOR - TIPME_SHARE_MINOR,
        );
      }
      return reply(200, {
        checkout_id: path.split('/').pop(),
        status: 'completed',
        payment_status: 'paid',
        amount: '1000.00',
        currency: 'NGN',
        charge: { payment_id: 'pay_DRYRUN' },
      });
    }
    if (path.startsWith('/v1/payments/'))
      return reply(200, {
        payment_id: 'pay_DRYRUN',
        status: 'succeeded',
        amount: '1000.00',
        currency: 'NGN',
        platform_fee: '50.00',
        fee_paid_by: 'platform',
        fees: { amount: '0.00', currency: 'NGN' },
      });
    if (path === '/v1/balances')
      return reply(200, {
        balances: [
          {
            currency: 'NGN',
            available_balance: shownMinor(
              asAccount ? (received.get(asAccount) ?? 0n) : 0n,
            ),
            pending_balance: '0.00',
            reserve_balance: '0.00',
          },
        ],
      });
    if (/^\/v1\/accounts\/[^/]+\/closure-check$/.test(path))
      return reply(200, { can_close: false, closed_at: null, blockers: [] });
    if (method === 'POST' && path === '/v1/transfers') {
      // Acting as the account, `destination: "self"` takes from it; otherwise it adds.
      const to = asAccount ?? body.destination;
      const amount = minorOf(body.amount) ?? 0n;
      received.set(
        to,
        (received.get(to) ?? 0n) + (asAccount ? -amount : amount),
      );
      return reply(201, {
        id: `tr_DRYRUN_${n}`,
        status: 'paid',
        amount: body.amount,
        currency: body.currency,
        destination: body.destination,
        transfer_group: body.transfer_group,
      });
    }
    return reply(404, { error_code: 'NOT_FOUND' });
  };
}

/** A partner code or field name, or null: anything that isn't a short identifier is dropped. */
function identifier(value) {
  return typeof value === 'string' && /^[\w.:-]{1,80}$/.test(value)
    ? value
    : null;
}

/** Names, refusal reasons and partner codes only: never a message, a request or the key. */
function failure(error) {
  return {
    error: error?.name ?? 'Error',
    ...(error?.reason ? { reason: error.reason } : {}),
    ...(error?.refusal ? { refusal: error.refusal } : {}),
    ...(error?.failureReason ? { failureReason: error.failureReason } : {}),
    ...(error?.providerCode ? { providerCode: error.providerCode } : {}),
    ...(error?.statusCode ? { statusCode: error.statusCode } : {}),
    ...(error?.diagnostic ? { diagnostic: error.diagnostic } : {}),
  };
}

const NOT_A_REFUSAL = new Set([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'TOO_MANY_REQUESTS',
]);
/**
 * FAIL only for a documented refusal: the account's `transfers` capability (FORBIDDEN on a
 * transfer), a VALIDATION_ERROR, or a 400/422 the partner answered about the request itself.
 * Everything else (no answer, a timeout, the key, rate limits, 5xx, TipMe's own sandbox balance) is
 * INCOMPLETE: the sandbox did not answer the question.
 */
function errorOutcome(error) {
  const seen = failure(error);
  const code = seen.providerCode ?? seen.diagnostic?.providerCode;
  const said = `${seen.error}${seen.reason ? ` ${seen.reason}` : ''}${code ? ` ${code}` : ''}`;
  if (error?.name === 'CollectTransferRefusedError') {
    if (error.reason === 'capability' || code === 'VALIDATION_ERROR')
      return ['FAIL', said];
    if (error.reason === 'insufficient')
      return [
        'INCOMPLETE',
        `${said}: TipMe's own sandbox balance can't cover it (pay a TipMe checkout to top it up)`,
      ];
    if (error.reason === 'in_debt')
      return [
        'INCOMPLETE',
        `${said}: TipMe's own sandbox balance is negative in some currency`,
      ];
    return ['INCOMPLETE', said];
  }
  if (
    error?.name === 'BachsApiError' &&
    (seen.statusCode === 400 || seen.statusCode === 422) &&
    !NOT_A_REFUSAL.has(code ?? '')
  )
    return ['FAIL', said];
  return ['INCOMPLETE', said];
}

const MONEY = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;
/** The partner's decimal string in kobo, signed; null when it isn't one. */
function minorOf(value) {
  const match = typeof value === 'string' ? MONEY.exec(value.trim()) : null;
  if (!match) return null;
  const minor =
    BigInt(match[2]) * 100n + BigInt((match[3] ?? '0').padEnd(2, '0'));
  return match[1] ? -minor : minor;
}
/** Kobo as a signed naira change, e.g. +50.00. */
const naira = (minor) => {
  const sign = minor < 0n ? '-' : '+';
  const abs = minor < 0n ? -minor : minor;
  return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
};
/** Kobo as naira with no plus sign, for a balance rather than a change. */
function shownMinor(minor) {
  return naira(BigInt(minor)).replace(/^\+/, '');
}

/** The account read, reduced to what the questions need: no names, emails or numbers. */
function accountFacts(data) {
  const capabilities = Object.fromEntries(
    Object.entries(data?.capabilities ?? {}).map(([name, value]) => [
      name,
      typeof value?.status === 'string' ? value.status : null,
    ]),
  );
  const configurations = Object.keys(data?.configuration ?? {});
  const requirements = data?.requirements ?? {};
  const list = (key) =>
    Array.isArray(requirements[key])
      ? requirements[key].filter((v) => typeof v === 'string').sort()
      : [];
  const restricting = (
    Array.isArray(requirements.entries) ? requirements.entries : []
  )
    .filter(
      (e) =>
        Array.isArray(e?.restricts_capabilities) &&
        e.restricts_capabilities.length > 0,
    )
    .map((e) => `${e.field} restricts ${e.restricts_capabilities.join('+')}`)
    .sort();
  const entryFields = (
    Array.isArray(requirements.entries) ? requirements.entries : []
  )
    .map((e) => identifier(e?.field))
    .filter(Boolean)
    .sort();
  return {
    isActive: typeof data?.is_active === 'boolean' ? data.is_active : null,
    configurations,
    recipientApplied: configurations.includes('recipient'),
    capabilities,
    requirements: {
      currentlyDue: list('currently_due'),
      eventuallyDue: list('eventually_due'),
      pastDue: list('past_due'),
      pendingVerification: list('pending_verification'),
      restricting,
      entryFields,
    },
  };
}

/** The NGN buckets of a GET /v1/balances answer, in kobo (as strings for the JSON file). */
function balanceFacts(data) {
  const rows = Array.isArray(data?.balances) ? data.balances : [];
  const ngn = rows.find((row) => row?.currency === 'NGN');
  const bucket = (name) => {
    const minor = ngn ? minorOf(ngn[name] ?? '0') : 0n;
    return minor === null ? null : String(minor);
  };
  return {
    ngnListed: Boolean(ngn),
    availableMinor: bucket('available_balance'),
    pendingMinor: bucket('pending_balance'),
    reserveMinor: bucket('reserve_balance'),
  };
}
const sameBalances = (a, b) =>
  a.availableMinor === b.availableMinor &&
  a.pendingMinor === b.pendingMinor &&
  a.reserveMinor === b.reserveMinor;
const difference = (before, after, name) =>
  before[name] === null || after[name] === null
    ? null
    : String(BigInt(after[name]) - BigInt(before[name]));
const added = (before, after) => after.filter((v) => !before.includes(v));

function describeAccount(fact, facts) {
  fact(
    `active: ${facts.isActive}; configurations: ${facts.configurations.join(', ') || 'none'}`,
  );
  fact(
    `capabilities: ${
      Object.entries(facts.capabilities)
        .map(([n, s]) => `${n}=${s}`)
        .join(', ') || 'none'
    }`,
  );
  const r = facts.requirements;
  fact(
    `requirements: currently_due [${r.currentlyDue.join(', ')}], eventually_due [${r.eventuallyDue.join(', ')}], past_due [${r.pastDue.join(', ')}]`,
  );
}

function describeBalances(b) {
  const show = (v) => (v === null ? '?' : shownMinor(v));
  return `NGN available ${show(b.availableMinor)}, pending ${show(b.pendingMinor)}, reserve ${show(b.reserveMinor)}${b.ngnListed ? '' : ' (NGN not listed)'}`;
}

function defaultOutDir() {
  try {
    const common = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    return resolve(common, '..', '..', 'tipme-notes');
  } catch {
    return process.cwd();
  }
}

function defaultWriteResultFile(path, text) {
  mkdirSync(resolve(path, '..'), { recursive: true });
  writeFileSync(path, text, { mode: 0o600 });
}

async function defaultLoadPayments() {
  const index = await import(
    new URL('../packages/payments/dist/index.js', import.meta.url).href
  );
  // The adapter's own HTTP client (not re-exported by the package index): Q1-old's create goes
  // through it, so it carries exactly the headers, timeout and error handling TipMe's calls do.
  const { BachsApiClient } = await import(
    new URL('../packages/payments/dist/bachs/client.js', import.meta.url).href
  );
  return { ...index, BachsApiClient };
}

// The client wants a schema with safeParse; this one checks only what Q1-old needs: an id.
const ACCOUNT_ID_SCHEMA = {
  safeParse: (value) =>
    typeof value?.id === 'string' && /^[\w-]{1,200}$/.test(value.id)
      ? { success: true, data: value }
      : { success: false },
};

/**
 * Runs the check. Returns the exit code: 0 when it ran (whatever the verdicts), 1 when a step
 * broke (an account could not be made, or a read failed), 2 when it refused to start. Every
 * dependency is injectable for the tests.
 */
export async function main({
  argv = process.argv.slice(2),
  env = process.env,
  fetchImpl = globalThis.fetch,
  loadPayments = defaultLoadPayments,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
  now = () => new Date(),
  stdout = (line) => console.log(line),
  stderr = (line) => console.error(line),
  writeResultFile = defaultWriteResultFile,
  outDir,
} = {}) {
  const settings = checkEnvironment(argv, env);
  if (settings.refused) {
    stderr(`${NAME}: ${settings.refused}`);
    return 2;
  }
  const { dryRun, key, waitMinutes } = settings;
  const payments = await loadPayments();
  if (payments.SANDBOX_API_ORIGIN !== SANDBOX_ORIGIN) {
    stderr(
      `${NAME}: refused: the payments package's sandbox origin is not the sandbox (${SANDBOX_ORIGIN}).`,
    );
    return 2;
  }

  const startedAt = now();
  const stamp = startedAt
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+/, '');
  const runId = `${TAG}-${stamp}`;
  const statuses = new Map();
  const transport = dryRun ? dryRunTransport(stdout) : fetchImpl;
  const guarded = sandboxOnlyFetch(
    observed(withWriteKeys(transport, runId), statuses),
  );
  const wait = dryRun ? async () => {} : sleep;
  const clientOptions = {
    apiKey: key,
    environment: 'sandbox',
    fetchImpl: guarded,
    timeoutMs: REQUEST_TIMEOUT_MS,
  };
  const provider = payments.createBachsProvider({
    ...clientOptions,
    onNote: () => {},
  });
  const client = new payments.BachsApiClient(clientOptions);

  /** A read the adapter has no method for, with the adapter's own headers, through the guard. */
  async function raw(path, accountRef) {
    const headers = {
      authorization: `Bearer ${key}`,
      accept: 'application/json',
      'User-Agent': USER_AGENT,
    };
    if (accountRef) headers['X-Account-Id'] = accountRef;
    const response = await guarded(new URL(path, SANDBOX_ORIGIN), {
      method: 'GET',
      headers,
    });
    let parsed = null;
    try {
      parsed = await response.json();
    } catch {
      // Not JSON: only the status is reported.
    }
    const data =
      parsed && typeof parsed === 'object' && 'data' in parsed
        ? parsed.data
        : parsed;
    if (!response.ok)
      throw Object.assign(new Error('read refused'), {
        name: 'SandboxReadError',
        statusCode: response.status,
        ...(typeof parsed?.error_code === 'string'
          ? { providerCode: parsed.error_code.slice(0, 80) }
          : {}),
      });
    return data;
  }

  /**
   * A write the adapter has no method for (Q7's fields.payout_destination), with the adapter's own
   * headers, through the guard. Returns the status, the body, and only the partner's codes and
   * field names from a refusal, never its text.
   */
  async function rawWrite(path, { idempotencyKey, body }) {
    const response = await guarded(new URL(path, SANDBOX_ORIGIN), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${key}`,
        accept: 'application/json',
        'content-type': 'application/json',
        'User-Agent': USER_AGENT,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(body),
    });
    let parsed = null;
    try {
      parsed = await response.json();
    } catch {
      // Not JSON: only the status is reported.
    }
    const errors = Array.isArray(parsed?.errors) ? parsed.errors : [];
    return {
      status: response.status,
      // Unwrapped as read() does: the partner may send { data: … }.
      data: !response.ok
        ? null
        : parsed && typeof parsed === 'object' && 'data' in parsed
          ? parsed.data
          : parsed,
      errorCode: identifier(parsed?.error_code),
      fieldErrors: errors
        .map((e) => ({
          field: identifier(e?.field),
          code: identifier(e?.code),
        }))
        .filter((e) => e.field || e.code),
    };
  }

  const result = {
    check: NAME,
    run: runId,
    environment: 'sandbox',
    dryRun,
    startedAt: startedAt.toISOString(),
    questions: [],
    created: {
      accounts: [],
      checkouts: [],
      payoutDestinations: [],
      transfers: [],
    },
    sandboxLimits: SANDBOX_LIMITS,
  };
  let broke = false;
  const ctx = {
    provider,
    client,
    runId,
    statuses,
    wait,
    result,
    step: (text) => stdout(`\n== ${text}`),
    fact: (text) => stdout(`   ${text}`),
    readAccount: async (account) =>
      accountFacts(await raw(`/v1/accounts/${encodeURIComponent(account)}`)),
    readBalances: async (account) =>
      balanceFacts(await raw('/v1/balances', account)),
    /** How many payout destinations the account lists (a cross-check for Q3b), or null. */
    readDestinations: async (account) => {
      const listed = await raw('/v1/payouts/destinations', account);
      const items = Array.isArray(listed)
        ? listed
        : (listed?.items ?? listed?.data ?? null);
      return Array.isArray(items) ? items.length : null;
    },
    rawWrite,
    /** GET /v1/accounts/{id}/closure-check: whether it could close, and the blockers' codes. */
    readClosureCheck: async (account) => {
      const data = await raw(
        `/v1/accounts/${encodeURIComponent(account)}/closure-check`,
      );
      const blockers = Array.isArray(data?.blockers) ? data.blockers : [];
      return {
        canClose: typeof data?.can_close === 'boolean' ? data.can_close : null,
        blockers: blockers.map(
          (b) =>
            identifier(typeof b === 'string' ? b : (b?.code ?? b?.type)) ??
            '[unnamed]',
        ),
      };
    },
    broke: () => {
      broke = true;
    },
  };
  function verdict(id, title, outcome, summary, facts) {
    // A dry run's replies are canned, so its Q1 and Q3b say nothing about the partner.
    const canned = dryRun && outcome !== 'NOT TESTABLE';
    const shown = canned ? 'DRY RUN' : outcome;
    const said = canned ? 'canned replies only, no verdict' : summary;
    result.questions.push({ id, title, outcome: shown, summary: said, facts });
    stdout(`${shown.padEnd(13)} ${id} ${title}: ${said}`);
  }

  stdout(
    `${NAME}: ${dryRun ? 'DRY RUN, nothing is sent' : 'sandbox, test money only'}. Run ${runId}.`,
  );

  // Q1: both accounts made first, Q3b on today's, then all four checkouts paid in one sitting.
  const checks = [];
  for (const shape of SHAPES)
    checks.push({ shape, facts: await prepareAccount(ctx, shape) });

  ctx.step("Q3b: the same test bank account added twice to today's account");
  const today = checks[0].facts.accountId;
  const q3b = today
    ? await sameBankTwice(ctx, today)
    : ['INCOMPLETE', 'no account to add it to (see Q1-today)', {}];

  const q5 = await personAccount(ctx);
  const q7 = await bankOnPerson(ctx, q5[2].accountId, q3b[2]);

  ctx.step('Q1: two direct checkouts on each account, for you to pay');
  const refs = [];
  for (const { shape, facts } of checks) {
    if (facts.outcome) continue;
    try {
      facts.checkouts = await openCheckouts(ctx, shape, facts.accountId);
      refs.push(...facts.checkouts);
    } catch (error) {
      facts.checkoutError = failure(error);
      facts.outcome = errorOutcome(error);
      facts.outcome[1] = `a checkout could not be opened: ${facts.outcome[1]}`;
    }
  }
  if (refs.length) {
    stdout(
      `\n>> Pay all ${refs.length} links above (${refs.length} links: two for each account) in a browser with a sandbox test card: any number except the decline numbers in https://docs.bachs.io/integrate/sandbox.md#test-payment-outcomes. Waiting up to ${waitMinutes} min.`,
    );
    const paid = await waitForPayments(provider, refs, {
      polls: Math.ceil((waitMinutes * 60_000) / POLL_MS),
      wait,
    });
    for (const { facts } of checks) {
      if (!facts.checkouts) continue;
      const states = facts.checkouts.map((ref) => paid.state.get(ref));
      facts.payments = {
        paid: states.filter((s) => s === 'paid').length,
        failed: states.filter((s) => s === 'failed').length,
        ...(paid.lastReadError ? { lastReadError: paid.lastReadError } : {}),
      };
    }
  }

  for (const { shape, facts } of checks)
    await finishAccount(ctx, shape, facts, waitMinutes);

  const old = checks[1].facts;
  const q6 = await sweepBack(ctx, old);
  const q6b = sweepWithoutTransfersVerdict(old);
  const q8 = await closureCheck(ctx, old, q6);

  ctx.step('Verdicts');
  for (const { shape, facts } of checks)
    verdict(shape.id, shape.title, facts.outcome[0], facts.outcome[1], facts);
  verdict(
    'Q2',
    'a transfer into an account with a negative balance',
    'NOT TESTABLE',
    'not testable in sandbox: the partner documents no way to open or lose a dispute, and nothing else can take an account below zero. Asked in writing (Appendix A, Q2).',
    { docs: Q2_DOCS },
  );
  verdict(
    'Q3a',
    'the bank-name check when adding a destination',
    'NOT TESTABLE',
    'not testable in sandbox: "The check does not run in the sandbox." Asked in writing (Appendix A, Q3).',
    { docs: Q3A_DOCS },
  );
  verdict('Q3b', 'the same bank account added twice', q3b[0], q3b[1], q3b[2]);
  verdict('Q5', 'a receive-only person account asks only for a name', ...q5);
  verdict(
    'Q6',
    'sweeping the Q1-old account back to TipMe (destination "self")',
    ...q6,
  );
  verdict(
    'Q6b',
    'a sweep back to TipMe while the account’s transfers capability is not active',
    ...q6b,
  );
  verdict(
    'Q7',
    'one bank on two accounts: the test bank as the Q5 account’s payout destination',
    ...q7,
  );
  verdict(
    'Q8',
    'the closure check on the Q1-old account after the sweep',
    ...q8,
  );

  ctx.step(
    dryRun
      ? 'Would be made in the sandbox (nothing deleted)'
      : 'Made in the sandbox (nothing deleted)',
  );
  ctx.fact(`accounts: ${result.created.accounts.join(', ') || 'none'}`);
  ctx.fact(`checkouts: ${result.created.checkouts.join(', ') || 'none'}`);
  ctx.fact(
    `payout destinations: ${result.created.payoutDestinations.join(', ') || 'none'}`,
  );
  ctx.fact(`transfers: ${result.created.transfers.join(', ') || 'none'}`);
  ctx.fact(
    `Run id ${runId} is on: each account's idempotency key (and the two Q1 accounts' display names; the Q5 person account has none), each checkout's idempotency key, and each transfer's and sweep's idempotency key and transfer_group. Checkouts carry no tag in their body, and payout destinations (Q3b's and Q7's) carry no tag (TipMe's adapter sends no name or metadata for them): find them by the ids above.`,
  );
  stdout('\nWhat the sandbox cannot show, even on a PASS:');
  for (const limit of SANDBOX_LIMITS) ctx.fact(`- ${limit}`);

  result.finishedAt = now().toISOString();
  if (dryRun) {
    stdout('\nDRY RUN: no request was sent and no result file was written.');
  } else {
    const path = join(
      outDir ?? settings.outDir ?? defaultOutDir(),
      `sandbox-move-check-${stamp}.json`,
    );
    writeResultFile(path, `${JSON.stringify(result, null, 2)}\n`);
    stdout(
      `\nResult written to ${path}. Send that file back (it holds no key, email, name or bank number).`,
    );
  }
  return broke ? 1 : 0;
}

/** Makes one Q1 account and reads it. Sets `outcome` when it can't go on. */
async function prepareAccount(ctx, shape) {
  const { provider, client, runId, step, fact } = ctx;
  const facts = {
    accountId: null,
    reads: {},
    balances: {},
    capabilityRequest: null,
  };
  step(
    shape.key === 'today'
      ? 'Q1-today: an account made the way TipMe makes one today'
      : 'Q1-old: a merchant-only account, made the way TipMe did before recipient was asked for at creation',
  );
  try {
    if (shape.key === 'today') {
      const created = await provider.createRecipientAccount({
        contactEmail: contactEmail(runId, 'today'),
        country: 'NG',
        displayName: `${runId}-today`,
        entityType: 'individual',
        idempotencyKey: `${runId}.today.account`,
      });
      facts.accountId = created.accountReference;
    } else {
      // packages/payments/src/bachs/provider.ts createRecipientAccount at ddd3f566 (27 Oct 2026),
      // body for body: merchant card collection and bank transfer only, no recipient persona.
      const operation = `${runId}.old.account`;
      const created = await client.request({
        method: 'POST',
        path: '/v1/accounts',
        idempotencyKey: operation,
        operationReference: operation,
        body: {
          contact_email: contactEmail(runId, 'old'),
          country: 'NG',
          display_name: `${runId}-old`,
          entity_type: 'individual',
          configuration: {
            merchant: {
              capabilities: {
                ngn_card_collection: { requested: true },
                bank_transfer: { requested: true },
              },
            },
          },
          responsibilities: { fees: { collector: 'platform' } },
        },
        schema: ACCOUNT_ID_SCHEMA,
      });
      facts.accountId = created.id;
    }
    ctx.result.created.accounts.push(facts.accountId);
    fact(`account ${facts.accountId}`);
  } catch (error) {
    facts.createError = failure(error);
    facts.outcome = [
      'INCOMPLETE',
      `the account could not be made: ${errorOutcome(error)[1]}; ${SETUP_REFUSED}`,
    ];
    ctx.broke();
    return facts;
  }
  try {
    // As apps/api/src/profiles/payment-accounts.controller.ts does after a create: hold naira
    // (holdLocalCurrency reads the account and adds NGN only when it is missing).
    await provider.holdLocalCurrency(facts.accountId);
    // Today's payout setup sets manual payouts at once; an old account gets them only after its
    // capabilities are asked for (ensurePayoutSetup), so Q1-old does it later.
    if (shape.key === 'today') await setManual(ctx, facts);
    facts.reads.afterSetup = await ctx.readAccount(facts.accountId);
    describeAccount(fact, facts.reads.afterSetup);
    facts.balances.afterSetup = await ctx.readBalances(facts.accountId);
    fact(`balances ${describeBalances(facts.balances.afterSetup)}`);
  } catch (error) {
    facts.setupError = failure(error);
    facts.outcome = [
      'INCOMPLETE',
      `the new account could not be set up or read: ${errorOutcome(error)[1]}`,
    ];
    ctx.broke();
  }
  return facts;
}

async function setManual(ctx, facts) {
  try {
    await ctx.provider.setManualPayouts(facts.accountId);
    facts.manualPayouts = 'set';
    ctx.fact('manual payouts set (as TipMe sets them)');
  } catch (error) {
    facts.manualPayouts = failure(error);
    ctx.fact(`manual payouts not set: ${JSON.stringify(failure(error))}`);
  }
}

async function openCheckouts(ctx, shape, account) {
  const refs = [];
  for (let i = 1; i <= PAYMENTS_PER_ACCOUNT; i += 1) {
    const started = await ctx.provider.initializePayment({
      attemptId: randomUUID(),
      amountMinor: TIP_MINOR,
      currency: 'NGN',
      recipientAccountReference: account,
      tipmeShareMinor: TIPME_SHARE_MINOR,
      successUrl: RETURN_URL,
      cancelUrl: RETURN_URL,
      idempotencyKey: `${ctx.runId}.${shape.key}.checkout.${i}`,
      paymentMethods: ['card'],
    });
    refs.push(started.providerReference);
    ctx.result.created.checkouts.push(started.providerReference);
    ctx.fact(`${shape.id} checkout ${i}: ${started.checkoutUrl}`);
  }
  return refs;
}

async function waitForPayments(provider, refs, { polls, wait }) {
  const state = new Map(refs.map((ref) => [ref, 'open']));
  let lastReadError = null;
  for (let poll = 1; poll <= polls; poll += 1) {
    for (const ref of refs) {
      if (state.get(ref) !== 'open') continue;
      try {
        const read = await provider.verifyTransaction(ref, {
          platformFeeMinor: TIPME_SHARE_MINOR,
        });
        if (read.status === 'succeeded' || read.collected === true)
          state.set(ref, 'paid');
        else if (read.status === 'failed') state.set(ref, 'failed');
      } catch (error) {
        lastReadError = failure(error);
      }
    }
    if ([...state.values()].every((s) => s !== 'open')) break;
    if (poll < polls) await wait(POLL_MS);
  }
  return { state, lastReadError };
}

/** After the payments: reads, the capability request where needed, the transfer, the verdict. */
async function finishAccount(ctx, shape, facts, waitMinutes) {
  if (facts.outcome) return;
  const { provider, step, fact, statuses } = ctx;
  const account = facts.accountId;
  if (!facts.payments || facts.payments.paid < PAYMENTS_PER_ACCOUNT) {
    facts.outcome = [
      'INCOMPLETE',
      `${facts.payments?.paid ?? 0} of ${PAYMENTS_PER_ACCOUNT} checkouts paid within ${waitMinutes} min (${facts.payments?.failed ?? 0} expired or failed); nothing was transferred. Run it again and pay every link.`,
    ];
    return;
  }
  try {
    await ctx.wait(SETTLE_MS);
    step(`${shape.id}: the account and its balances after the payments`);
    facts.reads.afterPayments = await ctx.readAccount(account);
    describeAccount(fact, facts.reads.afterPayments);
    facts.balances.afterPayments = await ctx.readBalances(account);
    const credit = difference(
      facts.balances.afterSetup,
      facts.balances.afterPayments,
      'availableMinor',
    );
    facts.paymentsCredit = {
      availableMinor: credit,
      expectedMinor: String(EXPECTED_CREDIT_MINOR),
      matches: credit === String(EXPECTED_CREDIT_MINOR),
    };
    fact(
      `balances ${describeBalances(facts.balances.afterPayments)}; the payments added ${credit === null ? '?' : naira(BigInt(credit))} (expected ${naira(EXPECTED_CREDIT_MINOR)}${facts.paymentsCredit.matches ? '' : ': reported, not failed; fees can explain a difference'})`,
    );

    if (shape.key === 'old') {
      // Q6b: a sweep back to TipMe while `transfers` is not active (only an old account has that).
      if (facts.reads.afterPayments.capabilities.transfers !== 'active')
        facts.sweepWithoutTransfers = await sweepAttempt(ctx, facts);
      facts.balances.beforeRequest = await ctx.readBalances(account);
      // What ensurePayoutSetup (applyPayoutSetup) does: ask for payouts and transfers only when
      // payoutCapability says missing, then set manual payouts.
      facts.payoutCapabilityBefore = (
        await provider.payoutCapability(account)
      ).status;
      if (facts.payoutCapabilityBefore === 'missing') {
        step(
          `${shape.id}: asking for recipient payouts and transfers (POST /v1/accounts/{id}; payout capability was missing)`,
        );
        facts.capabilityRequest = await askForTransfers(ctx, facts);
      } else
        step(
          `${shape.id}: payout capability ${facts.payoutCapabilityBefore}: no request (as ensurePayoutSetup)`,
        );
      await setManual(ctx, facts);
    } else if (facts.reads.afterPayments.capabilities.transfers !== 'active') {
      step(
        `${shape.id}: \`transfers\` is not active: asking for it (POST /v1/accounts/{id})`,
      );
      facts.capabilityRequest = await askForTransfers(ctx, facts);
    } else
      step(`${shape.id}: \`transfers\` is already active: no request needed`);

    const before = facts.balances.afterRequest ?? facts.balances.afterPayments;
    step(
      `${shape.id}: a You collect transfer from TipMe’s balance to the account`,
    );
    try {
      const platform = await provider.platformBalances();
      const ngn = platform.find((row) => row.currency === 'NGN');
      facts.platformAvailableMinorBefore = ngn
        ? String(ngn.availableMinor)
        : null;
      fact(
        `TipMe's NGN available before: ${ngn ? shownMinor(ngn.availableMinor) : 'not listed'}`,
      );
    } catch (error) {
      facts.platformBalanceError = failure(error);
    }
    statuses.delete('POST /v1/transfers');
    try {
      const sent = await provider.sendCollectTransfer({
        accountRef: account,
        amountMinor: TRANSFER_MINOR,
        currency: 'NGN',
        idempotencyKey: `${ctx.runId}.${shape.key}.transfer`,
      });
      facts.transfer = { id: sent.transferRef, status: sent.status };
      ctx.result.created.transfers.push(sent.transferRef);
      fact(`transfer ${sent.transferRef}: ${sent.status}`);
    } catch (error) {
      facts.transfer = {
        error: failure(error),
        httpStatus: statuses.get('POST /v1/transfers') ?? null,
      };
      fact(`transfer not made: ${JSON.stringify(facts.transfer)}`);
      // Refused or unknown: what the account holds now says whether money moved.
      try {
        facts.transfer.balancesAfter = await ctx.readBalances(account);
        fact(`balances now ${describeBalances(facts.transfer.balancesAfter)}`);
      } catch (readError) {
        facts.transfer.balancesAfterError = failure(readError);
      }
    }

    if (facts.transfer.id) {
      step(`${shape.id}: the balances after the transfer`);
      let after = await ctx.readBalances(account);
      for (
        let retry = 0;
        retry < 3 &&
        difference(before, after, 'availableMinor') !== String(TRANSFER_MINOR);
        retry += 1
      ) {
        await ctx.wait(SETTLE_MS);
        after = await ctx.readBalances(account);
      }
      facts.balances.afterTransfer = after;
      facts.balanceChange = {
        availableMinor: difference(before, after, 'availableMinor'),
        pendingMinor: difference(before, after, 'pendingMinor'),
        reserveMinor: difference(before, after, 'reserveMinor'),
        expectedAvailableMinor: String(TRANSFER_MINOR),
      };
      fact(`balances ${describeBalances(after)}`);
    }
    facts.outcome = classifyQ1(facts);
  } catch (error) {
    facts.error = failure(error);
    facts.outcome = [
      'INCOMPLETE',
      `a step broke part-way: ${errorOutcome(error)[1]}`,
    ];
    ctx.broke();
  }
}

async function askForTransfers(ctx, facts) {
  const account = facts.accountId;
  const before = facts.reads.afterPayments;
  let httpOutcome = 'accepted';
  let error = null;
  ctx.statuses.delete(`POST /v1/accounts/${account}`);
  try {
    // TipMe's own request: { configuration: PAYOUT_CONFIGURATION } (packages/payments/src/bachs/payouts.ts).
    await ctx.provider.requestPayoutCapabilities(account);
  } catch (caught) {
    error = caught;
    httpOutcome = errorOutcome(caught)[0] === 'FAIL' ? 'refused' : 'unknown';
  }
  const httpStatus = ctx.statuses.get(`POST /v1/accounts/${account}`) ?? null;
  const after = await ctx.readAccount(account);
  const balances = await ctx.readBalances(account);
  facts.reads.afterRequest = after;
  facts.balances.afterRequest = balances;
  const switchedOff = Object.entries(before.capabilities)
    .filter(
      ([name, status]) =>
        status === 'active' && after.capabilities[name] !== 'active',
    )
    .map(([name]) => name);
  const request = {
    httpOutcome,
    httpStatus,
    ...(error ? { error: failure(error), why: errorOutcome(error)[1] } : {}),
    newCurrentlyDue: added(
      before.requirements.currentlyDue,
      after.requirements.currentlyDue,
    ),
    newPastDue: added(before.requirements.pastDue, after.requirements.pastDue),
    newEventuallyDue: added(
      before.requirements.eventuallyDue,
      after.requirements.eventuallyDue,
    ),
    newRestricting: added(
      before.requirements.restricting,
      after.requirements.restricting,
    ),
    switchedOff,
    recipientAppliedAfter: after.recipientApplied,
    expectedNew: [
      ...[
        ...new Set([
          ...added(
            before.requirements.currentlyDue,
            after.requirements.currentlyDue,
          ),
          ...added(before.requirements.pastDue, after.requirements.pastDue),
        ]),
      ]
        .filter((f) => NAME_OR_DESTINATION.test(f))
        .map((f) => `${f} (due now)`),
      ...added(
        before.requirements.restricting,
        after.requirements.restricting,
      ).filter(expectedRestriction),
    ],
    transfersAfter: after.capabilities.transfers ?? null,
    balancesUnchanged: sameBalances(
      facts.balances.beforeRequest ?? facts.balances.afterPayments,
      balances,
    ),
  };
  ctx.fact(
    `request ${httpOutcome}${httpStatus ? ` (HTTP ${httpStatus})` : ''}${error ? ` ${request.why}` : ''}`,
  );
  describeAccount(ctx.fact, after);
  ctx.fact(
    `balances ${describeBalances(balances)}${request.balancesUnchanged ? ' (unchanged)' : ' (CHANGED)'}`,
  );
  return request;
}

/** One Q1 account's verdict from what was seen. */
function classifyQ1(facts) {
  const after = facts.reads.afterRequest ?? facts.reads.afterPayments;
  const recipient = after.recipientApplied
    ? 'recipient applied'
    : 'recipient NOT applied';
  const request = facts.capabilityRequest;
  const problems = [];
  const unanswered = [];
  if (request) {
    if (request.httpOutcome === 'refused')
      problems.push(`asking for transfers was refused: ${request.why}`);
    if (request.httpOutcome === 'unknown')
      unanswered.push(`asking for transfers got no answer: ${request.why}`);
    // The sandbox account has no bank (a live old account already has one), so recipient asking
    // for a name or a payout destination, restricting payouts only, is expected: reported, not
    // failed. Anything else due now, or anything restricting transfers, fails.
    const dueNow = [
      ...new Set([...request.newCurrentlyDue, ...request.newPastDue]),
    ];
    const unexpectedDue = dueNow.filter((f) => !NAME_OR_DESTINATION.test(f));
    const unexpectedRestricting = request.newRestricting.filter(
      (r) => !expectedRestriction(r),
    );
    if (unexpectedDue.length)
      problems.push(
        `asking for transfers added due-now fields [${unexpectedDue.join(', ')}]`,
      );
    if (unexpectedRestricting.length)
      problems.push(
        `new restricting fields [${unexpectedRestricting.join(', ')}]`,
      );
    if (request.switchedOff.length)
      problems.push(
        `capabilities switched off: ${request.switchedOff.join(', ')}`,
      );
    if (!request.balancesUnchanged)
      problems.push('the request changed the balances');
  }
  if (facts.transfer.error) {
    const [outcome, said] = errorOutcome({
      ...facts.transfer.error,
      name: facts.transfer.error.error,
    });
    const status = facts.transfer.httpStatus
      ? ` (HTTP ${facts.transfer.httpStatus})`
      : '';
    const now = facts.transfer.balancesAfter
      ? `; account now ${describeBalances(facts.transfer.balancesAfter)}`
      : '';
    if (outcome === 'FAIL')
      problems.unshift(`the transfer was refused: ${said}${status}`);
    else unanswered.push(`the transfer was not made: ${said}${status}${now}`);
  } else {
    const change = facts.balanceChange;
    if (
      change.availableMinor !== change.expectedAvailableMinor &&
      facts.transfer.status !== 'paid'
    )
      unanswered.push(
        `transfer ${facts.transfer.id} still ${facts.transfer.status} after the re-reads; the balances had not moved yet`,
      );
    else {
      if (change.availableMinor !== change.expectedAvailableMinor)
        problems.push(
          `available moved by ${change.availableMinor === null ? 'an unreadable amount' : naira(BigInt(change.availableMinor))}, not ${naira(TRANSFER_MINOR)}`,
        );
      if (change.pendingMinor !== '0')
        problems.push(`pending moved by ${change.pendingMinor ?? '?'} kobo`);
      if (change.reserveMinor !== '0')
        problems.push(`reserve moved by ${change.reserveMinor ?? '?'} kobo`);
    }
  }
  const expected = request?.expectedNew ?? [];
  const transfers = request
    ? `transfers was ${facts.reads.afterPayments.capabilities.transfers ?? 'absent'}, asked for it: now ${request.transfersAfter ?? 'absent'}, new eventually_due [${request.newEventuallyDue.join(', ')}]${expected.length ? `; expected for an account with no bank: ${expected.join(', ')}` : ''}`
    : facts.reads.afterPayments.capabilities.transfers === 'active'
      ? 'transfers active from creation'
      : `transfers ${facts.reads.afterPayments.capabilities.transfers ?? 'absent'}, not asked for (payout capability ${facts.payoutCapabilityBefore ?? 'unknown'})`;
  if (problems.length)
    return ['FAIL', `${problems.join('; ')}; ${transfers}; ${recipient}`];
  if (unanswered.length)
    return [
      'INCOMPLETE',
      `${unanswered.join('; ')}; ${transfers}; ${recipient}`,
    ];
  const c = facts.balanceChange;
  return [
    'PASS',
    `transfer ${facts.transfer.id} ${facts.transfer.status}; account available ${naira(BigInt(c.availableMinor))}, pending ${naira(BigInt(c.pendingMinor))}, reserve ${naira(BigInt(c.reserveMinor))}; ${transfers}; ${recipient}`,
  ];
}

async function sameBankTwice(ctx, account) {
  const { provider, runId, result, fact } = ctx;
  // Two different idempotency keys (TipMe's own key carries the name's digest), so the partner,
  // not a replay of the first request, decides whether the second add is a new destination.
  const add = (which) =>
    provider.addPayoutDestination(account, {
      bankCode: TEST_BANK.bankCode,
      accountNumber: TEST_BANK.accountNumber,
      accountName: 'Sandbox Recipient',
      nameDigest: createHash('sha256')
        .update(`${runId}.${which}`)
        .digest('hex'),
    });
  try {
    const first = await add('first');
    result.created.payoutDestinations.push(first.destinationRef);
    const second = await add('second');
    if (!result.created.payoutDestinations.includes(second.destinationRef))
      result.created.payoutDestinations.push(second.destinationRef);
    let listedCount = null;
    try {
      listedCount = await ctx.readDestinations(account);
    } catch {
      // The list is a cross-check only.
    }
    const same = first.destinationRef === second.destinationRef;
    const facts = {
      first: { id: first.destinationRef, status: first.status },
      second: { id: second.destinationRef, status: second.status },
      sameDestinationId: same,
      listedCount,
      differentIdempotencyKeys: true,
    };
    fact(
      `first ${first.destinationRef} (${first.status}), second ${second.destinationRef} (${second.status}); listed: ${listedCount ?? 'unknown'}`,
    );
    return [
      'PASS',
      same
        ? `answered: the partner returned the SAME destination id (${first.destinationRef}) both times: it dedupes by account number`
        : `answered: the partner made a NEW destination (${first.destinationRef}, then ${second.destinationRef}); the account lists ${listedCount ?? 'an unknown number of'} destination(s)`,
      facts,
    ];
  } catch (error) {
    const [outcome, said] = errorOutcome(error);
    return [
      outcome,
      `adding the test bank was ${outcome === 'FAIL' ? 'refused' : 'not answered'}: ${said}`,
      { error: failure(error) },
    ];
  }
}

// Q5-Q8: the owner's chosen move (9 Dec): a NEW receive-only person account, the old account's
// balance swept back to TipMe.

/** Fields a receive-only person may owe: their name, and a payout destination (/connect/requirements). */
const NAME_OR_DESTINATION =
  /^(payout_destination|persons\.[^.]+\.(name|first_name|last_name))$/;
/**
 * A restricting entry (as accountFacts writes it, "<field> restricts <a+b>") that restricts payouts
 * and nothing else, on a name or payout-destination field: what a bankless account is expected to show.
 */
function expectedRestriction(entry) {
  const match = /^(\S+) restricts payouts$/.exec(entry);
  return Boolean(match && NAME_OR_DESTINATION.test(match[1]));
}
const SWEEP_BUFFER_MINOR = 10_000n;

/** Q5: an account made as You collect makes one today, and what it owes. */
async function personAccount(ctx) {
  const { provider, runId, step, fact } = ctx;
  step('Q5: a receive-only person account, made the way You collect makes one');
  const facts = { accountId: null };
  try {
    await provider.createReceiveOnlyPersonAccount({
      contactEmail: contactEmail(runId, 'person'),
      country: 'NG',
      legalName: { first: 'Sandbox', last: 'Recipient' },
      idempotencyKey: `${runId}.person.account`,
      onCreated: async (id) => {
        facts.accountId = id;
        ctx.result.created.accounts.push(id);
      },
    });
  } catch (error) {
    facts.createError = failure(error);
    if (!facts.accountId) {
      ctx.broke();
      return [
        'INCOMPLETE',
        `the account could not be made: ${errorOutcome(error)[1]}; ${SETUP_REFUSED}`,
        facts,
      ];
    }
    // Made but not named: what it owes is still worth reading.
  }
  const account = facts.accountId;
  fact(`account ${account}`);
  try {
    // As apps/api/src/profiles/collect-bank.controller.ts does: hold naira, then ensurePayoutSetup.
    await provider.holdLocalCurrency(account);
    facts.payoutCapabilityBefore = (
      await provider.payoutCapability(account)
    ).status;
    if (facts.payoutCapabilityBefore === 'missing')
      await provider.requestPayoutCapabilities(account);
    await setManual(ctx, facts);
    facts.read = await ctx.readAccount(account);
  } catch (error) {
    facts.setupError = failure(error);
    ctx.broke();
    return [
      'INCOMPLETE',
      `the person account could not be set up or read: ${errorOutcome(error)[1]}`,
      facts,
    ];
  }
  describeAccount(fact, facts.read);
  const r = facts.read.requirements;
  facts.owed = [
    ...new Set([
      ...r.currentlyDue,
      ...r.eventuallyDue,
      ...r.pastDue,
      ...r.entryFields,
    ]),
  ].sort();
  facts.restricting = r.restricting;
  facts.beyondNameAndDestination = facts.owed.filter(
    (f) => !NAME_OR_DESTINATION.test(f),
  );
  const capabilities = Object.entries(facts.read.capabilities)
    .map(([n, st]) => `${n}=${st}`)
    .join(', ');
  if (facts.createError)
    return [
      'INCOMPLETE',
      `the name write was not answered (${errorOutcome({ ...facts.createError, name: facts.createError.error })[1]}); owes [${facts.owed.join(', ')}]; capabilities ${capabilities}`,
      facts,
    ];
  return facts.beyondNameAndDestination.length
    ? [
        'FAIL',
        `owes more than a name and a payout destination: [${facts.beyondNameAndDestination.join(', ')}] (all owed: [${facts.owed.join(', ')}]); capabilities ${capabilities}`,
        facts,
      ]
    : [
        'PASS',
        `owes only [${facts.owed.join(', ')}]${facts.restricting.length ? `, restricting [${facts.restricting.join(', ')}]` : ''}; capabilities ${capabilities}`,
        facts,
      ];
}

/** Q7: the test bank as the Q5 account's fields.payout_destination, while Q1-today has it too. */
async function bankOnPerson(ctx, account, q3bFacts) {
  ctx.step(
    'Q7: the same test bank as the Q5 account’s payout destination (fields.payout_destination)',
  );
  const facts = {
    alreadyOnQ1Today: q3bFacts?.first?.id ?? null,
  };
  const nameCheck =
    'the name check itself is not testable in the sandbox ("In sandbox, any name is accepted.")';
  if (!account) return ['INCOMPLETE', 'no Q5 account to add it to', facts];
  try {
    const sent = await ctx.rawWrite(
      `/v1/accounts/${encodeURIComponent(account)}`,
      {
        idempotencyKey: `${ctx.runId}.person.payout-destination`,
        body: {
          fields: {
            payout_destination: {
              type: 'bank_account',
              currency: 'NGN',
              bank_code: TEST_BANK.bankCode,
              account_number: TEST_BANK.accountNumber,
              account_name: 'Sandbox Recipient',
            },
          },
        },
      },
    );
    facts.httpStatus = sent.status;
    facts.accepted = sent.status >= 200 && sent.status < 300;
    if (sent.errorCode) facts.errorCode = sent.errorCode;
    if (sent.fieldErrors.length) facts.fieldErrors = sent.fieldErrors;
    if (facts.accepted) {
      const after = accountFacts(sent.data);
      facts.owedAfter = [
        ...new Set([
          ...after.requirements.currentlyDue,
          ...after.requirements.eventuallyDue,
          ...after.requirements.pastDue,
        ]),
      ].sort();
      facts.stillOwesPayoutDestination =
        facts.owedAfter.includes('payout_destination');
      ctx.fact(
        `accepted (HTTP ${sent.status}); still owes payout_destination: ${facts.stillOwesPayoutDestination}`,
      );
      return [
        'PASS',
        `accepted (HTTP ${sent.status}) while the same bank is on Q1-today (${facts.alreadyOnQ1Today ?? 'see Q3b'}); payout_destination ${facts.stillOwesPayoutDestination ? 'is STILL owed' : 'no longer owed'}. ${nameCheck}`,
        facts,
      ];
    }
    const codes = [
      facts.errorCode,
      ...(facts.fieldErrors ?? []).map((e) => `${e.field} ${e.code}`),
    ]
      .filter(Boolean)
      .join(': ');
    ctx.fact(`not accepted (HTTP ${sent.status}${codes ? ` ${codes}` : ''})`);
    // Only a field error on the destination itself answers Q7; any other refusal (a 400 or 422
    // about something else, a key or rate limit, a server error) leaves it unanswered.
    const refusedDestination =
      (sent.status === 400 || sent.status === 422) &&
      (facts.fieldErrors ?? []).some((e) =>
        /^payout_destination(\.|$)/.test(e.field ?? ''),
      );
    return [
      refusedDestination ? 'FAIL' : 'INCOMPLETE',
      `${refusedDestination ? 'refused' : 'not answered'} (HTTP ${sent.status}${codes ? ` ${codes}` : ''}); ${nameCheck}`,
      facts,
    ];
  } catch (error) {
    facts.error = failure(error);
    return [
      'INCOMPLETE',
      `not answered: ${errorOutcome(error)[1]}; ${nameCheck}`,
      facts,
    ];
  }
}

/**
 * FAIL for a documented refusal of a sweep (the adapter's COLLECT_REFUSALS, or FORBIDDEN: the
 * account's `transfers` capability); everything else follows errorOutcome (no answer: INCOMPLETE).
 */
function sweepOutcome(error) {
  const seen = failure(error);
  const code = seen.providerCode ?? seen.diagnostic?.providerCode;
  const said = `${seen.error}${seen.failureReason ? ` ${seen.failureReason}` : ''}${code ? ` ${code}` : ''}`;
  if (error?.name === 'PayoutRejectedError') return ['FAIL', said];
  if (error?.name === 'PlatformRefusalError')
    return code === 'FORBIDDEN'
      ? ['FAIL', `${said} (the account's transfers capability)`]
      : ['INCOMPLETE', said];
  return errorOutcome(error);
}

/** Q6b's try: ₦50 back to TipMe as the account, before its `transfers` is asked for. */
async function sweepAttempt(ctx, facts) {
  const account = facts.accountId;
  const attempt = {
    transfersStatus: facts.reads.afterPayments.capabilities.transfers ?? null,
  };
  ctx.step(
    `Q6b: a ₦${TRANSFER_MINOR / 100n} sweep back to TipMe while transfers is ${attempt.transfersStatus ?? 'absent'}`,
  );
  ctx.statuses.delete('POST /v1/transfers');
  try {
    const sent = await ctx.provider.collectToPlatform({
      accountRef: account,
      amountMinor: TRANSFER_MINOR,
      currency: 'NGN',
      idempotencyKey: `${ctx.runId}.old.sweep-before-capabilities`,
      description: 'TipMe move check',
    });
    attempt.accepted = true;
    attempt.transfer = { id: sent.transferRef, status: sent.status };
    ctx.result.created.transfers.push(sent.transferRef);
  } catch (error) {
    attempt.accepted = false;
    attempt.error = failure(error);
    attempt.outcome = sweepOutcome(error);
  }
  attempt.httpStatus = ctx.statuses.get('POST /v1/transfers') ?? null;
  ctx.fact(
    attempt.accepted
      ? `ACCEPTED: ${attempt.transfer.id} ${attempt.transfer.status}`
      : `not made (HTTP ${attempt.httpStatus ?? 'none'}): ${attempt.outcome[1]}`,
  );
  return attempt;
}

/** Q6b's verdict from the try made inside Q1-old, or why there was none. */
function sweepWithoutTransfersVerdict(old) {
  const attempt = old.sweepWithoutTransfers;
  if (attempt) {
    if (attempt.accepted)
      return [
        'PASS',
        `answered: ACCEPTED although transfers was ${attempt.transfersStatus} (${attempt.transfer.id} ${attempt.transfer.status})`,
        attempt,
      ];
    if (attempt.outcome[0] === 'FAIL')
      return [
        'PASS',
        `answered: refused, ${attempt.outcome[1]} (HTTP ${attempt.httpStatus ?? 'none'}), while transfers was ${attempt.transfersStatus}; TipMe's adapter documents this refusal (PlatformRefusalError) as the account's transfers capability (collectToPlatform, packages/payments/src/provider.ts)`,
        attempt,
      ];
    return [
      'INCOMPLETE',
      `not answered: ${attempt.outcome[1]} (HTTP ${attempt.httpStatus ?? 'none'})`,
      attempt,
    ];
  }
  if (old.reads?.afterPayments?.capabilities.transfers === 'active')
    return [
      'NOT TESTABLE',
      'not testable in sandbox: the merchant-only account already showed transfers active, and "Sandbox grants capabilities at once"',
      {},
    ];
  return [
    'INCOMPLETE',
    `Q1-old did not get that far (${old.outcome?.[0] ?? 'not run'})`,
    {},
  ];
}

/** Q6: the Q1-old account's available balance, less ₦100, back to TipMe as the account. */
async function sweepBack(ctx, old) {
  const facts = {};
  // The latest read: after the capability request, or after the payments when none was needed.
  const latest = old.reads?.afterRequest ?? old.reads?.afterPayments;
  if (latest?.capabilities.transfers !== 'active')
    return [
      'INCOMPLETE',
      `Q1-old did not reach an active transfers capability (${old.outcome?.[0] ?? 'not run'}); no sweep was sent`,
      facts,
    ];
  const account = old.accountId;
  ctx.step(
    `Q6: sweeping ${account} back to TipMe (destination "self"), keeping ₦${SWEEP_BUFFER_MINOR / 100n}`,
  );
  try {
    facts.balances = { before: await ctx.readBalances(account) };
    const available = BigInt(facts.balances.before.availableMinor ?? '0');
    facts.amountMinor = String(available - SWEEP_BUFFER_MINOR);
    if (available <= SWEEP_BUFFER_MINOR)
      return [
        'INCOMPLETE',
        `the account holds ${shownMinor(available)}, not more than the ₦${SWEEP_BUFFER_MINOR / 100n} buffer; no sweep was sent`,
        facts,
      ];
    const platformNgn = async () => {
      try {
        const rows = await ctx.provider.platformBalances();
        const ngn = rows.find((row) => row.currency === 'NGN');
        return ngn ? ngn.availableMinor : null;
      } catch {
        return null;
      }
    };
    const platformBefore = await platformNgn();
    ctx.statuses.delete('POST /v1/transfers');
    try {
      const sent = await ctx.provider.collectToPlatform({
        accountRef: account,
        amountMinor: available - SWEEP_BUFFER_MINOR,
        currency: 'NGN',
        idempotencyKey: `${ctx.runId}.old.sweep`,
        description: 'TipMe move check sweep',
      });
      facts.transfer = { id: sent.transferRef, status: sent.status };
      ctx.result.created.transfers.push(sent.transferRef);
      ctx.fact(`sweep ${sent.transferRef}: ${sent.status}`);
    } catch (error) {
      facts.transfer = {
        error: failure(error),
        httpStatus: ctx.statuses.get('POST /v1/transfers') ?? null,
      };
      try {
        facts.transfer.balancesAfter = await ctx.readBalances(account);
      } catch (readError) {
        facts.transfer.balancesAfterError = failure(readError);
      }
      const [outcome, said] = sweepOutcome(error);
      const now = facts.transfer.balancesAfter
        ? `; account now ${describeBalances(facts.transfer.balancesAfter)}`
        : '';
      ctx.fact(`sweep not made: ${said}${now}`);
      return [
        outcome,
        `the sweep was ${outcome === 'FAIL' ? 'refused' : 'not answered'}: ${said} (HTTP ${facts.transfer.httpStatus ?? 'none'})${now}`,
        facts,
      ];
    }
    const expected = String(-(available - SWEEP_BUFFER_MINOR));
    let after = await ctx.readBalances(account);
    for (
      let retry = 0;
      retry < 3 &&
      difference(facts.balances.before, after, 'availableMinor') !== expected;
      retry += 1
    ) {
      await ctx.wait(SETTLE_MS);
      after = await ctx.readBalances(account);
    }
    facts.balances.after = after;
    facts.balanceChange = {
      availableMinor: difference(
        facts.balances.before,
        after,
        'availableMinor',
      ),
      pendingMinor: difference(facts.balances.before, after, 'pendingMinor'),
      reserveMinor: difference(facts.balances.before, after, 'reserveMinor'),
      expectedAvailableMinor: expected,
    };
    const platformAfter = await platformNgn();
    facts.platformChangeMinor =
      platformBefore === null || platformAfter === null
        ? null
        : String(platformAfter - platformBefore);
    ctx.fact(
      `account ${describeBalances(after)}; TipMe's NGN changed by ${facts.platformChangeMinor === null ? 'an unreadable amount' : naira(BigInt(facts.platformChangeMinor))}`,
    );
    const c = facts.balanceChange;
    const platform = `TipMe's NGN available ${facts.platformChangeMinor === null ? 'unreadable' : naira(BigInt(facts.platformChangeMinor))} (expected ${naira(available - SWEEP_BUFFER_MINOR)}; reported, not checked)`;
    if (c.availableMinor !== expected && facts.transfer.status !== 'paid')
      return [
        'INCOMPLETE',
        `sweep ${facts.transfer.id} still ${facts.transfer.status} after the re-reads; ${platform}`,
        facts,
      ];
    const problems = [];
    if (c.availableMinor !== expected)
      problems.push(
        `available moved by ${c.availableMinor === null ? 'an unreadable amount' : naira(BigInt(c.availableMinor))}, not ${naira(BigInt(expected))}`,
      );
    if (c.pendingMinor !== '0')
      problems.push(`pending moved by ${c.pendingMinor ?? '?'} kobo`);
    if (c.reserveMinor !== '0')
      problems.push(`reserve moved by ${c.reserveMinor ?? '?'} kobo`);
    return problems.length
      ? ['FAIL', `${problems.join('; ')}; ${platform}`, facts]
      : [
          'PASS',
          `sweep ${facts.transfer.id} ${facts.transfer.status}; account available ${naira(BigInt(c.availableMinor))}, now ${shownMinor(after.availableMinor)}; ${platform}`,
          facts,
        ];
  } catch (error) {
    facts.error = failure(error);
    ctx.broke();
    return [
      'INCOMPLETE',
      `a read broke part-way: ${errorOutcome(error)[1]}`,
      facts,
    ];
  }
}

/** Q8: what the partner says still keeps the Q1-old account open after the sweep. Never deletes. */
async function closureCheck(ctx, old, q6) {
  if (!q6[2].transfer)
    return [
      'INCOMPLETE',
      'no sweep was sent (see Q6), so no closure check',
      {},
    ];
  ctx.step(
    `Q8: the closure check on ${old.accountId} (read only; nothing is deleted)`,
  );
  try {
    const facts = await ctx.readClosureCheck(old.accountId);
    ctx.fact(
      `can_close: ${facts.canClose}; blockers [${facts.blockers.join(', ')}]`,
    );
    return [
      'PASS',
      `answered: can_close ${facts.canClose}, blockers [${facts.blockers.join(', ')}]`,
      facts,
    ];
  } catch (error) {
    return [
      'INCOMPLETE',
      `the closure check was not answered: ${errorOutcome(error)[1]}`,
      { error: failure(error) },
    ];
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await main();
}
