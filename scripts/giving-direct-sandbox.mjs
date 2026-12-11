#!/usr/bin/env node
// TipMe Giving, the direct route (phase 2 slice 2): a MANUAL, opt-in check, run by the owner, of
// what the payment partner's SANDBOX does with an organisation's own account: create it, hand out
// the partner-hosted set-up, read it back as ready, set manual payouts, take a gift with TipMe's
// share, and read the paid gift back. Never run by CI or `pnpm test` (this is not a test file;
// scripts/giving-direct-sandbox.test.mjs drives it against a fake partner). Agents run only those
// tests and `--dry-run`. Runbook: docs/runbooks/giving-direct-sandbox-check.md.
//
// Nothing here is a regulatory approval, and production stays off. Test money only. Every request
// goes to https://sandbox-api.bachs.io with an `sk_sandbox_` key, through one guarded fetch (no
// redirects, a 15 s timeout on each), or not at all. It refuses a production-looking environment
// and NODE_TLS_REJECT_UNAUTHORIZED=0. It never prints the key, a name, an email or a bank number;
// the result file holds ids, statuses and amounts only (the hosted links are printed, never saved).
//
//   pnpm sandbox:giving-direct-check              the real run (builds @tipme/payments first)
//   pnpm sandbox:giving-direct-check --dry-run    prints every request it would send, sends none (also builds)
//
// Options: --wait-minutes=N (how long it waits for each step you do by hand, default 15, max 60) and
// --out-dir=<dir> (where the JSON goes; default: the tipme-notes folder beside the repository).
// The real run reads the partner account's contact email from GIVING_CHECK_CONTACT_EMAIL (your own
// address; the partner mails it, TipMe never prints it).
//
// It uses TipMe's own adapter (packages/payments) with a made-up organisation:
//   D1  createRecipientAccount (company, a made-up name, key tipme-org-acct-check-<runId>); the same
//       key again gives the same account.
//   D2  createOnboardingLink answers a partner-hosted URL, and the request was type `onboarding`
//       (not `payout_destination`).
//   D3  you finish the hosted set-up by hand: organisationMerchantReadiness(getRecipientAccount) is
//       ACTIVE, card and bank transfer both active, the fee collector the platform.
//   D4  as the app does before a gift: holdLocalCurrency when the account holds only USD, a payout
//       capability request when they are missing, then setManualPayouts succeeds.
//   D5  a ₦10,000 checkout on that account with TipMe's share ₦300 (platform_fee "300.00"); the same
//       key gives the same checkout.
//   D6  you pay D5 by test card: verifyTransaction(ref, { platformFeeMinor: 30000n }) is succeeded,
//       amount 1000000, platform fee 30000, fee paid by the platform.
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

const NAME = 'giving-direct-sandbox';
const DRY_RUN_KEY = 'sk_sandbox_dry_run_placeholder';
const DRY_RUN_EMAIL = 'owner@example.com';
const REQUEST_TIMEOUT_MS = 15_000;
const POLL_MS = 10_000;
const DEFAULT_WAIT_MINUTES = 15;
const REFRESH_URL = 'https://usetipme.xyz/give/sandbox-check/onboarding';
const RETURN_URL = 'https://usetipme.xyz/give/sandbox-check/onboarded';
const SUCCESS_URL = 'https://usetipme.xyz/give/sandbox-check/thanks';
const CANCEL_URL = 'https://usetipme.xyz/give/sandbox-check';
// A made-up organisation, a ₦10,000 gift and TipMe's 3% share of it.
export const GIFT_MINOR = 1_000_000n;
export const SHARE_MINOR = 30_000n;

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
  const configuredEmail = (env.GIVING_CHECK_CONTACT_EMAIL ?? '').trim();
  const contactEmail =
    dryRun && configuredEmail === '' ? DRY_RUN_EMAIL : configuredEmail;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))
    return {
      refused:
        'GIVING_CHECK_CONTACT_EMAIL must be set to your own email address (the partner’s sandbox mails it; it is never printed or saved).',
    };
  const waitText = arg('wait-minutes');
  const waitMinutes =
    waitText === undefined ? DEFAULT_WAIT_MINUTES : Number(waitText);
  if (!Number.isInteger(waitMinutes) || waitMinutes < 1 || waitMinutes > 60)
    return { refused: '--wait-minutes must be a whole number from 1 to 60.' };
  return { dryRun, key, contactEmail, waitMinutes, outDir: arg('out-dir') };
}

