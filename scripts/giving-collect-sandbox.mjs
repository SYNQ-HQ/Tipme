#!/usr/bin/env node
// TipMe Giving, You collect gifts (phase 2 slice 1): a MANUAL, opt-in check, run by the owner, of
// what the payment partner's SANDBOX does with a gift checkout on TipMe's own account. Never run by
// CI or `pnpm test` (this is not a test file; scripts/giving-collect-sandbox.test.mjs drives it
// against a fake partner). Runbook: docs/runbooks/giving-collect-sandbox-check.md.
//
// Test money only. Every request goes to https://sandbox-api.bachs.io with an `sk_sandbox_` key,
// through one guarded fetch (no redirects, a 15 s timeout on each), or not at all. It refuses a
// production-looking environment and NODE_TLS_REJECT_UNAUTHORIZED=0. It never prints the key, a
// name, an email or a bank number; the result file holds ids, statuses and amounts only.
//
//   pnpm sandbox:giving-check              the real run (builds @tipme/payments first)
//   pnpm sandbox:giving-check --dry-run    prints every request it would send, sends none (also builds)
//
// Options: --wait-minutes=N (how long it waits for the owner to pay, default 15, max 60) and
// --out-dir=<dir> (where the JSON goes; default: the tipme-notes folder beside the repository).
//
// It uses TipMe's own adapter (initializeCollectCheckout, verifyTransaction) with made-up gift ids:
//   G1  a ₦6,000 gift checkout (reference = the gift id, key tipme-gift-<id>, bank transfer + card).
//   G2  the same key again gives the same checkout.
//   G3  a ₦2,000 checkout with bank transfer only: the partner's read of the session lists only it.
//   G4  the owner pays G1 by card: the read-back has what confirmGift and bookGiftPayment need.
//   G5  if the sandbox offers a test bank transfer, the owner pays G3: method NGN_BANK_TRANSFER.
//   G6  TipMe's sandbox platform balance before and after: reported, not checked.
// Verdicts: FAIL only for a documented refusal or a wrong result; anything that stops a check
// without an answer is INCOMPLETE; what the sandbox cannot show is NOT TESTABLE.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  SANDBOX_ORIGIN,
  sandboxOnlyFetch,
} from './move-to-collect-sandbox.mjs';

export { SANDBOX_ORIGIN, sandboxOnlyFetch };

const NAME = 'giving-collect-sandbox';
const USER_AGENT = 'TipMe/1.0 (+https://usetipme.xyz)';
const DRY_RUN_KEY = 'sk_sandbox_dry_run_placeholder';
const REQUEST_TIMEOUT_MS = 15_000;
const POLL_MS = 10_000;
const BANK_GRACE_POLLS = 6;
const DEFAULT_WAIT_MINUTES = 15;
const SUCCESS_URL = 'https://usetipme.xyz/give/sandbox-check/thanks';
const CANCEL_URL = 'https://usetipme.xyz/give/sandbox-check';
// Made-up gifts: ₦6,000 by card (the staging click-through's amount) and ₦2,000 by bank transfer.
export const GIFT_MINOR = 600_000n;
export const BANK_GIFT_MINOR = 200_000n;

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

const headerOf = (headers, name) => {
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const found = Object.keys(headers).find(
    (k) => k.toLowerCase() === name.toLowerCase(),
  );
  return found ? headers[found] : undefined;
};

/** The partner's decimal string in kobo, or null when it isn't one. */
function minorOf(value) {
  const match =
    typeof value === 'string'
      ? /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value)
      : null;
  if (!match) return null;
  const minor =
    BigInt(match[2]) * 100n + BigInt((match[3] ?? '0').padEnd(2, '0'));
  return match[1] ? -minor : minor;
}

/** A partner code or field name, or null: anything that isn't a short identifier is dropped. */
const identifier = (value) =>
  typeof value === 'string' && /^[\w.:-]{1,80}$/.test(value) ? value : null;

