import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { deviceSignalsSchema } from '../../packages/contracts/src/referrals';
import { expectAccessible, identity, signInWithEmail } from './helpers';
import { sql } from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// Referral links, Task 8: the /r/<code> page, the locked sign-up field and the signals sent at
// sign-in. The e2e stack runs with the referrals switch on (REFERRALS in playwright.config.ts) and
// device matching off; the device-signal tests answer the config route themselves.

type TestInfo = Parameters<typeof identity>[0];

/** A referrer: a login with a live referral code (the "my referrals" route is a later task). */
async function referrerWithCode(page: Page, testInfo: TestInfo) {
  const who = identity(testInfo);
  await signInWithEmail(page, who.email);
  const [user] = await sql<{ id: string }>(
    'SELECT id FROM users WHERE lower(email) = lower($1)',
    [who.email],
  );
  const code = `E${randomUUID().replace(/-/g, '').slice(0, 7).toUpperCase()}`;
  await sql(
    'INSERT INTO referral_codes (id, code, user_id, custom) VALUES (gen_random_uuid(), $1, $2, true)',
    [code, user?.id],
  );
  return { ...who, code };
}

const signedUpOn = async (code: string) =>
  (
    await sql<{ n: number; basis: string | null }>(
      `SELECT count(*)::int AS n, max(a.basis) AS basis FROM referral_attributions a
         JOIN referral_codes c ON c.id = a.code_id WHERE c.code = $1`,
      [code],
    )
  )[0]!;

/** /sign-up on its email step (with business sign-up on, "Get tipped" is chosen first). */
async function openSignUp(page: Page) {
  await page.goto('/sign-up');
  const fork = page.getByRole('radiogroup', {
    name: 'What brings you to TipMe?',
  });
  await expect(page.getByLabel('Email address').or(fork)).toBeVisible();
  if (await fork.isVisible()) {
    await fork.getByRole('radio', { name: /^Get tipped/ }).check();
    await page.getByRole('button', { name: 'Continue' }).click();
  }
  await expect(page.getByLabel('Email address')).toBeVisible();
}

async function referrer(browser: Browser, testInfo: TestInfo) {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    return await referrerWithCode(page, testInfo);
  } finally {
    await context.close();
  }
}

test.slow();

test('a link opens the home page, and sign-up shows its code locked', async ({
  browser,
  page,
}, testInfo) => {
  const owner = await referrer(browser, testInfo);
  await page.goto(`/r/${owner.code.toLowerCase()}`);
  await page.waitForURL(`${WEB_ORIGIN}/`);

  await openSignUp(page);
  const field = page.getByLabel('Referral code');
  await expect(field).toHaveValue(owner.code);
  await expect(field).toHaveJSProperty('readOnly', true);
  await expect(page.getByText('From a referral link')).toBeVisible();
  await expectAccessible(page);

  const who = identity({ ...testInfo, workerIndex: testInfo.workerIndex + 3 });
  await signInWithEmail(page, who.email, null);
  await expect
    .poll(async () => (await signedUpOn(owner.code)).n, { timeout: 15_000 })
    .toBe(1);
  expect((await signedUpOn(owner.code)).basis).toBe('cookie');
});

test('a second link before sign-up leaves the first code showing', async ({
  browser,
  page,
}, testInfo) => {
  const first = await referrer(browser, testInfo);
  const second = await referrer(browser, {
    ...testInfo,
    workerIndex: testInfo.workerIndex + 1,
  });
  await page.goto(`/r/${first.code}`);
  await page.waitForURL(`${WEB_ORIGIN}/`);
  await page.goto(`/r/${second.code}`);
  await page.waitForURL(`${WEB_ORIGIN}/`);
  await openSignUp(page);
  await expect(page.getByLabel('Referral code')).toHaveValue(first.code);
});

test('a link goes where `next` says on this site, and never to another', async ({
  page,
}) => {
  await page.goto('/r/NOSUCHCODE?next=/pro');
  await page.waitForURL(`${WEB_ORIGIN}/pro`);
  await page.goto('/r/NOSUCHCODE?next=//evil.example');
  await page.waitForURL(`${WEB_ORIGIN}/`);
  await page.goto('/r/NOSUCHCODE?next=https://evil.example/x');
  await page.waitForURL(`${WEB_ORIGIN}/`);
});

test('the link page shows only the TipMe logo, and nothing that says whether the code exists', async ({
  page,
}) => {
  await page.route('**/v1/referrals/visit', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { ok: true } }),
      headers: {
        'access-control-allow-origin': WEB_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
    }),
  );
  // Hold the redirect so the page can be read.
  await page.route('**/v1/referrals/config', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.goto('/r/NOSUCHCODE');
  const main = page.getByRole('main');
  await expect(main).toContainText('Taking you to TipMe');
  await expect(main).not.toContainText(/code|referral|invalid|not found/i);
  // Logo only, like a tip page: the header's logo is the one logo; no menu, no footer.
  await expect(page.getByRole('link', { name: 'TipMe home' })).toBeVisible();
  await expect(main.getByRole('img', { name: 'TipMe' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'TipMe home' })).toHaveCount(1);
  await expect(page.locator('.menu-toggle').first()).toBeHidden();
  await expect(page.locator('.site-nav')).toBeHidden();
  await expect(page.locator('.site-footer')).toBeHidden();
});

