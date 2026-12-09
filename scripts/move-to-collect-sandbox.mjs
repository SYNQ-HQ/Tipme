#!/usr/bin/env node
// Moving a person from "Account collects" to "You collect" (spec 2026-12-09, §4.3 and Appendix A):
// a MANUAL, opt-in check, run by the owner, of what the payment partner's SANDBOX does with an
// account made the way TipMe makes direct accounts today. Never run by CI or `pnpm test` (this is
// not a test file; scripts/move-to-collect-sandbox.test.mjs drives it against a fake partner).
//
// Test money only. Every request goes to https://sandbox-api.bachs.io with an `sk_sandbox_` key,
// through one guarded fetch, or not at all. It refuses a production-looking environment. It never
// prints the key, an email, a name or a bank account number.
//
//   pnpm sandbox:move-check              the real run (builds @tipme/payments first)
//   pnpm sandbox:move-check --dry-run    prints every request it would send, sends none
//
// Options: --wait-minutes=N (how long it waits for the two checkouts to be paid, default 20, max
// 60) and --out-dir=<dir> (where the JSON result goes; default: the tipme-notes folder beside the
// repository). Full steps and what to send back: docs/runbooks/move-to-collect-sandbox-check.md.
//
// What it does, with TipMe's own adapter code (packages/payments) wherever TipMe has a method:
//   Q1  createRecipientAccount (merchant card collection + PAYOUT_CONFIGURATION), holdLocalCurrency,
//       setManualPayouts; two direct checkouts (initializePayment, with TipMe's share) for the owner
//       to pay with a test card; then reads the account (capabilities, configuration, requirements)
//       and its balances; if `transfers` is not active, asks for it (requestPayoutCapabilities:
//       POST /v1/accounts/{id}) and reads again; then sends a You collect transfer from TipMe's
//       balance (sendCollectTransfer) and reads the balances again.
//   Q2  not testable: the sandbox documents no way to open or lose a dispute (see Q2_DOCS).
//   Q3a not testable: the bank-name check does not run in the sandbox (see Q3A_DOCS).
//   Q3b the partner's documented sandbox test bank added twice to the same account
//       (addPayoutDestination, two different idempotency keys): the same destination id, or a new one?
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

// Test money: two ₦1,000 tips, TipMe's ₦50 share on each (5%), and ₦50 sent back to the account.
const TIP_MINOR = 100_000n;
const TIPME_SHARE_MINOR = 5_000n;
const TRANSFER_MINOR = 5_000n;
const PAYMENTS = 2;
const POLL_MS = 10_000;
const SETTLE_MS = 3_000;
const DEFAULT_WAIT_MINUTES = 20;
const REQUEST_TIMEOUT_MS = 15_000;
const RETURN_URL = 'https://usetipme.xyz/tip/sandbox';
// https://docs.bachs.io/connect/testing.md, sandbox withdrawals: `bank_transfer` completed is
// `bank_code: "999"`, `account_number: "0001112223"`. Public test values, still never printed.
const TEST_BANK = { bankCode: '999', accountNumber: '0001112223' };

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

