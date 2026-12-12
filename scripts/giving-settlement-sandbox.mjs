#!/usr/bin/env node
// TipMe Giving, settlement (phase 2 slice 3): a MANUAL, opt-in check, run by the owner, of what the
// payment partner's SANDBOX does with the four calls an organisation's settlement makes: the
// receive-only account, the bank, one gift transfer and one withdrawal. Never run by CI or
// `pnpm test` (this is not a test file; scripts/giving-settlement-sandbox.test.mjs runs only
// `--dry-run` and the refusals, with `fetch` stubbed to throw). Agents run only those. Runbook:
// docs/runbooks/giving-settlement-sandbox-check.md.
//
// Nothing here is a regulatory approval, and production stays off. Test money only. Every request
// goes to https://sandbox-api.bachs.io with an `sk_sandbox_` key, through one guarded fetch (no
// redirects, a 15 s timeout, no DELETE), or not at all. It never prints the key, an email or a
// bank number. Partner docs: https://docs.bachs.io/connect/payouts.md,
// https://docs.bachs.io/connect/transfers.md.
//
//   pnpm sandbox:giving-settlement-check            the real run (builds @tipme/payments first)
//   pnpm sandbox:giving-settlement-check --dry-run  prints each call with its idempotency key; sends nothing
//
// The real run reads GIVING_CHECK_CONTACT_EMAIL (your own address), GIVING_CHECK_BANK_CODE and
// GIVING_CHECK_ACCOUNT_NUMBER (a sandbox test bank account) from the environment.
//
//   S1  the receive-only account       key tipme-org-acct-<id>
//   S2  the bank on it                 the partner checks the account name
//   S3  one gift transfer              key tipme-gift-transfer-<giftId>, the same key again gives the same transfer
//   S4  one withdrawal                 key tipme-withdrawal-check-<runId> (a payout from the account to the bank)
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

import {
  SANDBOX_ORIGIN,
  sandboxOnlyFetch,
} from './move-to-collect-sandbox.mjs';

export { SANDBOX_ORIGIN, sandboxOnlyFetch };

const NAME = 'giving-settlement-sandbox';
const REQUEST_TIMEOUT_MS = 15_000;
const TRANSFER_MINOR = 1_000_000n; // ₦10,000, a made-up gift
const WITHDRAWAL_MINOR = 500_000n; // ₦5,000

const PRODUCTION_HINTS = [
  ['NODE_ENV', (v) => v === 'production'],
  ['RELEASE_KIND', (v) => v === 'live' || v === 'production'],
  ['PAYMENT_PROVIDER', (v) => v === 'bachs-live'],
  ['PAYMENTS_LIVE_ENABLED', (v) => v === 'true'],
];

