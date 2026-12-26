import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type Browser,
  type Page,
  type Route,
} from '@playwright/test';
import { REFERRAL_NOTICE_COPY } from '../../packages/contracts/src/copy';
import { deviceSignalsSchema } from '../../packages/contracts/src/referrals';
import {
  expectAccessible,
  identity,
  signInWithEmail,
  signUpRecipient,
} from './helpers';
import { businessOnlyOwner, dashboardNav } from './business-signup-fixtures';
import {
  approveInApprovals,
  enrolOwner,
  openOpsLink,
  secondOwner,
  sql,
} from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// Referral links, Task 8: the /r/<code> page, the locked sign-up field and the signals sent at
// sign-in. Task 9: the dashboard's Referrals page and Ops → Referrals. The e2e stack runs with the referrals switch on (REFERRALS in playwright.config.ts) and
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

/** Sums layout shifts whose sources lie in the sign-up form: from navigation start, or from `countFormShiftFromNow`. */
async function watchFormShift(page: Page, fromStart: boolean) {
  await page.addInitScript((startNow: boolean) => {
    const w = window as unknown as { formShift: number; formFrom: number };
    w.formShift = 0;
    w.formFrom = startNow ? 0 : Infinity;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
        sources?: { node?: Node | null }[];
      })[])
        if (
          !e.hadRecentInput &&
          e.startTime >= w.formFrom &&
          e.sources?.some((s) =>
            (s.node instanceof Element
              ? s.node
              : s.node?.parentElement
            )?.closest('form.auth-form'),
          )
        )
          w.formShift += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  }, fromStart);
}
const countFormShiftFromNow = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { formFrom: number }).formFrom = performance.now();
  });
const formShift = (page: Page) =>
  page.evaluate(() => (window as unknown as { formShift: number }).formShift);

/** A route that waits until the test lets it through. */
function hold() {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  return {
    release,
    released,
    handler: async (route: Route) => {
      await released;
      await route.continue();
    },
  };
}