/** Names, refusal reasons and partner codes only: never a message, a request or the key. */
function failure(error) {
  return {
    error: error?.name ?? 'Error',
    ...(error?.providerCode ? { providerCode: error.providerCode } : {}),
    ...(error?.statusCode ? { statusCode: error.statusCode } : {}),
  };
}

/**
 * FAIL only for a documented refusal (the partner answering 400 or 422 about the request itself);
 * everything else (no answer, a timeout, the key, rate limits, 5xx) is INCOMPLETE.
 */
function errorOutcome(error) {
  const seen = failure(error);
  const said = `${seen.error}${seen.providerCode ? ` ${seen.providerCode}` : ''}${seen.statusCode ? ` (HTTP ${seen.statusCode})` : ''}`;
  const refused =
    error?.name === 'BachsApiError' &&
    (seen.statusCode === 400 || seen.statusCode === 422) &&
    !['UNAUTHORIZED', 'FORBIDDEN', 'TOO_MANY_REQUESTS'].includes(
      seen.providerCode ?? '',
    );
  return [refused ? 'FAIL' : 'INCOMPLETE', said];
}

/** What confirmGift and bookGiftPayment read: a paid card gift of exactly ₦6,000. */
export function checkPaidCardRead(read, { unrecognised = false } = {}) {
  const facts = {
    status: read.status,
    amountMinor: String(read.amountMinor),
    currency: read.currency,
    feeMinor: String(read.feeMinor),
    method: read.method ?? null,
    chargeReference: read.chargeReference ?? null,
  };
  const wrong = [];
  if (read.amountMinor !== GIFT_MINOR) wrong.push('the amount is not 600000');
  if (read.currency !== 'NGN') wrong.push('the currency is not NGN');
  if (!(read.feeMinor > 0n)) wrong.push('no fee');
  // No method is a warning, not a failure: a gift still books without one (11 Dec sandbox runs).
  if ((read.method && read.method !== 'NGN_CARD') || unrecognised)
    wrong.push(
      read.method
        ? 'the method is not NGN_CARD'
        : 'the partner gave a method TipMe does not recognise',
    );
  if (!read.chargeReference) wrong.push('no charge reference');
  if (wrong.length)
    return ['FAIL', `the read-back is paid but ${wrong.join(', ')}`, facts];
  return read.method
    ? [
        'PASS',
        'paid: amount 600000 NGN, a fee, method NGN_CARD, a charge reference',
        facts,
      ]
    : [
        'PASS',
        'paid: amount 600000 NGN, a fee, a charge reference; warning: the partner gave no method',
        facts,
      ];
}

/** The same for the ₦2,000 bank transfer gift (G5). */
export function checkPaidBankRead(read, { unrecognised = false } = {}) {
  const facts = {
    status: read.status,
    amountMinor: String(read.amountMinor),
    currency: read.currency,
    method: read.method ?? null,
  };
  const amountRight =
    read.amountMinor === BANK_GIFT_MINOR && read.currency === 'NGN';
  if (amountRight && !read.method && !unrecognised)
    return [
      'NOT TESTABLE',
      'paid: amount 200000 NGN, but the partner gave no method',
      facts,
    ];
  if (amountRight && !read.method && unrecognised)
    return [
      'FAIL',
      'the read-back is paid but the partner gave a method TipMe does not recognise',
      facts,
    ];
  return amountRight && read.method === 'NGN_BANK_TRANSFER'
    ? ['PASS', 'paid: amount 200000 NGN, method NGN_BANK_TRANSFER', facts]
    : [
        'FAIL',
        'the read-back is paid but not 200000 NGN by NGN_BANK_TRANSFER',
        facts,
      ];
}

const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const FIELD_DEPTH = 4;
const FIELD_LIMIT = 200;
// A long digit run is more likely data (an account or phone number) than a field name.
const DATA_LIKE = /\d{6,}/;
// Maps whose keys are the merchant's own data: named, never opened.
const OPAQUE = new Set(['metadata']);