/** Every request goes to the sandbox origin, or not at all. */
export function sandboxOnlyFetch(fetchImpl) {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== SANDBOX_ORIGIN)
      return Promise.reject(
        new Error(`refused: ${url.origin} is not the sandbox`),
      );
    return fetchImpl(url, init);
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
  let account = null;
  let received = 0n;
  let n = 0;
  const reply = (status, body) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  return async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const u = new URL(String(url));
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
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
      account = {
        id: 'acct_DRYRUN',
        country: 'NG',
        is_active: true,
        balance_currencies: ['USD'],
        configuration: body.configuration,
        capabilities: Object.fromEntries(
          ['ngn_card_collection', 'bank_transfer', 'payouts', 'transfers'].map(
            (c) => [c, { status: 'active', requested: true }],
          ),
        ),
        responsibilities: { fees: { collector: 'platform' } },
        requirements: { currently_due: [], eventually_due: [], past_due: [] },
      };
      return reply(201, account);
    }
    if (path.startsWith('/v1/accounts/') && account) {
      if (method === 'POST' && body?.balance_currencies)
        account.balance_currencies = ['USD', 'NGN'];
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
    if (path.startsWith('/v1/checkout-sessions/'))
      return reply(200, {
        checkout_id: path.split('/').pop(),
        status: 'completed',
        payment_status: 'paid',
        amount: '1000.00',
        currency: 'NGN',
        charge: { payment_id: 'pay_DRYRUN' },
      });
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
            available_balance:
              headerOf(init.headers, 'X-Account-Id') && received
                ? shownMinor(received)
                : '0.00',
            pending_balance: '0.00',
            reserve_balance: '0.00',
          },
        ],
      });
    if (method === 'POST' && path === '/v1/transfers') {
      received += minorOf(body.amount) ?? 0n;
      return reply(201, {
        id: 'tr_DRYRUN',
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

const MONEY = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;
/** The partner's decimal string in kobo, signed; null when it isn't one. */
function minorOf(value) {
  const match = typeof value === 'string' ? MONEY.exec(value.trim()) : null;
  if (!match) return null;
  const minor =
    BigInt(match[2]) * 100n + BigInt((match[3] ?? '0').padEnd(2, '0'));
  return match[1] ? -minor : minor;
}
const naira = (minor) => {
  const sign = minor < 0n ? '-' : '+';
  const abs = minor < 0n ? -minor : minor;
  return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
};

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

/**
 * Runs the check. Returns the exit code: 0 when it ran (whatever the verdicts), 1 when it broke
 * part-way, 2 when it refused to start. Every dependency is injectable for the tests.
 */
export async function main({
  argv = process.argv.slice(2),
  env = process.env,
  fetchImpl = globalThis.fetch,
  loadPayments = () =>
    import(new URL('../packages/payments/dist/index.js', import.meta.url).href),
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
  const provider = payments.createBachsProvider({
    apiKey: key,
    environment: 'sandbox',
    fetchImpl: guarded,
    timeoutMs: REQUEST_TIMEOUT_MS,
    onNote: () => {},
  });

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
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
  const readAccount = async (account) =>
    accountFacts(await raw(`/v1/accounts/${encodeURIComponent(account)}`));
  const readBalances = async (account) =>
    balanceFacts(await raw('/v1/balances', account));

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
  const step = (text) => stdout(`\n== ${text}`);
  const fact = (text) => stdout(`   ${text}`);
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

  // Q2 and Q3a: answered by the partner's docs, so nothing is sent for them.
  const q2 = {
    title: 'a transfer into an account with a negative balance',
    facts: { docs: Q2_DOCS },
  };
  const q3a = {
    title: 'the bank-name check when adding a destination',
    facts: { docs: Q3A_DOCS },
  };

  let account = null;
  const q1Facts = { account: {}, capabilityRequest: null };
  let q1Outcome = null;
  let q3b = null;
  try {
    step('Q1 1/6: a direct account, made the way TipMe makes one today');
    try {
      const created = await provider.createRecipientAccount({
        contactEmail: `sandbox+${runId}@usetipme.xyz`,
        country: 'NG',
        displayName: runId,
        entityType: 'individual',
        idempotencyKey: `${runId}.account`,
      });
      account = created.accountReference;
      result.created.accounts.push(account);
      fact(`account ${account}`);
      // As apps/api/src/profiles/payment-accounts.controller.ts does after a create.
      if (created.holdsLocalCurrency === false)
        await provider.holdLocalCurrency(account);
      // As the payout setup does (packages/database/src/operations/payout-destinations.ts).
      try {
        await provider.setManualPayouts(account);
        fact('manual payouts set (as TipMe sets them)');
      } catch (error) {
        fact(`manual payouts not set: ${JSON.stringify(failure(error))}`);
      }
      q1Facts.account.afterSetup = await readAccount(account);
      describeAccount(fact, q1Facts.account.afterSetup);
    } catch (error) {
      q1Facts.createError = failure(error);
      q1Outcome = [
        'FAIL',
        `the account could not be made or read: ${JSON.stringify(failure(error))}`,
      ];
    }

    // Q3b runs before the payments, so it is answered even if nobody pays.
    step('Q3b: the same test bank account added twice to that account');
    q3b = account
      ? await sameBankTwice(provider, raw, account, runId, result, fact)
      : ['FAIL', 'no account to add it to (see Q1)', {}];

    if (!q1Outcome) {
      step(
        `Q1 2/6: ${PAYMENTS} direct checkouts on the account, for you to pay`,
      );
      const checkouts = [];
      for (let i = 1; i <= PAYMENTS; i += 1) {
        const started = await provider.initializePayment({
          attemptId: randomUUID(),
          amountMinor: TIP_MINOR,
          currency: 'NGN',
          recipientAccountReference: account,
          tipmeShareMinor: TIPME_SHARE_MINOR,
          successUrl: RETURN_URL,
          cancelUrl: RETURN_URL,
          idempotencyKey: `${runId}.checkout.${i}`,
          paymentMethods: ['card'],
        });
        checkouts.push(started.providerReference);
        result.created.checkouts.push(started.providerReference);
        fact(`checkout ${i}: ${started.checkoutUrl}`);
      }
      stdout(
        `\n>> Open each link above and pay it with a sandbox test card (any number except the decline numbers in https://docs.bachs.io/integrate/sandbox.md#test-payment-outcomes). Waiting up to ${waitMinutes} min.`,
      );

      const paid = await waitForPayments(provider, checkouts, {
        polls: Math.ceil((waitMinutes * 60_000) / POLL_MS),
        wait,
      });
      q1Facts.payments = paid;
      if (paid.paid < PAYMENTS) {
        q1Outcome = [
          'INCOMPLETE',
          `${paid.paid} of ${PAYMENTS} checkouts paid within ${waitMinutes} min (${paid.failed} expired or failed); nothing was transferred. Run it again and pay both links.`,
        ];
      } else {
        fact(`both checkouts paid`);
        await wait(SETTLE_MS);
        step('Q1 3/6: the account and its balances after the payments');
        q1Facts.account.afterPayments = await readAccount(account);
        describeAccount(fact, q1Facts.account.afterPayments);
        let before = await readBalances(account);
        q1Facts.balances = { afterPayments: before };
        fact(`balances ${describeBalances(before)}`);

        if (q1Facts.account.afterPayments.capabilities.transfers !== 'active') {
          step(
            'Q1 4/6: `transfers` is not active: asking for it (POST /v1/accounts/{id})',
          );
          q1Facts.capabilityRequest = await askForTransfers(
            provider,
            account,
            statuses,
            readAccount,
            readBalances,
            q1Facts,
            before,
            fact,
          );
          before = q1Facts.balances.afterRequest ?? before;
        } else step('Q1 4/6: `transfers` is already active: no request needed');

        step(
          'Q1 5/6: a You collect transfer from TipMe’s balance to the account',
        );
        try {
          const platform = await provider.platformBalances();
          const ngn = platform.find((row) => row.currency === 'NGN');
          q1Facts.platformAvailableMinorBefore = ngn
            ? String(ngn.availableMinor)
            : null;
          fact(
            `TipMe's NGN available before: ${ngn ? shownMinor(ngn.availableMinor) : 'not listed'}`,
          );
        } catch (error) {
          q1Facts.platformBalanceError = failure(error);
        }
        try {
          const sent = await provider.sendCollectTransfer({
            accountRef: account,
            amountMinor: TRANSFER_MINOR,
            currency: 'NGN',
            idempotencyKey: `${runId}.transfer`,
          });
          q1Facts.transfer = { id: sent.transferRef, status: sent.status };
          result.created.transfers.push(sent.transferRef);
          fact(`transfer ${sent.transferRef}: ${sent.status}`);
        } catch (error) {
          q1Facts.transfer = {
            error: failure(error),
            httpStatus: statuses.get('POST /v1/transfers') ?? null,
          };
          fact(`transfer refused: ${JSON.stringify(q1Facts.transfer)}`);
        }

        if (q1Facts.transfer.id) {
          step('Q1 6/6: the balances after the transfer');
          let after = await readBalances(account);
          for (
            let retry = 0;
            retry < 3 &&
            difference(before, after, 'availableMinor') !==
              String(TRANSFER_MINOR);
            retry += 1
          ) {
            await wait(SETTLE_MS);
            after = await readBalances(account);
          }
          q1Facts.balances.afterTransfer = after;
          q1Facts.balanceChange = {
            availableMinor: difference(before, after, 'availableMinor'),
            pendingMinor: difference(before, after, 'pendingMinor'),
            reserveMinor: difference(before, after, 'reserveMinor'),
            expectedAvailableMinor: String(TRANSFER_MINOR),
          };
          fact(`balances ${describeBalances(after)}`);
        }
        q1Outcome = classifyQ1(q1Facts);
      }
    }
  } catch (error) {
    q1Facts.error = failure(error);
    q1Outcome ??= [
      'FAIL',
      `the check broke part-way: ${JSON.stringify(failure(error))}`,
    ];
    q3b ??= [
      'FAIL',
      `the check broke before it: ${JSON.stringify(failure(error))}`,
      {},
    ];
  }

  step('Verdicts');
  verdict(
    'Q1',
    'a direct account takes payments, then a platform → account transfer',
    q1Outcome[0],
    q1Outcome[1],
    q1Facts,
  );
  verdict(
    'Q2',
    q2.title,
    'NOT TESTABLE',
    'not testable in sandbox: the partner documents no way to open or lose a dispute, and nothing else can take an account below zero. Asked in writing (Appendix A, Q2).',
    q2.facts,
  );
  verdict(
    'Q3a',
    q3a.title,
    'NOT TESTABLE',
    'not testable in sandbox: "The check does not run in the sandbox." Asked in writing (Appendix A, Q3).',
    q3a.facts,
  );
  verdict('Q3b', 'the same bank account added twice', q3b[0], q3b[1], q3b[2]);

  step(
    dryRun
      ? `Would be made in the sandbox (tagged ${runId}; nothing deleted)`
      : `Made in the sandbox (all tagged ${runId}; nothing deleted)`,
  );
  fact(`accounts: ${result.created.accounts.join(', ') || 'none'}`);
  fact(`checkouts: ${result.created.checkouts.join(', ') || 'none'}`);
  fact(
    `payout destinations: ${result.created.payoutDestinations.join(', ') || 'none'}`,
  );
  fact(`transfers: ${result.created.transfers.join(', ') || 'none'}`);
  stdout('\nWhat the sandbox cannot show, even on a PASS:');
  for (const limit of SANDBOX_LIMITS) fact(`- ${limit}`);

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
  return q1Facts.error ? 1 : 0;
}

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

/** Kobo as naira with no plus sign, for a balance rather than a change. */
const shownMinor = (minor) => naira(BigInt(minor)).replace(/^\+/, '');

function describeBalances(b) {
  const show = (v) => (v === null ? '?' : shownMinor(v));
  return `NGN available ${show(b.availableMinor)}, pending ${show(b.pendingMinor)}, reserve ${show(b.reserveMinor)}${b.ngnListed ? '' : ' (NGN not listed)'}`;
}

async function sameBankTwice(provider, raw, account, runId, result, fact) {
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
      const listed = await raw('/v1/payouts/destinations', account);
      const items = Array.isArray(listed)
        ? listed
        : (listed?.items ?? listed?.data ?? null);
      listedCount = Array.isArray(items) ? items.length : null;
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
    return [
      'FAIL',
      `adding the test bank was refused: ${JSON.stringify(failure(error))}`,
      { error: failure(error) },
    ];
  }
}

async function waitForPayments(provider, checkouts, { polls, wait }) {
  const state = new Map(checkouts.map((ref) => [ref, 'open']));
  let lastError = null;
  for (let poll = 1; poll <= polls; poll += 1) {
    for (const ref of checkouts) {
      if (state.get(ref) !== 'open') continue;
      try {
        const read = await provider.verifyTransaction(ref, {
          platformFeeMinor: TIPME_SHARE_MINOR,
        });
        if (read.status === 'succeeded' || read.collected === true)
          state.set(ref, 'paid');
        else if (read.status === 'failed') state.set(ref, 'failed');
      } catch (error) {
        lastError = failure(error);
      }
    }
    if ([...state.values()].every((s) => s !== 'open')) break;
    if (poll < polls) await wait(POLL_MS);
  }
  const count = (s) => [...state.values()].filter((v) => v === s).length;
  return {
    paid: count('paid'),
    failed: count('failed'),
    ...(lastError ? { lastReadError: lastError } : {}),
  };
}

async function askForTransfers(
  provider,
  account,
  statuses,
  readAccount,
  readBalances,
  q1Facts,
  balancesBefore,
  fact,
) {
  const before = q1Facts.account.afterPayments;
  let httpOutcome = 'accepted';
  let error = null;
  try {
    // TipMe's own request: { configuration: PAYOUT_CONFIGURATION } (packages/payments/src/bachs/payouts.ts).
    await provider.requestPayoutCapabilities(account);
  } catch (caught) {
    httpOutcome = 'refused';
    error = failure(caught);
  }
  const httpStatus = statuses.get(`POST /v1/accounts/${account}`) ?? null;
  const after = await readAccount(account);
  const balances = await readBalances(account);
  q1Facts.account.afterRequest = after;
  q1Facts.balances.afterRequest = balances;
  const switchedOff = Object.entries(before.capabilities)
    .filter(
      ([name, status]) =>
        status === 'active' && after.capabilities[name] !== 'active',
    )
    .map(([name]) => name);
  const request = {
    httpOutcome,
    httpStatus,
    ...(error ? { error } : {}),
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
    transfersAfter: after.capabilities.transfers ?? null,
    balancesUnchanged: sameBalances(balancesBefore, balances),
  };
  fact(
    `request ${httpOutcome}${httpStatus ? ` (HTTP ${httpStatus})` : ''}${error ? ` ${JSON.stringify(error)}` : ''}`,
  );
  describeAccount(fact, after);
  fact(
    `balances ${describeBalances(balances)}${request.balancesUnchanged ? ' (unchanged)' : ' (CHANGED)'}`,
  );
  return request;
}

/** Q1's verdict from what was seen. */
function classifyQ1(facts) {
  const after = facts.account.afterRequest ?? facts.account.afterPayments;
  const recipient = after.recipientApplied
    ? 'recipient applied'
    : 'recipient NOT applied';
  const request = facts.capabilityRequest;
  const problems = [];
  if (request) {
    if (request.httpOutcome !== 'accepted')
      problems.push(
        `asking for transfers was refused ${JSON.stringify(request.error)}`,
      );
    if (request.newCurrentlyDue.length || request.newPastDue.length)
      problems.push(
        `asking for transfers added due-now fields [${[...request.newCurrentlyDue, ...request.newPastDue].join(', ')}]`,
      );
    if (request.newRestricting.length)
      problems.push(
        `new restricting fields [${request.newRestricting.join(', ')}]`,
      );
    if (request.switchedOff.length)
      problems.push(
        `capabilities switched off: ${request.switchedOff.join(', ')}`,
      );
    if (!request.balancesUnchanged)
      problems.push('the request changed the balances');
  }
  if (facts.transfer?.error) {
    const { error, httpStatus } = facts.transfer;
    const code = `${error.providerCode ?? error.error}${httpStatus ? ` (HTTP ${httpStatus})` : ''}`;
    if (error.reason === 'insufficient')
      return [
        'INCOMPLETE',
        `TipMe's own sandbox balance could not cover the ₦${TRANSFER_MINOR / 100n} transfer: ${code}. Top it up (pay a TipMe checkout) and run again.`,
      ];
    problems.unshift(`the transfer was refused: ${code}`);
  } else {
    const change = facts.balanceChange;
    if (change.availableMinor !== change.expectedAvailableMinor)
      problems.push(
        `available moved by ${change.availableMinor === null ? 'an unreadable amount' : naira(BigInt(change.availableMinor))}, not +${TRANSFER_MINOR / 100n}.00`,
      );
    if (change.pendingMinor !== '0')
      problems.push(`pending moved by ${change.pendingMinor ?? '?'} kobo`);
    if (change.reserveMinor !== '0')
      problems.push(`reserve moved by ${change.reserveMinor ?? '?'} kobo`);
  }
  const transfers = request
    ? `transfers was ${facts.account.afterPayments.capabilities.transfers ?? 'absent'}, asked for it: now ${request.transfersAfter ?? 'absent'}, new eventually_due [${request.newEventuallyDue.join(', ')}]`
    : 'transfers active from creation';
  if (problems.length)
    return ['FAIL', `${problems.join('; ')}; ${transfers}; ${recipient}`];
  const c = facts.balanceChange;
  return [
    'PASS',
    `transfer ${facts.transfer.id} ${facts.transfer.status}; account available ${naira(BigInt(c.availableMinor))}, pending ${naira(BigInt(c.pendingMinor))}, reserve ${naira(BigInt(c.reserveMinor))}; ${transfers}; ${recipient}`,
  ];
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await main();
}