/** The run's settings from argv and env, or why it must not run. Sends nothing. */
export function checkEnvironment(argv, env) {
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
  if (dryRun) return { dryRun };
  const key = env.BACHS_SANDBOX_API_KEY ?? '';
  if (!key.startsWith('sk_sandbox_') || /\s/.test(key))
    return {
      refused:
        'BACHS_SANDBOX_API_KEY must be set to a one-line sk_sandbox_ key (it is read from .env).',
    };
  const contactEmail = (env.GIVING_CHECK_CONTACT_EMAIL ?? '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))
    return {
      refused:
        'GIVING_CHECK_CONTACT_EMAIL must be set to your own email address (it is never printed or saved).',
    };
  const bankCode = (env.GIVING_CHECK_BANK_CODE ?? '').trim();
  const accountNumber = (env.GIVING_CHECK_ACCOUNT_NUMBER ?? '').trim();
  if (!/^\d{3,6}$/.test(bankCode) || !/^\d{10}$/.test(accountNumber))
    return {
      refused:
        'GIVING_CHECK_BANK_CODE and GIVING_CHECK_ACCOUNT_NUMBER must name a sandbox test bank account (a bank code and a ten-digit number).',
    };
  return { dryRun, key, contactEmail, bankCode, accountNumber };
}

/** Every call the check makes, with the idempotency key each one carries. */
export function planOf(runId, giftId) {
  return [
    {
      step: 'S1',
      call: 'POST /v1/accounts',
      note: 'a receive-only account for a made-up organisation',
      key: `tipme-org-acct-check-${runId}`,
    },
    {
      step: 'S2',
      call: 'POST /v1/payouts/destinations',
      note: 'the bank on that account (the partner checks the account name)',
      key: null,
    },
    {
      step: 'S3',
      call: 'POST /v1/transfers',
      note: 'one gift transfer of NGN 10,000 from TipMe to the account, then the same key again',
      key: `tipme-gift-transfer-${giftId}`,
    },
    {
      step: 'S4',
      call: 'POST /v1/payouts',
      note: 'one withdrawal of NGN 5,000 from the account to the bank',
      key: `tipme-withdrawal-check-${runId}`,
    },
  ];
}

const failure = (error) => ({
  name: error?.name ?? 'Error',
  code: error?.code ?? null,
  status: error?.status ?? null,
});

const defaultLoadPayments = () =>
  import(new URL('../packages/payments/dist/index.js', import.meta.url).href);

/** Returns the exit code: 0 when it ran, 1 when a step broke, 2 when it refused to start. */
export async function main({
  argv = process.argv.slice(2),
  env = process.env,
  fetchImpl = globalThis.fetch,
  loadPayments = defaultLoadPayments,
  stdout = (line) => console.log(line),
  stderr = (line) => console.error(line),
} = {}) {
  const settings = checkEnvironment(argv, env);
  if (settings.refused) {
    stderr(`${NAME}: ${settings.refused}`);
    return 2;
  }
  const runId = `settlement-${Date.now()}`;
  const giftId = randomUUID();
  const plan = planOf(runId, giftId);

  if (settings.dryRun) {
    stdout(`${NAME}: DRY RUN, nothing is sent. Run ${runId}.`);
    for (const { step, call, note, key } of plan)
      stdout(
        `${step}  DRY RUN  ${call}${key ? `  [Idempotency-Key: ${key}]` : ''}  ${note}`,
      );
    stdout(`${NAME}: dry run done: sent nothing.`);
    return 0;
  }

  const payments = await loadPayments();
  if (payments.SANDBOX_API_ORIGIN !== SANDBOX_ORIGIN) {
    stderr(
      `${NAME}: refused: the payments package's sandbox origin is not the sandbox (${SANDBOX_ORIGIN}).`,
    );
    return 2;
  }
  const provider = payments.createBachsProvider({
    apiKey: settings.key,
    environment: 'sandbox',
    fetchImpl: sandboxOnlyFetch(fetchImpl),
    timeoutMs: REQUEST_TIMEOUT_MS,
    onNote: () => {},
  });
  stdout(`${NAME}: sandbox, test money only. Run ${runId}.`);
  const verdicts = [];
  const verdict = (step, outcome, detail) => {
    verdicts.push({ step, outcome });
    stdout(`${step}  ${outcome}  ${detail}`);
  };
  let account = null;
  let destination = null;

  try {
    const made = await provider.createReceiveOnlyAccount({
      contactEmail: settings.contactEmail,
      country: 'NG',
      displayName: 'Grace Assembly Sandbox Check',
      idempotencyKey: plan[0].key,
    });
    account = made.accountReference;
    await provider.holdLocalCurrency(account);
    await provider.setManualPayouts(account);
    const capability = await provider.payoutCapability(account);
    verdict(
      'S1',
      capability?.status === 'active' ? 'PASS' : 'INCOMPLETE',
      `account ${account}, payouts ${capability?.status ?? 'unknown'}`,
    );
  } catch (error) {
    verdict('S1', 'FAIL', JSON.stringify(failure(error)));
    return 1;
  }

  try {
    const resolved = await provider.resolveBankAccount({
      bankCode: settings.bankCode,
      accountNumber: settings.accountNumber,
    });
    const added = await provider.addPayoutDestination(account, {
      bankCode: settings.bankCode,
      accountNumber: settings.accountNumber,
      accountName: resolved?.accountName ?? 'Sandbox Recipient',
      nameDigest: runId,
    });
    destination = added.destinationRef;
    verdict(
      'S2',
      added.status === 'usable' ? 'PASS' : 'INCOMPLETE',
      `destination ${destination}, status ${added.status}`,
    );
  } catch (error) {
    verdict('S2', 'FAIL', JSON.stringify(failure(error)));
  }

  try {
    const send = () =>
      provider.sendCollectTransfer({
        accountRef: account,
        amountMinor: TRANSFER_MINOR,
        currency: 'NGN',
        idempotencyKey: plan[2].key,
      });
    const sent = await send();
    const again = await send();
    verdict(
      'S3',
      sent.transferRef === again.transferRef ? 'PASS' : 'FAIL',
      sent.transferRef === again.transferRef
        ? `transfer ${sent.transferRef}, status ${sent.status}; the same key gave the same transfer`
        : 'the same key gave a second transfer',
    );
  } catch (error) {
    verdict('S3', 'FAIL', JSON.stringify(failure(error)));
  }

  if (!destination)
    verdict(
      'S4',
      'INCOMPLETE',
      'no bank was added, so there is nowhere to pay',
    );
  else
    try {
      const started = await provider.initiatePayout({
        payoutId: `check-${runId}`,
        accountRef: account,
        destinationRef: destination,
        amountMinor: WITHDRAWAL_MINOR,
        currency: 'NGN',
        idempotencyKey: plan[3].key,
      });
      verdict(
        'S4',
        'PASS',
        `payout ${started.providerReference}, status ${started.status}`,
      );
    } catch (error) {
      verdict('S4', 'FAIL', JSON.stringify(failure(error)));
    }

  stdout(
    `${NAME}: done. ${verdicts.map((v) => `${v.step} ${v.outcome}`).join(', ')}.`,
  );
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = await main();