/**
 * The field names of a partner record, nested as dotted paths (`a.b`, `list[]`, `list[].c`),
 * sorted. Names only, never values. A name that does not look like a field name (it might be
 * data, such as an email used as a key) is left out.
 */
export function fieldNames(record) {
  const names = new Set();
  const walk = (value, prefix, depth) => {
    if (depth > FIELD_DEPTH || value === null || typeof value !== 'object')
      return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, prefix, depth);
      return;
    }
    for (const [key, inner] of Object.entries(value)) {
      if (!FIELD_NAME.test(key) || DATA_LIKE.test(key)) continue;
      const path = prefix ? `${prefix}.${key}` : key;
      const name = Array.isArray(inner) ? `${path}[]` : path;
      names.add(name);
      if (!OPAQUE.has(key)) walk(inner, name, depth + 1);
    }
  };
  walk(record, '', 1);
  return [...names].sort().slice(0, FIELD_LIMIT);
}

/** Which of card and bank transfer a session read lists, or null when it lists none. */
export function listedMethods(session) {
  const raw = session?.payment_method_types ?? session?.payment_methods;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const names = raw.map((m) => String(m?.type ?? m).toUpperCase());
  return {
    bank: names.some((n) => n.includes('BANK')),
    card: names.some((n) => n.includes('CARD')),
    other: names.some((n) => !n.includes('BANK') && !n.includes('CARD')),
  };
}

const PRIVATE_FIELD =
  /^(contact_email|email|account_number|account_name|first_name|last_name|phone_number|name)$/;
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
  const bykey = new Map();
  const sessions = new Map();
  const reply = (status, body) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  return async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const u = new URL(String(url));
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    const idem = headerOf(init.headers, 'Idempotency-Key');
    print(
      `DRY RUN  ${method} ${u.pathname}${idem ? `  [Idempotency-Key: ${idem}]` : ''}`,
    );
    if (body) print(`         body ${JSON.stringify(redacted(body))}`);
    if (method === 'POST' && u.pathname === '/v1/checkout-sessions') {
      if (!bykey.has(idem)) {
        const id = `cs_DRYRUN_${bykey.size + 1}`;
        bykey.set(idem, id);
        sessions.set(id, {
          checkout_id: id,
          checkout_url: `https://checkout.bachs.io/c/${id}`,
          status: 'open',
          amount: body.pricing.amount,
          currency: body.pricing.currency,
          payment_method_types: body.payment_method_types,
          expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
        });
      }
      return reply(201, sessions.get(bykey.get(idem)));
    }
    const session = /^\/v1\/checkout-sessions\/([^/]+)$/.exec(u.pathname);
    if (method === 'GET' && session && sessions.has(session[1]))
      return reply(200, sessions.get(session[1]));
    if (method === 'GET' && u.pathname === '/v1/balances')
      return reply(200, {
        balances: [
          {
            currency: 'NGN',
            available_balance: '0.00',
            pending_balance: '0.00',
            reserve_balance: '0.00',
          },
        ],
      });
    return reply(404, { error_code: 'NOT_FOUND' });
  };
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

const defaultLoadPayments = () =>
  import(new URL('../packages/payments/dist/index.js', import.meta.url).href);