const headerOf = (headers, name) => {
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const found = Object.keys(headers).find(
    (k) => k.toLowerCase() === name.toLowerCase(),
  );
  return found ? headers[found] : undefined;
};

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

/** D6: the read-back of the paid gift must carry exactly what the gift's booking reads. */
export function checkPaidDirectRead(read) {
  const facts = {
    status: read.status,
    amountMinor: String(read.amountMinor),
    currency: read.currency,
    platformFeeMinor:
      read.platformFeeMinor === undefined
        ? null
        : String(read.platformFeeMinor),
    feePaidBy: read.feePaidBy ?? null,
  };
  const wrong = [];
  if (read.amountMinor !== GIFT_MINOR) wrong.push('the amount is not 1000000');
  if (read.currency !== 'NGN') wrong.push('the currency is not NGN');
  if (read.platformFeeMinor !== SHARE_MINOR)
    wrong.push('the platform fee is not 30000');
  if (read.feePaidBy !== 'platform')
    wrong.push('the fee is not paid by the platform');
  if (read.status !== 'succeeded') wrong.push(`the status is ${read.status}`);
  if (wrong.length)
    return ['FAIL', `the read-back is wrong: ${wrong.join(', ')}`, facts];
  return [
    'PASS',
    'succeeded: amount 1000000 NGN, platform fee 30000, fee paid by the platform',
    facts,
  ];
}

const PRIVATE_FIELD =
  /^(contact_email|email|account_number|account_name|first_name|last_name|phone_number|name|display_name)$/;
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
 * --dry-run's transport: prints each request (never the Authorization header, and names and emails
 * redacted) and answers with a canned sandbox-shaped reply so the whole sequence can be shown.
 * Nothing leaves the machine.
 */