test('a link whose referral answers never come still moves on within a few seconds', async ({
  page,
}) => {
  await page.route('**/v1/referrals/**', () => {
    // Never answered: the API connects and then says nothing.
  });
  const started = Date.now();
  await page.goto('/r/NOSUCHCODE?next=/pro');
  await page.waitForURL(`${WEB_ORIGIN}/pro`, { timeout: 6000 });
  expect(Date.now() - started).toBeLessThan(6000);
});

test('sign-in is not held up by referral answers that never come', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route('**/v1/referrals/**', () => {
    // Never answered.
  });
  try {
    await signInWithEmail(page, identity(testInfo).email);
  } finally {
    await context.close();
  }
});

test('without JavaScript the link still plants the cookie and lands on the home page', async ({
  browser,
}, testInfo) => {
  const owner = await referrer(browser, testInfo);
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`/r/${owner.code}`);
  await page.waitForURL(`${WEB_ORIGIN}/`);
  const cookies = await context.cookies(API_ORIGIN);
  expect(cookies.some((cookie) => cookie.name === 'tipme_ref')).toBe(true);
  await context.close();
});

test('with no link the field is editable: an unknown code is said so and sign-up still goes on', async ({
  page,
}, testInfo) => {
  await openSignUp(page);
  const field = page.getByLabel('Referral code');
  await expect(field).toBeVisible();
  await expect(field).toBeEditable();
  await expect(page.getByText('From a referral link')).toHaveCount(0);
  await field.fill('NOSUCHCODE');
  await field.blur();
  await expect(
    page.getByRole('alert').filter({ hasText: /couldn.t find that code/ }),
  ).toBeVisible();
  await expectAccessible(page);
  const who = identity(testInfo);
  await signInWithEmail(page, who.email, null);
  // Signed in with the unknown code: the account exists and the page moved on.
  await expect(page.getByLabel('6-digit code')).toHaveCount(0);
});

test('a typed code that exists credits its owner', async ({
  browser,
  page,
}, testInfo) => {
  const owner = await referrer(browser, testInfo);
  await openSignUp(page);
  const field = page.getByLabel('Referral code');
  const checked = page.waitForResponse('**/v1/referrals/check');
  await field.fill(owner.code.toLowerCase());
  await field.blur();
  expect(
    ((await (await checked).json()) as { data: { valid: boolean } }).data,
  ).toEqual({
    valid: true,
  });
  await expect(page.getByText(/couldn.t find that code/)).toHaveCount(0);
  const who = identity({ ...testInfo, workerIndex: testInfo.workerIndex + 5 });
  await signInWithEmail(page, who.email, null);
  await expect
    .poll(async () => (await signedUpOn(owner.code)).n, { timeout: 15_000 })
    .toBe(1);
  expect((await signedUpOn(owner.code)).basis).toBe('typed');
});

test('with device matching on, signals go in the bodies (never the address) and are usable', async ({
  browser,
  page,
}, testInfo) => {
  const owner = await referrer(browser, testInfo);
  const config = (route: import('@playwright/test').Route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': WEB_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify({ data: { deviceMatch: true } }),
    });
  await page.route('**/v1/referrals/config', config);
  const seen: { url: string; body: string }[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      /\/v1\/(referrals|auth)\//.test(request.url())
    )
      seen.push({ url: request.url(), body: request.postData() ?? '' });
  });
  await page.goto(`/r/${owner.code}`);
  await page.waitForURL(`${WEB_ORIGIN}/`);
  const visit = seen.find((call) => call.url.endsWith('/v1/referrals/visit'));
  expect(visit).toBeTruthy();
  const signals = JSON.parse(visit!.body).signals;
  expect(deviceSignalsSchema.safeParse(signals).success).toBe(true);
  expect(signals.userAgent).toBeTruthy();
  expect(signals.screen).toBeTruthy();
  expect(signals.timezone).toBeTruthy();
  expect(
    Boolean(signals.canvasHash || signals.webglHash || signals.audioHash),
  ).toBe(true);
  for (const call of seen) expect(call.url).not.toContain('signals');

  await page.goto('/sign-in');
  const who = identity({ ...testInfo, workerIndex: testInfo.workerIndex + 7 });
  await signInWithEmail(page, who.email, null);
  const verify = seen.find((call) => call.url.endsWith('/v1/auth/verify'));
  expect(verify).toBeTruthy();
  const sent = JSON.parse(verify!.body);
  expect(deviceSignalsSchema.safeParse(sent.deviceSignals).success).toBe(true);
  // Sign-in has no field, so never a typed code.
  expect('referralCode' in sent).toBe(false);
});

test('with the feature off there is no field and no signals', async ({
  page,
}, testInfo) => {
  await page.route('**/v1/referrals/config', (route) =>
    route.fulfill({
      status: 404,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': WEB_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify({ error: { code: 'NOT_FOUND' } }),
    }),
  );
  const verifyBodies: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/v1/auth/verify'))
      verifyBodies.push(request.postData() ?? '');
  });
  await openSignUp(page);
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page.getByLabel('Referral code')).toHaveCount(0);
  const who = identity(testInfo);
  await signInWithEmail(page, who.email, null);
  expect(verifyBodies.length).toBeGreaterThan(0);
  expect(verifyBodies[0]).not.toContain('deviceSignals');
  expect(verifyBodies[0]).not.toContain('referralCode');
});