/**
 * Runs the check. Returns the exit code: 0 when it ran (whatever the verdicts), 1 when a step
 * broke, 2 when it refused to start. Every dependency is injectable for the tests.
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
  const runId = `giftcheck-${stamp}`;
  const guarded = sandboxOnlyFetch(
    dryRun ? dryRunTransport(stdout) : fetchImpl,
  );
  const provider = payments.createBachsProvider({
    apiKey: key,
    environment: 'sandbox',
    fetchImpl: guarded,
    timeoutMs: REQUEST_TIMEOUT_MS,
    onNote: () => {},
  });
  const wait = dryRun ? async () => {} : sleep;

  /** A read the adapter has no method for, through the guard, with the adapter's own headers. */
  async function read(path) {
    const response = await guarded(new URL(path, SANDBOX_ORIGIN), {
      method: 'GET',
      headers: {
        authorization: `Bearer ${key}`,
        accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
    });
    let parsed = null;
    try {
      parsed = await response.json();
    } catch {
      // Not JSON: only the status is reported.
    }
    if (!response.ok)
      throw Object.assign(new Error('read refused'), {
        name: 'SandboxReadError',
        statusCode: response.status,
        ...(identifier(parsed?.error_code)
          ? { providerCode: identifier(parsed.error_code) }
          : {}),
      });
    return parsed && typeof parsed === 'object' && 'data' in parsed
      ? parsed.data
      : parsed;
  }
  const readSession = (ref) =>
    read(
      `/v1/checkout-sessions/${encodeURIComponent(ref.replace(/^platform:/, ''))}`,
    );
  const readBalance = async () => {
    const rows = (await read('/v1/balances'))?.balances;
    const ngn = Array.isArray(rows)
      ? rows.find((r) => r?.currency === 'NGN')
      : null;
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
  };

  const result = {
    check: NAME,
    run: runId,
    environment: 'sandbox',
    dryRun,
    startedAt: startedAt.toISOString(),
    checks: [],
    created: { checkouts: [], payments: [] },
  };
  let broke = false;
  const verdict = (id, title, outcome, summary, facts = {}) => {
    // A dry run's replies are canned, so they say nothing about the partner.
    const canned = dryRun && outcome !== 'NOT TESTABLE';
    const shown = canned ? 'DRY RUN' : outcome;
    const said = canned ? 'canned replies only, no verdict' : summary;
    result.checks.push({ id, title, outcome: shown, summary: said, facts });
    stdout(`${shown.padEnd(13)} ${id} ${title}: ${said}`);
  };
  const step = (text) => stdout(`\n== ${text}`);

  stdout(
    `${NAME}: ${dryRun ? 'DRY RUN, nothing is sent' : 'sandbox, test money only'}. Run ${runId}.`,
  );

  step('G6: TipMe sandbox balance before');
  let before = null;
  try {
    before = await readBalance();
    stdout(
      `   NGN available ${before.availableMinor}, pending ${before.pendingMinor}, reserve ${before.reserveMinor} (kobo)`,
    );
  } catch (error) {
    stdout(`   not read: ${errorOutcome(error)[1]}`);
  }

  const gift = (suffix, minor, methods) => ({
    id: `${runId}-${suffix}`,
    minor,
    methods,
  });
  const cardGift = gift('1', GIFT_MINOR, ['bank_transfer', 'card']);
  const bankGift = gift('2', BANK_GIFT_MINOR, ['bank_transfer']);
  const open = (g) =>
    provider.initializeCollectCheckout({
      attemptId: g.id,
      amountMinor: g.minor,
      currency: 'NGN',
      successUrl: SUCCESS_URL,
      cancelUrl: CANCEL_URL,
      idempotencyKey: `tipme-gift-${g.id}`,
      paymentMethods: g.methods,
    });

  step('G1: a ₦6,000 gift checkout on TipMe’s own account');
  let first = null;
  try {
    first = await open(cardGift);
    result.created.checkouts.push(first.providerReference);
    let session = null;
    try {
      session = await readSession(first.providerReference);
    } catch {
      // The read-back is a fact for the report; the create is the check.
    }
    verdict(
      'G1',
      'a ₦6,000 gift checkout is created',
      'PASS',
      `created ${first.providerReference} with key tipme-gift-${cardGift.id}`,
      {
        giftId: cardGift.id,
        providerReference: first.providerReference,
        amountMinor: String(GIFT_MINOR),
        status: identifier(session?.status),
      },
    );
  } catch (error) {
    const [outcome, said] = errorOutcome(error);
    verdict('G1', 'a ₦6,000 gift checkout is created', outcome, said, {
      giftId: cardGift.id,
      error: failure(error),
    });
  }

  step('G2: the same key again');
  if (!first) {
    verdict(
      'G2',
      'the same key gives the same checkout',
      'INCOMPLETE',
      'G1 made no checkout to repeat',
    );
  } else {
    try {
      const again = await open(cardGift);
      verdict(
        'G2',
        'the same key gives the same checkout',
        again.providerReference === first.providerReference ? 'PASS' : 'FAIL',
        again.providerReference === first.providerReference
          ? `the same checkout, ${again.providerReference}`
          : `a different checkout, ${again.providerReference}`,
        { providerReference: again.providerReference },
      );
    } catch (error) {
      const [outcome, said] = errorOutcome(error);
      verdict('G2', 'the same key gives the same checkout', outcome, said, {
        error: failure(error),
      });
    }
  }

  step('G3: a ₦2,000 checkout offering bank transfer only');
  let second = null;
  try {
    second = await open(bankGift);
    result.created.checkouts.push(second.providerReference);
    const listed = listedMethods(await readSession(second.providerReference));
    if (!listed)
      verdict(
        'G3',
        'a bank-transfer-only checkout lists only bank transfer',
        'NOT TESTABLE',
        'the partner’s read of the session does not echo the methods',
        { providerReference: second.providerReference },
      );
    else
      verdict(
        'G3',
        'a bank-transfer-only checkout lists only bank transfer',
        listed.bank && !listed.card && !listed.other ? 'PASS' : 'FAIL',
        listed.bank && !listed.card && !listed.other
          ? 'the session lists bank transfer only'
          : `the session lists ${[listed.bank && 'bank transfer', listed.card && 'card', listed.other && 'another method'].filter(Boolean).join(', ')}`,
        { providerReference: second.providerReference, ...listed },
      );
  } catch (error) {
    const [outcome, said] = errorOutcome(error);
    verdict(
      'G3',
      'a bank-transfer-only checkout lists only bank transfer',
      outcome,
      said,
      { error: failure(error) },
    );
  }

  // G4 and G5: the owner pays by hand. G1 by card; G3 by test bank transfer, if the sandbox has one.
  const reads = new Map();
  if (first) {
    stdout(
      `\n>> Pay G1 (₦6,000) with a sandbox test card: ${first.checkoutUrl}`,
    );
    if (second)
      stdout(
        `>> Optional: pay G3 (₦2,000) by test bank transfer if the sandbox offers one: ${second.checkoutUrl}`,
      );
    stdout(`>> Waiting up to ${waitMinutes} min.`);
  }
  if (first && !dryRun) {
    const polls = Math.ceil((waitMinutes * 60_000) / POLL_MS);
    let grace = BANK_GRACE_POLLS;
    for (let n = 0; n < polls; n += 1) {
      for (const [id, ref] of [
        ['G4', first],
        ['G5', second],
      ]) {
        if (!ref || reads.get(id)?.status === 'succeeded') continue;
        try {
          reads.set(
            id,
            await provider.verifyTransaction(ref.providerReference),
          );
        } catch (error) {
          reads.set(id, { error });
        }
      }
      if (reads.get('G4')?.status === 'succeeded') {
        if (!second || reads.get('G5')?.status === 'succeeded' || grace === 0)
          break;
        grace -= 1;
      }
      await wait(POLL_MS);
    }
  }

  // A paid gift with no method: read its payment record and list the field names (never values),
  // so the owner's result shows where the partner keeps the method, if anywhere. The adapter says
  // "no method" both when the field is missing and when it holds a method it does not recognise;
  // the record tells the two apart.
  const unrecognised = new Set();
  for (const [id, got] of reads) {
    if (got.status !== 'succeeded' || got.method || !got.chargeReference)
      continue;
    let record = null;
    let refused = false;
    try {
      record = await read(
        `/v1/payments/${encodeURIComponent(got.chargeReference)}`,
      );
    } catch (error) {
      refused = true;
      stdout(`   ${id} payment record not read: ${errorOutcome(error)[1]}`);
    }
    if (record === null || typeof record !== 'object') {
      if (!refused)
        stdout(`   ${id} payment record not read: not a JSON object`);
      result.paymentFields = { ...result.paymentFields, [id]: null };
      continue;
    }
    // The same fields the adapter reads: payment_method, payment_method_details.type, then the
    // older payment_method_type. A named one the adapter did not turn into a method is unrecognised.
    const details = record.payment_method_details;
    const named = [
      record.payment_method,
      details && typeof details === 'object' ? details.type : undefined,
      record.payment_method_type,
    ].some((given) => typeof given === 'string' && given.trim() !== '');
    if (named) unrecognised.add(id);
    const names = fieldNames(record);
    result.paymentFields = { ...result.paymentFields, [id]: names };
    stdout(`   ${id} payment record fields: ${names.join(', ') || 'none'}`);
  }

  step('Verdicts');
  const unpaid = (id, what) => {
    const got = reads.get(id);
    if (got?.error) return errorOutcome(got.error);
    return got?.status === 'failed'
      ? [
          'INCOMPLETE',
          `${what} failed at the partner: pay again with a plain test card`,
        ]
      : ['INCOMPLETE', `${what} was not paid in time`];
  };
  const g4 = reads.get('G4');
  if (!first)
    verdict(
      'G4',
      'the paid card gift reads back with fee and charge',
      'INCOMPLETE',
      'G1 made no checkout to pay',
    );
  else if (g4?.status === 'succeeded')
    verdict(
      'G4',
      'the paid card gift reads back with fee and charge',
      ...checkPaidCardRead(g4, { unrecognised: unrecognised.has('G4') }),
    );
  else
    verdict(
      'G4',
      'the paid card gift reads back with fee and charge',
      ...unpaid('G4', 'G1'),
    );
  const g5 = reads.get('G5');
  if (g5?.status === 'succeeded')
    verdict(
      'G5',
      'a test bank transfer reads back as NGN_BANK_TRANSFER',
      ...checkPaidBankRead(g5, { unrecognised: unrecognised.has('G5') }),
    );
  else
    verdict(
      'G5',
      'a test bank transfer reads back as NGN_BANK_TRANSFER',
      'NOT TESTABLE',
      'G3 was not paid: the sandbox may offer no test bank transfer (see the runbook)',
    );
  for (const got of reads.values())
    if (got.status === 'succeeded' && got.chargeReference)
      result.created.payments.push(got.chargeReference);

  let after = null;
  try {
    after = await readBalance();
  } catch (error) {
    stdout(`   balance after not read: ${errorOutcome(error)[1]}`);
  }
  verdict(
    'G6',
    'TipMe’s sandbox balance before and after (reported, not checked)',
    before && after ? 'PASS' : 'INCOMPLETE',
    before && after
      ? `NGN available ${before.availableMinor} -> ${after.availableMinor} kobo`
      : 'a balance could not be read',
    { before, after },
  );

  stdout(
    `\nMade in the sandbox (nothing deleted): ${result.created.checkouts.join(', ') || 'no checkouts'}`,
  );
  result.finishedAt = now().toISOString();
  broke = result.checks.some(
    (c) => c.id === 'G1' && c.outcome === 'INCOMPLETE',
  );
  if (dryRun) {
    stdout('\nDRY RUN: sent nothing and wrote no result file.');
  } else {
    const path = join(
      outDir ?? settings.outDir ?? defaultOutDir(),
      `sandbox-giving-check-${stamp}.json`,
    );
    writeResultFile(path, `${JSON.stringify(result, null, 2)}\n`);
    stdout(
      `\nResult written to ${path}. Send that file back (it holds no key, name, email or bank number).`,
    );
  }
  return broke ? 1 : 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await main();
}