function dryRunTransport(print) {
  const accounts = new Map();
  const sessions = new Map();
  // A new account holds only USD and has not asked for payouts, as a real one starts.
  const held = new Set(['USD']);
  let payouts = false;
  const reply = (status, body) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const accountBody = (id) => ({
    id,
    country: 'NG',
    is_active: true,
    balance_currencies: [...held],
    capabilities: {
      ngn_card_payments: { status: 'active' },
      ngn_bank_transfer_payments: { status: 'active' },
      ...(payouts
        ? {
            payouts: { status: 'active' },
            platform_transfers: { status: 'active' },
          }
        : {}),
    },
    responsibilities: { fees: { collector: 'platform' } },
    requirements: { currently_due: [] },
  });
  return async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const u = new URL(String(url));
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    const idem = headerOf(init.headers, 'Idempotency-Key');
    const onAccount = headerOf(init.headers, 'X-Account-Id');
    print(
      `DRY RUN  ${method} ${u.pathname}${onAccount ? `  [X-Account-Id: ${onAccount}]` : ''}${idem ? `  [Idempotency-Key: ${idem}]` : ''}`,
    );
    if (body) print(`         body ${JSON.stringify(redacted(body))}`);
    if (method === 'POST' && u.pathname === '/v1/accounts') {
      if (!accounts.has(idem))
        accounts.set(idem, `acct_DRYRUN_${accounts.size + 1}`);
      return reply(201, accountBody(accounts.get(idem)));
    }
    const link = /^\/v1\/accounts\/([^/]+)\/account-links$/.exec(u.pathname);
    if (method === 'POST' && link)
      return reply(201, { url: `https://connect.bachs.io/set-up/${link[1]}` });
    const account = /^\/v1\/accounts\/([^/]+)$/.exec(u.pathname);
    if (method === 'GET' && account) return reply(200, accountBody(account[1]));
    if (method === 'POST' && account) {
      if (body?.balance_currencies) held.add('NGN');
      else payouts = true;
      return reply(200, accountBody(account[1]));
    }
    if (method === 'POST' && u.pathname === '/v1/balance_settings')
      return reply(200, {
        schedule_by_currency: { NGN: { interval: 'manual' } },
      });
    if (method === 'POST' && u.pathname === '/v1/checkout-sessions') {
      const key = `${onAccount}|${idem}`;
      if (!sessions.has(key)) {
        const id = `cs_DRYRUN_${sessions.size + 1}`;
        sessions.set(key, {
          checkout_id: id,
          checkout_url: `https://checkout.bachs.io/c/${id}`,
          status: 'open',
          amount: body.pricing.amount,
          currency: body.pricing.currency,
        });
      }
      return reply(201, sessions.get(key));
    }
    const session = /^\/v1\/checkout-sessions\/([^/]+)$/.exec(u.pathname);
    if (method === 'GET' && session) {
      const found = [...sessions.values()].find(
        (s) => s.checkout_id === session[1],
      );
      if (found) return reply(200, found);
    }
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
 * Runs the check. Returns the exit code: 0 when it ran (whatever the verdicts), 1 when the first
 * step broke, 2 when it refused to start. Every dependency is injectable for the tests.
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
  const { dryRun, key, contactEmail, waitMinutes } = settings;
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
  const runId = `directcheck-${stamp}`;
  // The requests the adapter sent that a check needs to look at: the hosted link's type and the
  // gift checkout's amount and share. Bodies are read here and never printed or saved.
  const sent = { linkTypes: [], checkoutBodies: [] };
  const transport = dryRun ? dryRunTransport(stdout) : fetchImpl;
  const observed = async (url, init = {}) => {
    const path = new URL(String(url)).pathname;
    if ((init.method ?? 'GET') === 'POST' && typeof init.body === 'string') {
      try {
        const body = JSON.parse(init.body);
        if (/\/account-links$/.test(path)) sent.linkTypes.push(body.type);
        if (path === '/v1/checkout-sessions') sent.checkoutBodies.push(body);
      } catch {
        // Not JSON: nothing to observe.
      }
    }
    return transport(url, init);
  };
  const guarded = sandboxOnlyFetch(observed);
  const provider = payments.createBachsProvider({
    apiKey: key,
    environment: 'sandbox',
    fetchImpl: guarded,
    timeoutMs: REQUEST_TIMEOUT_MS,
    onNote: () => {},
  });
  const wait = dryRun ? async () => {} : sleep;
  const polls = dryRun ? 1 : Math.ceil((waitMinutes * 60_000) / POLL_MS);

  const result = {
    check: NAME,
    run: runId,
    environment: 'sandbox',
    dryRun,
    startedAt: startedAt.toISOString(),
    checks: [],
    created: { accounts: [], checkouts: [], payments: [] },
  };
  const verdict = (id, title, outcome, summary, facts = {}) => {
    // A dry run's replies are canned, so they say nothing about the partner.
    const canned = dryRun && outcome !== 'NOT TESTABLE';
    const shown = canned ? 'DRY RUN' : outcome;
    const said = canned ? 'canned replies only, no verdict' : summary;
    result.checks.push({ id, title, outcome: shown, summary: said, facts });
    stdout(`${shown.padEnd(13)} ${id} ${title}: ${said}`);
  };
  const step = (text) => stdout(`\n== ${text}`);
  const failed = (id, title, error, facts = {}) => {
    const [outcome, said] = errorOutcome(error);
    verdict(id, title, outcome, said, { ...facts, error: failure(error) });
  };

  stdout(
    `${NAME}: ${dryRun ? 'DRY RUN, nothing is sent' : 'sandbox, test money only'}. Run ${runId}.`,
  );

  // D1
  const accountKey = `tipme-org-acct-check-${runId}`;
  const createAccount = () =>
    provider.createRecipientAccount({
      contactEmail,
      country: 'NG',
      displayName: `Grace Assembly check ${runId}`,
      entityType: 'company',
      idempotencyKey: accountKey,
    });
  const D1 =
    'an organisation account is created, and replays under the same key';
  step('D1: an account for a made-up organisation');
  let account = null;
  try {
    account = await createAccount();
    result.created.accounts.push(account.accountReference);
    try {
      const again = await createAccount();
      const same = again.accountReference === account.accountReference;
      verdict(
        'D1',
        D1,
        same ? 'PASS' : 'FAIL',
        same
          ? `created ${account.accountReference}; the same key gave the same account`
          : `created ${account.accountReference}; the same key gave ${again.accountReference}`,
        {
          accountReference: account.accountReference,
          replayAccountReference: again.accountReference,
        },
      );
    } catch (error) {
      failed('D1', D1, error, { accountReference: account.accountReference });
    }
  } catch (error) {
    failed('D1', D1, error);
  }

  // D2
  const D2 = 'the onboarding link is a partner-hosted onboarding link';
  step('D2: the hosted set-up link');
  let linkUrl = null;
  if (!account) verdict('D2', D2, 'INCOMPLETE', 'D1 made no account to link');
  else {
    try {
      linkUrl = await provider.createOnboardingLink({
        accountReference: account.accountReference,
        refreshUrl: REFRESH_URL,
        returnUrl: RETURN_URL,
      });
      const types = [...new Set(sent.linkTypes)];
      const onboardingOnly = types.length === 1 && types[0] === 'onboarding';
      verdict(
        'D2',
        D2,
        onboardingOnly ? 'PASS' : 'FAIL',
        onboardingOnly
          ? 'a partner-hosted URL, requested as an onboarding link'
          : `the link was requested as ${types.join(' then ') || 'an unknown type'}, not onboarding alone`,
        { linkTypes: types.map(identifier) },
      );
    } catch (error) {
      failed('D2', D2, error);
    }
  }

  // D3: the owner finishes the hosted set-up by hand.
  const D3 = 'after the hosted set-up the account is ready for gifts';
  step('D3: you finish the hosted set-up');
  let ready = false;
  let latestAccount = null;
  if (!account) verdict('D3', D3, 'INCOMPLETE', 'D1 made no account to set up');
  else {
    if (linkUrl) {
      stdout(
        `\n>> Finish the hosted set-up for the test organisation: ${linkUrl}`,
      );
      if (!dryRun) stdout(`>> Waiting up to ${waitMinutes} min.`);
    }
    let latest = null;
    let readError = null;
    for (let n = 0; n < polls; n += 1) {
      try {
        latest = await provider.getRecipientAccount(account.accountReference);
        readError = null;
        if (payments.organisationMerchantReadiness(latest).status === 'ACTIVE')
          break;
      } catch (error) {
        readError = error;
      }
      if (n < polls - 1) await wait(POLL_MS);
    }
    latestAccount = latest;
    if (!latest) failed('D3', D3, readError);
    else {
      const readiness = payments.organisationMerchantReadiness(latest);
      ready =
        readiness.status === 'ACTIVE' &&
        latest.ngnCardCollectionStatus === 'active' &&
        latest.bankTransferStatus === 'active' &&
        latest.feeCollector === 'platform';
      const facts = {
        accountReference: account.accountReference,
        readiness: readiness.status,
        card: identifier(latest.ngnCardCollectionStatus),
        bankTransfer: identifier(latest.bankTransferStatus),
        feeCollector: latest.feeCollector,
        requirementsDue: (latest.requirementsDue ?? []).map(identifier),
      };
      if (ready)
        verdict(
          'D3',
          D3,
          'PASS',
          'ACTIVE: card and bank transfer active, fees collected by the platform',
          facts,
        );
      else if (readiness.status === 'RESTRICTED')
        verdict(
          'D3',
          D3,
          'FAIL',
          'the account is RESTRICTED (blocked card or bank transfer, or fees not collected by the platform)',
          facts,
        );
      else
        verdict(
          'D3',
          D3,
          'INCOMPLETE',
          'the account was still onboarding when the wait ended',
          facts,
        );
    }
  }

  // D4: what the app does before it takes a gift (giving-direct-refresh.ts): hold naira when the
  // account holds only USD, ask for the payout capabilities, then set payouts to manual.
  const D4 = 'naira is held, payouts are requested and set to manual';
  step('D4: hold naira, payout capabilities, manual payouts');
  if (!account) verdict('D4', D4, 'INCOMPLETE', 'D1 made no account');
  else {
    const facts = { accountReference: account.accountReference };
    try {
      // A new account holds only USD, and a naira gift to it would be converted.
      const held = latestAccount?.holdsLocalCurrency !== false;
      facts.localCurrencyHeldBefore = held;
      facts.localCurrencyHeld = held;
      if (!held) {
        const after = await provider.holdLocalCurrency(
          account.accountReference,
        );
        facts.localCurrencyHeld = after.holdsLocalCurrency !== false;
        if (!facts.localCurrencyHeld)
          throw new Error('the account still holds no naira after the request');
      }
      const { status } = await provider.payoutCapability(
        account.accountReference,
      );
      facts.payoutCapability = identifier(status);
      facts.payoutCapabilitiesRequested = status === 'missing';
      if (status === 'missing')
        await provider.requestPayoutCapabilities(account.accountReference);
      await provider.setManualPayouts(account.accountReference);
      verdict(
        'D4',
        D4,
        'PASS',
        'naira held, payout capabilities in place, manual payouts set',
        facts,
      );
    } catch (error) {
      failed('D4', D4, error, facts);
    }
  }

  // D5
  const D5 =
    'a ₦10,000 gift checkout with TipMe’s ₦300 share is created, and replays';
  step('D5: a ₦10,000 gift checkout on the account');
  const giftId = `${runId}-gift`;
  const openGift = () =>
    provider.initializePayment({
      attemptId: giftId,
      amountMinor: GIFT_MINOR,
      currency: 'NGN',
      recipientAccountReference: account.accountReference,
      tipmeShareMinor: SHARE_MINOR,
      successUrl: SUCCESS_URL,
      cancelUrl: CANCEL_URL,
      idempotencyKey: `tipme-gift-${giftId}`,
    });
  let gift = null;
  if (!account || !ready)
    verdict(
      'D5',
      D5,
      'INCOMPLETE',
      'the account was not ready, so no gift was started',
    );
  else {
    try {
      gift = await openGift();
      result.created.checkouts.push(gift.providerReference);
      const body = sent.checkoutBodies[0];
      const sentRight =
        body?.pricing?.amount === '10000.00' && body?.platform_fee === '300.00';
      try {
        const again = await openGift();
        const same = again.providerReference === gift.providerReference;
        verdict(
          'D5',
          D5,
          same && sentRight ? 'PASS' : 'FAIL',
          !sentRight
            ? 'the checkout did not carry amount 10000.00 with platform_fee 300.00'
            : same
              ? `created ${gift.providerReference} with platform_fee 300.00; the same key gave the same checkout`
              : `created ${gift.providerReference}; the same key gave ${again.providerReference}`,
          {
            giftId,
            providerReference: gift.providerReference,
            replayProviderReference: again.providerReference,
            amountMinor: String(GIFT_MINOR),
            platformFeeMinor: String(SHARE_MINOR),
          },
        );
      } catch (error) {
        failed('D5', D5, error, {
          giftId,
          providerReference: gift.providerReference,
        });
      }
    } catch (error) {
      failed('D5', D5, error, { giftId });
    }
  }

  // D6: the owner pays D5 by hand.
  const D6 = 'the paid gift reads back with the platform fee and fee bearer';
  step('D6: you pay the gift');
  if (!gift) verdict('D6', D6, 'INCOMPLETE', 'D5 made no checkout to pay');
  else {
    const checkoutUrl = gift.checkoutUrl;
    if (checkoutUrl) {
      stdout(
        `\n>> Pay the ₦10,000 gift with a sandbox test card: ${checkoutUrl}`,
      );
      if (!dryRun) stdout(`>> Waiting up to ${waitMinutes} min.`);
    }
    let read = null;
    let readError = null;
    for (let n = 0; n < polls; n += 1) {
      try {
        read = await provider.verifyTransaction(gift.providerReference, {
          platformFeeMinor: SHARE_MINOR,
        });
        readError = null;
        if (read.status === 'succeeded' || read.status === 'failed') break;
        // Money taken but the platform fee the partner shows is not ours: nothing more to wait for.
        if (
          read.collected &&
          read.platformFeeMinor !== undefined &&
          read.platformFeeMinor !== SHARE_MINOR
        )
          break;
      } catch (error) {
        readError = error;
      }
      if (n < polls - 1) await wait(POLL_MS);
    }
    if (!read)
      failed('D6', D6, readError, {
        providerReference: gift.providerReference,
      });
    else if (
      read.status === 'succeeded' ||
      (read.collected &&
        read.platformFeeMinor !== undefined &&
        read.platformFeeMinor !== SHARE_MINOR)
    ) {
      const [outcome, said, facts] = checkPaidDirectRead(read);
      verdict('D6', D6, outcome, said, {
        ...facts,
        providerReference: gift.providerReference,
      });
    } else if (read.status === 'failed')
      verdict(
        'D6',
        D6,
        'INCOMPLETE',
        'the gift failed at the partner: pay again with a plain test card',
        { status: read.status },
      );
    else
      verdict(
        'D6',
        D6,
        'INCOMPLETE',
        'the gift was not paid (or its fee evidence not final) in time',
        { status: read.status, collected: Boolean(read.collected) },
      );
  }

  stdout(
    `\nMade in the sandbox (nothing deleted): ${result.created.accounts.join(', ') || 'no accounts'}; ${result.created.checkouts.join(', ') || 'no checkouts'}`,
  );
  result.finishedAt = now().toISOString();
  const broke = result.checks.some(
    (c) => c.id === 'D1' && c.outcome === 'INCOMPLETE',
  );
  if (dryRun) {
    stdout('\nDRY RUN: sent nothing and wrote no result file.');
  } else {
    const path = join(
      outDir ?? settings.outDir ?? defaultOutDir(),
      `sandbox-giving-direct-check-${stamp}.json`,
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
