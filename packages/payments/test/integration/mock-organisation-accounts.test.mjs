import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { Redis } from 'ioredis';
import {
  createMockProvider,
  organisationMerchantReadiness,
} from '../../dist/index.js';

// Giving slice 2, Task 1: the pretend provider models an organisation's merchant account.

const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
after(() => redis.quit());
const provider = () =>
  createMockProvider({
    redis,
    secret: 'test-secret-that-is-at-least-32-chars!!',
    prefix: `t-${randomUUID().slice(0, 8)}`,
  });
const create = (mock, idempotencyKey = randomUUID()) =>
  mock.createRecipientAccount({
    contactEmail: 'ada@example.test',
    country: 'NG',
    displayName: 'Grace Assembly',
    entityType: 'company',
    idempotencyKey,
  });

test('one key creates one pretend account', async () => {
  const mock = provider();
  const key = randomUUID();
  const [first, second] = await Promise.all([
    create(mock, key),
    create(mock, key),
  ]);
  assert.match(first.accountReference, /^mock_acct_[0-9a-f-]{36}$/);
  assert.equal(second.accountReference, first.accountReference);
  assert.notEqual(
    (await create(mock)).accountReference,
    first.accountReference,
  );
});

test('a pretend account is onboarding until marked', async () => {
  const mock = provider();
  const { accountReference } = await create(mock);
  const fresh = await mock.getRecipientAccount(accountReference);
  assert.equal(fresh.active, false);
  assert.equal(fresh.feeCollector, 'platform');
  assert.deepEqual(fresh.requirementsDue, ['company.verification']);
  assert.equal(fresh.holdsLocalCurrency, true);
  assert.equal(organisationMerchantReadiness(fresh).status, 'ONBOARDING');
  await mock.markAccount(accountReference, 'active');
  const active = await mock.getRecipientAccount(accountReference);
  assert.deepEqual(active.requirementsDue, []);
  assert.equal(organisationMerchantReadiness(active).status, 'ACTIVE');
  await mock.markAccount(accountReference, 'no_bank_transfer');
  const noBank = await mock.getRecipientAccount(accountReference);
  assert.equal(noBank.bankTransferStatus, 'pending');
  assert.equal(organisationMerchantReadiness(noBank).status, 'ONBOARDING');
  await mock.markAccount(accountReference, 'restricted');
  assert.equal(
    organisationMerchantReadiness(
      await mock.getRecipientAccount(accountReference),
    ).status,
    'RESTRICTED',
  );
  assert.deepEqual(
    await mock.holdLocalCurrency(accountReference),
    await mock.getRecipientAccount(accountReference),
  );
});

test('an unknown account reference throws', async () => {
  await assert.rejects(provider().getRecipientAccount('mock_acct_nope'));
});

test('the onboarding link returns to the given page', async () => {
  const mock = provider();
  const { accountReference } = await create(mock);
  const returnUrl = 'http://localhost:3000/giving/done?a=1&b=2';
  const link = await mock.createOnboardingLink({
    accountReference,
    refreshUrl: 'http://localhost:3000/giving/refresh',
    returnUrl,
  });
  assert.match(link, /^\/mock-onboarding\/mock_acct_[0-9a-f-]{36}\?return=/);
  assert.ok(link.endsWith(`?return=${encodeURIComponent(returnUrl)}`));
});