async function reachSignUpEmailStep(page: Page) {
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

test('the referral field holds its place while the remembered code arrives', async ({
  browser,
  page,
}, testInfo) => {
  const owner = await referrer(browser, testInfo);
  await page.goto(`/r/${owner.code.toLowerCase()}`);
  await page.waitForURL(`${WEB_ORIGIN}/`);

  // Both answers are held until the test lets them through, so the waiting frame can be read.
  const config = hold();
  const pending = hold();
  await page.route('**/v1/referrals/config', config.handler);
  await page.route('**/v1/referrals/pending', pending.handler);
  await watchFormShift(page, false);

  await reachSignUpEmailStep(page);
  // Nothing of the field until the config says referrals are on: no frame to remove if they are off.
  await expect(page.getByLabel('Referral code')).toHaveCount(0);
  config.release();

  // The config is in; the remembered code is not: the frame is there, empty and read-only.
  const field = page.getByLabel('Referral code');
  await expect(field).toBeVisible();
  await expect(field).toHaveValue('');
  await expect(field).toHaveJSProperty('readOnly', true);
  await expect(page.getByText('Checking for a referral link…')).toBeVisible();
  const waiting = await field.boundingBox();

  // From here only the code arriving is measured (the frame's own appearance came with the config).
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await countFormShiftFromNow(page);
  pending.release();
  await expect(field).toHaveValue(owner.code);
  await expect(page.getByText('From a referral link')).toBeVisible();
  const settled = await field.boundingBox();

  expect(waiting).not.toBeNull();
  expect(settled).not.toBeNull();
  expect(Math.abs(settled!.y - waiting!.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(settled!.height - waiting!.height)).toBeLessThanOrEqual(1);
  expect(await formShift(page)).toBe(0);
});

test('with the feature off the sign-up form never shows or shifts a referral field', async ({
  page,
}) => {
  // The off answer is held until the form is on its email step and the fonts are in, so only
  // what the answer itself could move is measured (not the font swap or the fork step).
  const config = hold();
  await page.route('**/v1/referrals/config', async (route) => {
    await config.released;
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': WEB_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify({ error: { code: 'NOT_FOUND' } }),
    });
  });
  try {
    await watchFormShift(page, false);
    await reachSignUpEmailStep(page);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await countFormShiftFromNow(page);
    const answered = page.waitForResponse('**/v1/referrals/config');
    config.release();
    await answered;
    await expect(page.getByLabel('Referral code')).toHaveCount(0);
  } finally {
    // Idempotent: a failed assertion must never leave the held route pending.
    config.release();
  }
  expect(await formShift(page)).toBe(0);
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

/** The calls the /r page makes from the browser (not the API's own link, which is a page load). */
const referralCalls = (url: URL) =>
  /\/v1\/referrals\/(config|visit|pending|check)$/.test(url.pathname);

test('a link whose referral answers never come still moves on within a few seconds', async ({
  page,
}) => {
  await page.route(referralCalls, () => {
    // Never answered: the API connects and then says nothing.
  });
  const started = Date.now();
  await page.goto('/r/NOSUCHCODE?next=/pro');
  await page.waitForURL(`${WEB_ORIGIN}/pro`, { timeout: 6000 });
  expect(Date.now() - started).toBeLessThan(6000);
});

test('a link whose visit answers after the deadline still plants the cookie, through the API link', async ({
  browser,
  page,
}, testInfo) => {
  const owner = await referrer(browser, testInfo);
  // A slow first connection: the visit is held past the page's deadline and never reaches the
  // API, so only the page's way out (the API's own link) can set the cookie.
  await page.route('**/v1/referrals/visit', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.abort().catch(() => {});
  });
  await page.goto(`/r/${owner.code}?next=/pro`);
  await page.waitForURL(`${WEB_ORIGIN}/pro`, { timeout: 10_000 });
  const cookies = await page.context().cookies(API_ORIGIN);
  expect(cookies.some((cookie) => cookie.name === 'tipme_ref')).toBe(true);

  await openSignUp(page);
  await expect(page.getByLabel('Referral code')).toHaveValue(owner.code);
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

// ---- Task 9: Dashboard → Referrals and Ops → Referrals (spec §8) ------------------------------

/** How far the page runs past its width (clientWidth: Linux Chromium has a scrollbar gutter). */
const sideways = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

/**
 * A referrer with a live page who is a BRM, and three people they brought in, set up in the
 * database: one qualified (so past first tip), one with a live page and a first tip, one with no
 * page yet.
 */
async function brmWithPeople(page: Page, testInfo: TestInfo) {
  const who = await signUpRecipient(page, testInfo);
  const [user] = await sql<{ id: string }>(
    'SELECT id FROM users WHERE lower(email) = lower($1)',
    [who.email],
  );
  const userId = user!.id;
  const code = `E${randomUUID().replace(/-/g, '').slice(0, 7).toUpperCase()}`;
  const [made] = await sql<{ id: string }>(
    `INSERT INTO referral_codes (id, code, user_id, custom)
     VALUES (gen_random_uuid(), $1, $2, true) RETURNING id`,
    [code, userId],
  );
  const displayName = `Ada BRM ${randomUUID().slice(0, 4)}`;
  await sql(
    `INSERT INTO referral_brms (id, user_id, display_name, starts_on, created_by)
     VALUES (gen_random_uuid(), $1, $2, (now() AT TIME ZONE 'Africa/Lagos')::date - 10, $1)`,
    [userId, displayName],
  );
  const handles = [`${who.handle}_r1`, `${who.handle}_r2`];
  const people = [
    { handle: handles[0], live: true, firstTip: true, qualified: true },
    { handle: handles[1], live: true, firstTip: true, qualified: false },
    { handle: null, live: false, firstTip: false, qualified: false },
  ];
  for (const [i, person] of people.entries()) {
    const [referred] = await sql<{ id: string }>(
      `INSERT INTO users (id, email, email_verified_at)
       VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
      [`ref${i}.${who.email}`],
    );
    if (person.handle)
      await sql(
        `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state, plan)
         VALUES (gen_random_uuid(), $1, $2, $2, 'Referred person', 'live', 'free')`,
        [referred!.id, person.handle],
      );
    await sql(
      `INSERT INTO referral_attributions
         (id, user_id, code_id, referrer_user_id, basis, created_at, page_live_at,
          first_tip_at, qualified_at)
       VALUES (gen_random_uuid(), $1, $2, $3, 'cookie', now() - interval '3 days',
               CASE WHEN $4::boolean THEN now() - interval '2 days' END,
               CASE WHEN $6::boolean THEN now() - interval '36 hours' END,
               CASE WHEN $5::boolean THEN now() - interval '1 day' END)`,
      [
        referred!.id,
        made!.id,
        userId,
        person.live,
        person.qualified,
        person.firstTip,
      ],
    );
  }
  return { ...who, userId, code, displayName, handles };
}

test('a BRM sees their link, four counts and who they brought in, at 390 and 1440', async ({
  page,
}, testInfo) => {
  const brm = await brmWithPeople(page, testInfo);
  await page.setViewportSize({ width: 1440, height: 900 });
  // The Referrals link draws once the switch answers (/v1/referrals/config); wait for that.
  const switched = page.waitForResponse(
    (r) => r.url().endsWith('/v1/referrals/config') && r.ok(),
  );
  await page.goto('/dashboard');
  await switched;
  // Phones reach it from Home's More links (their tab bar keeps four items).
  await expect(
    page.getByRole('navigation', { name: 'More' }).getByRole('link', {
      name: 'Referrals',
    }),
  ).toBeVisible();
  const answered = page.waitForResponse(
    (r) => r.url().endsWith('/v1/referrals/me') && r.ok(),
  );
  await page
    .getByRole('navigation', { name: 'Dashboard' })
    .getByRole('link', { name: 'Referrals' })
    .click();
  await page.waitForURL(/\/dashboard\/referrals$/);
  await answered;
  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { name: 'Referrals', level: 1, exact: true }),
  ).toBeVisible();
  await expect(main).toContainText(`/r/${brm.code}`);
  const counts = main.getByRole('region', { name: 'Your referrals' });
  await expect(counts).toContainText(/Signed up\s*3/);
  await expect(counts).toContainText(/Page live\s*2/);
  await expect(counts).toContainText(/First tip\s*2/);
  await expect(counts).toContainText(/Qualified\s*1/);
  const people = main.getByRole('table', { name: 'People you brought in' });
  await expect(people.getByRole('row')).toHaveCount(4);
  // First tip (owner, 18 Dec 2026): its own column, between Page live and Qualified.
  await expect(people.getByRole('columnheader')).toHaveText([
    'Name',
    'Kind',
    'Signed up',
    'Page live',
    'First tip',
    'Qualified',
  ]);
  await expect(
    people.getByRole('row').filter({ hasText: `@${brm.handles[0]}` }),
  ).toBeVisible();
  await expect(
    people.getByRole('row').filter({ hasText: 'No page yet' }),
  ).toBeVisible();
  // Never an amount or a flag (spec §8). The page itself: the shell keeps the last page (Home,
  // with its balance) hidden in the DOM for Back.
  await expect(main.locator('.referrals')).not.toContainText(/₦|flag/i);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect
      .poll(() => sideways(page), {
        message: `/dashboard/referrals at ${width}px scrolls sideways`,
      })
      .toBe(0);
    await expect(people).toBeVisible();
    await expectAccessible(page);
  }
});

// The stage filter (owner approved 18 Dec 2026, board F1): brmWithPeople gives one person at each
// of Signed up, First tip and Qualified, and nobody whose furthest stage is Page live.
test('a BRM filters the people by stage with the chips, by mouse and keyboard, and an empty stage offers everyone', async ({
  page,
}, testInfo) => {
  const brm = await brmWithPeople(page, testInfo);
  await page.setViewportSize({ width: 1440, height: 900 });
  const answered = page.waitForResponse(
    (r) => r.url().endsWith('/v1/referrals/me') && r.ok(),
  );
  await page.goto('/dashboard/referrals');
  await answered;
  const main = page.getByRole('main');
  const chips = main.getByRole('group', { name: 'Show people by stage' });
  const chip = (name: string) =>
    chips.getByRole('button', {
      name: new RegExp(`^${name} \\d+ (people|person)$`),
    });
  const people = main.getByRole('table', { name: 'People you brought in' });
  const said = main.locator('.referrals__say');
  // Each person once, under the furthest stage reached: the chips add up to All.
  await expect(chips.getByRole('button')).toHaveText([
    // Each count with a hidden "people" or "person" for screen readers.
    'All 3 people',
    'Signed up 1 person',
    'Page live 0 people',
    'First tip 1 person',
    'Qualified 1 person',
  ]);
  await expect(chip('All')).toHaveAttribute('aria-pressed', 'true');
  await expect(said).toHaveAttribute('role', 'status');
  await expect(said).toHaveText(
    'All 3 people, newest first. Each shows once, under the furthest stage they’ve reached.',
  );
  await expect(people.getByRole('row')).toHaveCount(4);
  // The tiles still count everyone who reached each stage.
  const counts = main.getByRole('region', { name: 'Your referrals' });
  await expect(counts).toContainText(/First tip\s*2/);

  // A pick shows only those people.
  await chip('First tip').click();
  await expect(chip('First tip')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip('All')).toHaveAttribute('aria-pressed', 'false');
  await expect(said).toHaveText(
    '1 person got their first tip. Not qualified yet.',
  );
  await expect(people.getByRole('row')).toHaveCount(2);
  await expect(people).toContainText(`@${brm.handles[1]}`);
  await expect(people).not.toContainText(`@${brm.handles[0]}`);
  await expect(people).not.toContainText('No page yet');
  await expect(counts).toContainText(/First tip\s*2/);

  // The keyboard: Tab to a chip, Enter or Space picks it.
  await chip('All').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(chip('Qualified')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(chip('Qualified')).toHaveAttribute('aria-pressed', 'true');
  await expect(people.getByRole('row')).toHaveCount(2);
  await expect(people).toContainText(`@${brm.handles[0]}`);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(chip('Page live')).toBeFocused();
  await page.keyboard.press(' ');

  // Nobody at Page live: said so, with a way back to everyone.
  await expect(chip('Page live')).toHaveAttribute('aria-pressed', 'true');
  await expect(said).toHaveText('0 people have a live page. No tip yet.');
  await expect(people).toHaveCount(0);
  await expect(
    main.getByRole('heading', { name: 'No one here yet', level: 3 }),
  ).toBeVisible();
  await expect(main).toContainText(
    'People whose page is live but who haven’t had a tip yet show here.',
  );
  await expectAccessible(page);
  const everyone = main.getByRole('button', { name: 'Show everyone' });
  await everyone.focus();
  await page.keyboard.press('Enter');
  await expect(chip('All')).toHaveAttribute('aria-pressed', 'true');
  // The button leaves as it is pressed, so focus goes to All, not the page's top.
  await expect(chip('All')).toBeFocused();
  await expect(people.getByRole('row')).toHaveCount(4);

  // Still never an amount, and the chips wrap on a phone with nothing running sideways.
  await expect(main.locator('.referrals')).not.toContainText(/₦|flag/i);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => sideways(page)).toBe(0);
  await expectAccessible(page);

  // Not remembered: a new visit starts on All.
  await chip('Qualified').click();
  const again = page.waitForResponse(
    (r) => r.url().endsWith('/v1/referrals/me') && r.ok(),
  );
  await page.reload();
  await again;
  await expect(chip('All')).toHaveAttribute('aria-pressed', 'true');
  await expect(people.getByRole('row')).toHaveCount(4);
});

test('a login with only a business reaches Referrals from the phone’s tab bar at 390', async ({
  page,
}, testInfo) => {
  // No page means no Home and so no More links: the tab bar is their only way in on a phone.
  await businessOnlyOwner(page, testInfo);
  await page.setViewportSize({ width: 390, height: 844 });
  // The Referrals link draws once the switch answers (/v1/referrals/config); wait for that.
  const switched = page.waitForResponse(
    (r) => r.url().endsWith('/v1/referrals/config') && r.ok(),
  );
  await page.goto('/dashboard/business');
  await switched;
  await expect(
    page
      .getByRole('main')
      .getByRole('heading', { level: 1, name: 'Mama Put Lekki' }),
  ).toBeVisible({ timeout: 20_000 });
  const bar = dashboardNav(page);
  const referrals = bar.getByRole('link', { name: 'Referrals' });
  await expect(referrals).toBeVisible();
  // In the fixed bar beside Settings, on screen, its label whole.
  const box = (await referrals.boundingBox())!;
  const settings = (await bar
    .getByRole('link', { name: 'Settings' })
    .boundingBox())!;
  expect(box.y).toBeCloseTo(settings.y, 0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height / 2).toBeLessThan(844);
  expect(
    await referrals.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  // Within the bar’s four places (Work would be the fourth).
  await expect(bar.getByRole('link').filter({ visible: true })).toHaveText([
    'Business',
    'Referrals',
    'Settings',
  ]);
  const answered = page.waitForResponse(
    (r) => r.url().endsWith('/v1/referrals/me') && r.ok(),
  );
  await referrals.click();
  await page.waitForURL(/\/dashboard\/referrals$/);
  await answered;
  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { name: 'Referrals', level: 1, exact: true }),
  ).toBeVisible();
  await expect(
    main.getByRole('region', { name: 'Your referrals' }),
  ).toContainText(/Signed up\s*0/);
  await expect(referrals).toHaveAttribute('aria-current', 'page');
  await expect
    .poll(() => sideways(page), {
      message: '/dashboard/referrals at 390px scrolls sideways',
    })
    .toBe(0);
  await expectAccessible(page);
});

test('an ordinary referrer gets a link on first visit, shares it and downloads its QR, with no people list', async ({
  page,
}, testInfo) => {
  // Share answers through a stand-in for the phone's share sheet, so nothing opens.
  await page.addInitScript(() => {
    const shared: unknown[] = [];
    Object.assign(window, { __shared: shared });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: unknown) => {
        shared.push(data);
      },
    });
  });
  const who = await signUpRecipient(page, testInfo);
  const answered = page.waitForResponse(
    (r) => r.url().endsWith('/v1/referrals/me') && r.ok(),
  );
  await page.goto('/dashboard/referrals');
  await answered;
  const main = page.getByRole('main');
  const counts = main.getByRole('region', { name: 'Your referrals' });
  await expect(counts).toContainText(/Signed up\s*0/);
  await expect(main.getByRole('table')).toHaveCount(0);
  await expect(main).not.toContainText(/People you brought in|No one yet/);
  const [code] = await sql<{ code: string }>(
    `SELECT c.code FROM referral_codes c JOIN users u ON u.id = c.user_id
      WHERE lower(u.email) = lower($1) AND c.switched_off_at IS NULL`,
    [who.email],
  );
  expect(code?.code).toMatch(/^[A-Z2-9]{7}$/);
  await expect(main).toContainText(`/r/${code!.code}`);

  await main.getByRole('button', { name: 'Share' }).click();
  // The page's own status line (the shell has a toast region too).
  await expect(
    main.getByRole('status').filter({ hasText: 'Shared' }),
  ).toBeVisible();
  const shared = await page.evaluate(
    () => (window as unknown as { __shared: { url: string }[] }).__shared,
  );
  expect(shared).toHaveLength(1);
  expect(shared[0]!.url).toMatch(new RegExp(`/r/${code!.code}$`));

  const download = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Download QR code' }).click();
  expect((await download).suggestedFilename()).toBe(
    `tipme-referral-${code!.code}.png`,
  );
});

/** Staff whose role holds only these permissions (granted as Owner, then moved to the role). */
async function staffWith(
  page: Page,
  testInfo: TestInfo,
  permissions: string[],
) {
  const person = await enrolOwner(page, testInfo);
  const [role] = await sql<{ id: string }>(
    `INSERT INTO roles (id, name, description) VALUES ($1, $1, '') RETURNING id`,
    [`ref-${randomUUID().slice(0, 8)}`],
  );
  for (const permission of permissions)
    await sql(
      'INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)',
      [role!.id, permission],
    );
  await sql(
    `UPDATE staff SET role_id = $1
      WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($2))`,
    [role!.id, person.email],
  );
  return person;
}

test('staff with referrals.view only see BRMs, flags and the rule, but no way to change them', async ({
  page,
}, testInfo) => {
  await staffWith(page, testInfo, ['referrals.view']);
  // The admin frame draws once /v1/ops/me answers; wait for that, not for a longer timeout.
  const frame = page.waitForResponse(
    (r) => r.url().endsWith('/v1/ops/me') && r.ok(),
  );
  await page.reload();
  await frame;
  await openOpsLink(page, 'Referrals');
  await page.waitForURL(/\/ops\/referrals$/);
  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { name: 'Referrals', level: 1, exact: true }),
  ).toBeVisible();
  await expect(
    main.getByRole('heading', { name: 'BRMs', exact: true }),
  ).toBeVisible();
  await expect(
    main.getByRole('heading', { name: 'Flags to look at', exact: true }),
  ).toBeVisible();
  await expect(
    main.getByRole('heading', {
      name: 'When a referral qualifies',
      exact: true,
    }),
  ).toBeVisible();
  await expect(main.getByText(/2 tips/)).toBeVisible();
  await expect(
    main.getByRole('button', { name: /Make someone a BRM/ }),
  ).toHaveCount(0);
  await expect(
    main.getByRole('button', { name: /Change the rule/ }),
  ).toHaveCount(0);
  await expect(
    main.getByRole('button', {
      name: /Clear|Exclude|End|Custom code|Switch code off/,
    }),
  ).toHaveCount(0);
  await expectAccessible(page);
});

test('staff with referrals.manage make a BRM, open their referrals, clear a flag and download the CSV', async ({
  browser,
  page,
}, testInfo) => {
  // The BRM-to-be and a flagged referral of theirs, made in their own browser.
  const context = await browser.newContext();
  const brmPage = await context.newPage();
  const brm = await brmWithPeople(brmPage, {
    ...testInfo,
    workerIndex: testInfo.workerIndex + 2,
  });
  await sql('DELETE FROM referral_brms WHERE user_id = $1', [brm.userId]);
  const [flagged] = await sql<{ id: string }>(
    `SELECT a.id FROM referral_attributions a JOIN profiles p ON p.user_id = a.user_id
      WHERE p.handle = $1`,
    [brm.handles[1]],
  );
  await sql(
    `INSERT INTO referral_flags (id, attribution_id, kind, created_at)
     VALUES (gen_random_uuid(), $1, 'same_device', now())`,
    [flagged!.id],
  );

  await enrolOwner(page, testInfo);
  await openOpsLink(page, 'Referrals');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Make someone a BRM…' }).click();
  const form = main.getByRole('form', { name: 'Make someone a BRM' });
  await form.getByLabel('Their email address').fill(brm.email);
  const name = `Kemi BRM ${randomUUID().slice(0, 4)}`;
  await form.getByLabel('Name staff see').fill(name);
  await form.getByRole('button', { name: 'Make BRM' }).click();
  await expect(main.getByTestId('action-outcome')).toContainText(
    `${name} is a BRM`,
  );
  const row = main
    .getByRole('table', { name: 'BRMs', exact: true })
    .getByRole('row')
    .filter({ hasText: name });
  await expect(row).toContainText(brm.code);
  // Signed up, page live, first tip, qualified.
  await expect(row).toContainText(/3\s*2\s*2\s*1/);

  await row.getByRole('button', { name: 'View referrals' }).click();
  const theirs = main.getByRole('table', { name: `Referrals by ${name}` });
  await expect(theirs.getByRole('row')).toHaveCount(4);
  await expect(theirs).toContainText('Link opened');
  await expect(
    theirs.getByRole('row').filter({ hasText: `@${brm.handles[1]}` }),
  ).toContainText('Same device');
  // Every control drawn, at a phone's width and a desktop's: nothing runs sideways, and it passes
  // the accessibility check.
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect
      .poll(() => sideways(page), {
        message: `/ops/referrals at ${width}px scrolls sideways`,
      })
      .toBe(0);
    await expectAccessible(page);
  }
  await page.setViewportSize({ width: 1280, height: 720 });

  // The flag queue: clear it, with a reason.
  const queue = main.getByRole('table', {
    name: 'Flags to look at',
    exact: true,
  });
  const flagRow = queue
    .getByRole('row')
    .filter({ hasText: `@${brm.handles[1]}` });
  await flagRow
    .getByRole('button', { name: 'Clear the Same device flag…' })
    .click();
  await flagRow
    .getByLabel('Why clear this flag?')
    .fill('Checked: family members on one phone');
  await flagRow.getByRole('button', { name: 'Clear flag' }).click();
  await expect(
    main.getByTestId('action-outcome').filter({ hasText: 'Cleared' }),
  ).toContainText(`@${brm.handles[1]}`);
  // Looked at: it leaves the queue.
  await expect(flagRow).toHaveCount(0);

  const download = page.waitForEvent('download');
  await row.getByRole('button', { name: 'Download CSV' }).click();
  expect((await download).suggestedFilename()).toBe('tipme-brm-referrals.csv');

  // Any referrer's code, not only a BRM's, can be switched off from their referrals.
  const code = main.getByRole('group', { name: `Code ${brm.code}` });
  await code.getByRole('button', { name: 'Switch code off…' }).click();
  await code
    .getByLabel('Why switch this code off?')
    .fill('Many sign-ups from one phone this week');
  await code.getByRole('button', { name: 'Switch off' }).click();
  await expect(
    main.getByTestId('action-outcome').filter({ hasText: 'is off' }),
  ).toContainText(brm.code);
  // Read again: the code is off, so nothing offers to switch it off.
  await expect(code).toHaveCount(0);
  await expect(row).toContainText('Code off');

  // The BRM's own dashboard now shows the link switched off: muted, with no Copy or Share.
  const answered = brmPage.waitForResponse(
    (r) => r.url().endsWith('/v1/referrals/me') && r.ok(),
  );
  await brmPage.goto('/dashboard/referrals');
  await answered;
  const brmMain = brmPage.getByRole('main');
  await expect(brmMain.locator('.referrals__url--off')).toContainText(
    `/r/${brm.code}`,
  );
  await expect(brmMain.getByRole('button', { name: /Copy/ })).toHaveCount(0);
  await expect(brmMain.getByRole('button', { name: /Share/ })).toHaveCount(0);
  await context.close();
});

// The stage filter on a referrer's referrals (owner approved 18 Dec 2026, board F2).
test('staff pick a stage for a referrer’s referrals; an excluded one stays under its stage; an empty stage offers all', async ({
  browser,
  page,
}, testInfo) => {
  const context = await browser.newContext();
  const brm = await brmWithPeople(await context.newPage(), {
    ...testInfo,
    workerIndex: testInfo.workerIndex + 2,
  });
  await context.close();
  // Excluded, but its furthest stage is still First tip.
  await sql(
    `UPDATE referral_attributions SET excluded_at = now(), excluded_reason = 'e2e'
      WHERE user_id = (SELECT user_id FROM profiles WHERE handle = $1)`,
    [brm.handles[1]],
  );

  await staffWith(page, testInfo, ['referrals.view']);
  const frame = page.waitForResponse(
    (r) => r.url().endsWith('/v1/ops/me') && r.ok(),
  );
  await page.reload();
  await frame;
  await openOpsLink(page, 'Referrals');
  await page.waitForURL(/\/ops\/referrals$/);
  const main = page.getByRole('main');
  const finder = main.getByRole('form', { name: 'Find a referrer' });
  // No Stage until a referrer's referrals have loaded.
  await expect(finder.getByLabel('Stage')).toHaveCount(0);
  await finder.getByLabel('Account id').fill(brm.userId);
  await finder.getByRole('button', { name: 'Show referrals' }).click();
  const theirs = main.getByRole('table', {
    name: `Referrals by account …${brm.userId.slice(-6)}`,
  });
  await expect(theirs.getByRole('row')).toHaveCount(4);
  const stage = finder.getByLabel('Stage');
  await expect(stage).toHaveValue('all');
  await expect(stage.locator('option')).toHaveText([
    'All · 3',
    'Signed up, page not live yet · 1',
    'Page live, no tip yet · 0',
    'First tip, not qualified yet · 1',
    'Qualified · 1',
  ]);
  const said = main.locator('.ops-referrals-say');
  await expect(said).toHaveAttribute('role', 'status');
  await expect(said).toHaveText('All 3 referrals, newest first.');

  // The list changes as soon as a stage is picked; no reload.
  let reads = 0;
  page.on('request', (r) => {
    if (r.url().includes('/v1/ops/referrals/referrers/')) reads += 1;
  });
  await stage.selectOption({ label: 'First tip, not qualified yet · 1' });
  await expect(theirs.getByRole('row')).toHaveCount(2);
  const excluded = theirs
    .getByRole('row')
    .filter({ hasText: `@${brm.handles[1]}` });
  await expect(excluded).toContainText('Excluded');
  await expect(said).toHaveText(
    'Showing 1 of 3 · First tip, not qualified yet.',
  );
  expect(reads).toBe(0);

  // The keyboard: Tab from Account id reaches Stage, and typing a stage's first letter picks it (a
  // closed select's type-ahead, the same on every platform, unlike the arrows).
  await finder.getByLabel('Account id').focus();
  await page.keyboard.press('Tab');
  await expect(stage).toBeFocused();
  await page.keyboard.type('Q');
  await expect(stage).toHaveValue('qualified');
  await expect(theirs.getByRole('row')).toHaveCount(2);
  await expect(theirs).toContainText(`@${brm.handles[0]}`);
  // (A second letter straight after would join the first as one search, so pick the next by label.)
  await stage.selectOption({ label: 'Page live, no tip yet · 0' });

  // Empty: said so, with a way back to All.
  await expect(theirs).toHaveCount(0);
  await expect(said).toHaveText('Showing 0 of 3 · Page live, no tip yet.');
  await expect(
    main.getByRole('heading', { name: 'No referrals at this stage' }),
  ).toBeVisible();
  await expect(main).toContainText('Pick another stage, or All.');
  await expectAccessible(page);
  await main.getByRole('button', { name: 'Show all' }).click();
  await expect(stage).toHaveValue('all');
  await expect(stage).toBeFocused();
  await expect(theirs.getByRole('row')).toHaveCount(4);

  // Another referrer, then back to this one: back on All, not the old pick.
  await stage.selectOption({ label: 'Qualified · 1' });
  await expect(theirs.getByRole('row')).toHaveCount(2);
  const nobody = randomUUID();
  await finder.getByLabel('Account id').fill(nobody);
  await finder.getByRole('button', { name: 'Show referrals' }).click();
  await expect(
    main.getByRole('heading', {
      name: `No referrals by account …${nobody.slice(-6)}`,
    }),
  ).toBeVisible();
  await expect(stage).toHaveCount(0);
  await finder.getByLabel('Account id').fill(brm.userId);
  await finder.getByRole('button', { name: 'Show referrals' }).click();
  await expect(theirs.getByRole('row')).toHaveCount(4);
  await expect(stage).toHaveValue('all');
  await expect(said).toHaveText('All 3 referrals, newest first.');

  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect.poll(() => sideways(page)).toBe(0);
  }
});

test('with the feature off the dashboard has no Referrals link, and the page says it is not on', async ({
  page,
}, testInfo) => {
  const off = (route: import('@playwright/test').Route) =>
    route.fulfill({
      status: 404,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': WEB_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify({ error: { code: 'NOT_FOUND' } }),
    });
  await page.route('**/v1/referrals/config', off);
  await page.route('**/v1/referrals/me', off);
  await signUpRecipient(page, testInfo);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/dashboard');
  const nav = page.getByRole('navigation', { name: 'Dashboard' });
  await expect(nav.getByRole('link', { name: 'Tips' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Referrals' })).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'More' }).getByRole('link', {
      name: 'Referrals',
    }),
  ).toHaveCount(0);
  await page.goto('/dashboard/referrals');
  await expect(page.getByText('Referral links aren’t on yet')).toBeVisible();
});

// ---- Staff actions on BRMs, the rule and single referrals (referral follow-ups, Task 8) ------

/** Today's calendar date in Lagos (YYYY-MM-DD), as staff read it: never the runner's own date. */
const lagosToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(
    new Date(),
  );

/** A BRM's row in Ops → Referrals, found by the name staff see (unique per test). */
const brmRow = (main: ReturnType<Page['getByRole']>, displayName: string) =>
  main
    .getByRole('table', { name: 'BRMs', exact: true })
    .getByRole('row')
    .filter({ hasText: displayName });

test('staff with referrals.manage give a BRM a custom code and end their period', async ({
  browser,
  page,
}, testInfo) => {
  const context = await browser.newContext();
  const brmPage = await context.newPage();
  const brm = await brmWithPeople(brmPage, testInfo);
  await enrolOwner(page, testInfo);
  await openOpsLink(page, 'Referrals');
  const main = page.getByRole('main');
  const row = brmRow(main, brm.displayName);
  await expect(row).toContainText(brm.code);

  // A code never repeats, so each run (and each of the burn-in repeats) draws its own: 8 + worker
  // + 6 hex digits is at most 17 characters, inside 4 to 20 of letters, digits and hyphens.
  const code = `E2E-BRM-${testInfo.workerIndex}-${randomUUID().slice(0, 6).toUpperCase()}`;
  expect(code).toMatch(/^[A-Z0-9-]{4,20}$/);
  await row.getByRole('button', { name: 'Custom code…' }).click();
  await row.getByLabel('New code').fill(code);
  await row.getByRole('button', { name: 'Set code' }).click();
  await expect(main.getByTestId('action-outcome')).toContainText(
    `${brm.displayName}’s code is now ${code}`,
  );
  await expect(row).toContainText(code);
  await expect(row).not.toContainText(brm.code);

  // The BRM's own dashboard shows the new link.
  const answered = brmPage.waitForResponse(
    (r) => r.url().endsWith('/v1/referrals/me') && r.ok(),
  );
  await brmPage.goto('/dashboard/referrals');
  await answered;
  await expect(brmPage.getByRole('main')).toContainText(`/r/${code}`);

  // End the period on today's Lagos date.
  const today = lagosToday();
  await row.getByRole('button', { name: 'End…' }).click();
  await row.getByLabel('Last day').fill(today);
  await row
    .getByLabel('Why end it now?')
    .fill('The brand contract ended this week');
  await row
    .getByRole('button', { name: 'End BRM period', exact: true })
    .click();
  await expect(main.getByTestId('action-outcome')).toContainText(
    `${brm.displayName}’s BRM period ends`,
  );
  // The date is written as the page writes it (the browser's own month names).
  const written = await page.evaluate(
    (date) =>
      new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }),
    today,
  );
  await expect(row).toContainText(`to ${written}`);
  await expect(row).not.toContainText('to now');
  await expect(row.getByRole('button', { name: 'End…' })).toHaveCount(0);
  await context.close();
});

/** The qualifying rule as this test found it, put back whatever happens; returns what it found. */
async function withRuleRestored(run: () => Promise<void>) {
  const [before] = await sql<{
    min_tips: number;
    min_total_minor: string;
    window_days: number;
  }>(
    'SELECT min_tips, min_total_minor, window_days FROM referral_settings WHERE id = 1',
  );
  try {
    await run();
  } finally {
    if (before)
      await sql(
        `UPDATE referral_settings SET min_tips = $1, min_total_minor = $2, window_days = $3 WHERE id = 1`,
        [before.min_tips, before.min_total_minor, before.window_days],
      );
    else await sql('DELETE FROM referral_settings WHERE id = 1');
  }
  return before;
}

// @alone: the rule is one setting for every referral, so no other test may read it meanwhile.
test('@alone staff with referrals.manage change the rule, and it is put back after', async ({
  page,
}, testInfo) => {
  const before = await withRuleRestored(async () => {
    await enrolOwner(page, testInfo);
    await openOpsLink(page, 'Referrals');
    const main = page.getByRole('main');
    await main.getByRole('button', { name: 'Change the rule…' }).click();
    const form = main.getByRole('form', { name: 'Change the rule' });
    await form.getByLabel('Tips needed').fill('3');
    await form.getByLabel('Their total, in naira').fill('3,000');
    await form.getByLabel('Why change it?').fill('Trying a stricter rule');
    await form.getByRole('button', { name: 'Save the rule' }).click();
    await expect(main.getByTestId('action-outcome')).toContainText(
      'The new rule applies to referrals that haven’t qualified yet.',
    );
    const rule = main.getByText(/^At least \d+ tips? totalling/);
    await expect(rule).toContainText('3 tips');
    await expect(rule).toContainText('₦3,000');
  });
  // Back to exactly what it was before the test.
  const [after] = await sql<{ min_tips: number; min_total_minor: string }>(
    'SELECT min_tips, min_total_minor FROM referral_settings WHERE id = 1',
  );
  expect(after?.min_tips).toBe(before?.min_tips);
  expect(after?.min_total_minor).toBe(before?.min_total_minor);
});

test('excluding a referral and changing its referrer each need a second person', async ({
  browser,
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const sourceContext = await browser.newContext();
  const targetContext = await browser.newContext();
  const source = await brmWithPeople(await sourceContext.newPage(), testInfo);
  const target = await brmWithPeople(await targetContext.newPage(), testInfo);
  await enrolOwner(page, testInfo);
  // The second person exists before the ask, so the ask waits instead of running alone.
  const other = await secondOwner(browser, testInfo);
  await openOpsLink(page, 'Referrals');
  const main = page.getByRole('main');
  const sourceRow = brmRow(main, source.displayName);
  const targetRow = brmRow(main, target.displayName);
  const count = (row: ReturnType<typeof brmRow>, stage: string) =>
    row.locator(`td[data-label="${stage}"]`);
  await expect(count(sourceRow, 'Signed up')).toHaveText('3');
  await expect(count(sourceRow, 'First tip')).toHaveText('2');
  await expect(count(sourceRow, 'Qualified')).toHaveText('1');

  const waiting = main
    .getByTestId('action-outcome')
    .filter({ hasText: 'Waiting for a second person' });
  const theirs = main.getByRole('table', {
    name: `Referrals by ${source.displayName}`,
    exact: true,
  });
  const personRow = (handle: string) =>
    theirs.getByRole('row').filter({ hasText: `@${handle}` });
  const openSource = async () => {
    await sourceRow.getByRole('button', { name: 'View referrals' }).click();
    await expect(theirs).toBeVisible();
  };

  // Exclude the qualified referral: nothing changes until the second person approves.
  await openSource();
  const first = personRow(source.handles[0]!);
  await first.getByRole('button', { name: 'Exclude…' }).click();
  await first
    .getByLabel('Why exclude this referral?')
    .fill('Signed up by the referrer themselves');
  await first.getByRole('button', { name: 'Ask to exclude' }).click();
  await expect(waiting).toBeVisible();
  await expect(count(sourceRow, 'Signed up')).toHaveText('3');
  expect(
    (await approveInApprovals(other.page, other, `@${source.handles[0]}`)).ok(),
  ).toBe(true);

  // Read again: the referral no longer counts, and the list marks it.
  await page.reload();
  await expect(count(sourceRow, 'Signed up')).toHaveText('2');
  await expect(count(sourceRow, 'Page live')).toHaveText('1');
  await expect(count(sourceRow, 'First tip')).toHaveText('1');
  await expect(count(sourceRow, 'Qualified')).toHaveText('0');
  await openSource();
  await expect(personRow(source.handles[0]!)).toContainText('Excluded');
  await expect(
    personRow(source.handles[0]!).getByRole('button', { name: 'Exclude…' }),
  ).toHaveCount(0);

  // Change the other referral's referrer to the second BRM's code.
  const second = personRow(source.handles[1]!);
  await second.getByRole('button', { name: 'Change referrer…' }).click();
  await second.getByLabel(/Their new referrer.s code/).fill(target.code);
  await second
    .getByLabel('Why change the referrer?')
    .fill('They were brought in by the other manager');
  await second.getByRole('button', { name: 'Ask to change' }).click();
  await expect(waiting).toBeVisible();
  await expect(count(targetRow, 'Signed up')).toHaveText('3');
  expect(
    (await approveInApprovals(other.page, other, `@${source.handles[1]}`)).ok(),
  ).toBe(true);

  // The referral left the first BRM's list and joined the second's.
  await page.reload();
  await expect(count(sourceRow, 'Signed up')).toHaveText('1');
  await expect(count(targetRow, 'Signed up')).toHaveText('4');
  await targetRow.getByRole('button', { name: 'View referrals' }).click();
  const targets = main.getByRole('table', {
    name: `Referrals by ${target.displayName}`,
    exact: true,
  });
  await expect(
    targets.getByRole('row').filter({ hasText: `@${source.handles[1]}` }),
  ).toBeVisible();
  await other.context.close();
  await sourceContext.close();
  await targetContext.close();
});

// ---- Referral notifications, Task 9: the bell and the Settings switch -------------------------

test('a person made a BRM finds the notice in the bell and follows it to Referrals, at 390 and 1440', async ({
  browser,
  page,
}, testInfo) => {
  // The BRM-to-be, in their own browser, with a page (so the dashboard has its bell).
  const context = await browser.newContext();
  const brmPage = await context.newPage();
  const brm = await signUpRecipient(brmPage, {
    ...testInfo,
    workerIndex: testInfo.workerIndex + 2,
  });
  // The ops pages and the bell answer through live updates; no stream is held open here.
  await brmPage.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );

  // Staff make them a BRM through Ops → Referrals, with the switch on.
  await enrolOwner(page, testInfo);
  await page.route('**/v1/ops/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await openOpsLink(page, 'Referrals');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Make someone a BRM…' }).click();
  const form = main.getByRole('form', { name: 'Make someone a BRM' });
  await form.getByLabel('Their email address').fill(brm.email);
  const name = `Ada Okafor ${randomUUID().slice(0, 4)}`;
  await form.getByLabel('Name staff see').fill(name);
  await form.getByRole('button', { name: 'Make BRM' }).click();
  await expect(main.getByTestId('action-outcome')).toContainText(
    `${name} is a BRM`,
  );

  for (const width of [390, 1440]) {
    await brmPage.setViewportSize({
      width,
      height: width === 390 ? 844 : 900,
    });
    await brmPage.goto('/dashboard/settings');
    const bell = brmPage.getByRole('button', { name: /^Notifications, / });
    // Opening the bell marks what it lists as read, and the list itself keeps read notices: so
    // the unread count is awaited on the first pass only (the bell polls every 10 s), and the
    // second pass finds the same notice by its title with the bell reading "none unread".
    if (width === 390)
      await expect(bell).toHaveAccessibleName(
        /^Notifications, [1-9]\d* unread$/,
        { timeout: 30_000 },
      );
    await bell.click();
    const panel = brmPage.locator('#notification-list');
    const notice = panel
      .getByRole('listitem')
      .filter({ hasText: REFERRAL_NOTICE_COPY.brmMadeTitle });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('shows on your Referrals page');
    // No amount, email address or flag in the notice (the person's own @handle is not in it).
    await expect(notice).not.toContainText(/₦|@\S+\.\S+|flag/i);
    await notice
      .getByRole('link', { name: REFERRAL_NOTICE_COPY.seeReferrals })
      .click();
    await brmPage.waitForURL(/\/dashboard\/referrals$/);
    await expect(
      brmPage
        .getByRole('main')
        .getByRole('heading', { name: 'Referrals', level: 1, exact: true }),
    ).toBeVisible();
    await expect
      .poll(() => sideways(brmPage), {
        message: `/dashboard/referrals at ${width}px scrolls sideways`,
      })
      .toBe(0);
  }
  await context.close();
});

test('Settings shows the daily referral summary switch while referrals are on', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo, { live: false });
  // signUpRecipient already ends on /dashboard/settings, so this is a hash
  // move in the same page and the cached referral config is not fetched
  // again. The visible switch is the signal that the config has loaded.
  await page.goto('/dashboard/settings#emails');
  const section = page.locator('#emails');
  const summary = section.getByLabel(REFERRAL_NOTICE_COPY.summaryPref);
  await expect(summary).toBeVisible();
  // Turned off, saved, and still off after a reload.
  await summary.uncheck();
  await section.getByRole('button', { name: /Save/ }).click();
  await expect(section.getByRole('status')).toHaveText('Saved.');
  await page.reload();
  await expect(
    page.locator('#emails').getByLabel(REFERRAL_NOTICE_COPY.summaryPref),
  ).not.toBeChecked();
});

test('a login with only a business has the bell, and turns the daily referral summary off in Settings', async ({
  page,
}, testInfo) => {
  // A business owner with no page can refer, so their notices and the summary switch reach them.
  await businessOnlyOwner(page, testInfo);
  await page.goto('/dashboard/settings#emails');
  await expect(
    page.getByRole('button', { name: /^Notifications, / }),
  ).toBeVisible({ timeout: 20_000 });
  const section = page.locator('#emails');
  const summary = section.getByLabel(REFERRAL_NOTICE_COPY.summaryPref);
  await expect(summary).toBeVisible();
  await expect(summary).toBeChecked();
  // Greetings and updates go to every login with an email, so this one gets
  // that switch too. The page's own switches don't apply with no page.
  const updates = section.getByLabel('Greetings, tips and updates from TipMe');
  await expect(updates).toBeChecked();
  await expect(section.getByRole('checkbox')).toHaveCount(2);
  await summary.uncheck();
  await updates.uncheck();
  await section.getByRole('button', { name: 'Save notifications' }).click();
  await expect(section.getByRole('status')).toHaveText('Saved.');
  await page.reload();
  await expect(summary).not.toBeChecked();
  await expect(updates).not.toBeChecked();
});
