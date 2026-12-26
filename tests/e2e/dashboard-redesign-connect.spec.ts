import { expect, test, type Page, type Route } from '@playwright/test';
import type { AuthorizeCheck } from '../../packages/contracts/src';
import { ok } from './developer-stubs';
import { expectAccessible, fitsViewport } from './helpers';
import { answer } from './redesign-join';
import { redesignOn } from './redesign-preview';
import { WEB_ORIGIN } from './stack';

// Letting another app into a TipMe account, redesigned (batch 7, approved 25 Dec 2026). The check,
// Allow, Cancel and the code are today's (use-consent.ts), covered for today's page by
// oauth-consent.spec.ts and for real by tests/integration/oauth-app-api.test.mjs.
test.slow();

const QUERY =
  'response_type=code&client_id=app_abcdefghijklmnopqrstuvwx&redirect_uri=https%3A%2F%2Fbooks.example.com%2Fback&scope=pages%3Aread&state=xyz';
const APP = {
  clientId: 'app_abcdefghijklmnopqrstuvwx',
  name: 'Example Books',
  website: 'https://books.example.com',
  privacyUrl: 'https://books.example.com/privacy',
  logoUploadId: null,
  reviewed: true,
};
type Ask = Extract<AuthorizeCheck, { view: 'ask' }>;
const ASK: Ask = {
  view: 'ask',
  app: APP,
  mode: 'live',
  own: false,
  liveCode: false,
  handle: 'kemi',
  scopes: [
    { id: 'pages:read', status: 'ask' },
    { id: 'tips:read', status: 'ask' },
    { id: 'tips.messages:read', status: 'ask' },
  ],
};
const ALL = [
  'pages:read',
  'checkouts:write',
  'tips:read',
  'tips.messages:read',
  'balance:read',
  'payouts:read',
  'events:read',
] as const;

const headers = {
  'access-control-allow-origin': WEB_ORIGIN,
  'access-control-allow-credentials': 'true',
  'access-control-allow-methods': 'GET, POST',
  'access-control-allow-headers': 'authorization, content-type',
};
/** Opens the page on the API's answer; `decide` answers Allow and Cancel, or refuses with a code. */
async function open(
  page: Page,
  check: AuthorizeCheck | number,
  decide: AuthorizeCheck | string = 'INTERNAL_ERROR',
) {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  const sent: Record<string, unknown>[] = [];
  await page.route('**/v1/oauth/authorize/**', (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          ...headers,
          'access-control-allow-headers':
            request.headers()['access-control-request-headers'] ?? '',
        },
      });
    const refuse = (status: number, code: string) =>
      route.fulfill({ status, headers, json: { error: { code } } });
    if (new URL(request.url()).pathname.endsWith('/check'))
      return typeof check === 'number' ? refuse(check, 'X') : ok(route, check);
    sent.push(request.postDataJSON());
    return typeof decide === 'string'
      ? refuse(decide === 'INTERNAL_ERROR' ? 500 : 400, decide)
      : ok(route, decide);
  });
  await page.goto(`/oauth/authorize?${QUERY}`);
  return sent;
}
const back = (path: string): AuthorizeCheck => ({
  view: 'auto',
  redirect: `${WEB_ORIGIN}${path}`,
});

const main = (page: Page) => page.locator('.pub main');
const heart = (page: Page) => main(page).locator('.dr-heart');
const allow = (page: Page) => page.getByRole('button', { name: 'Allow' });
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel' });
const title = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
async function sound(page: Page) {
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
}

test('who asks, everything it can see, what it never can, then two equal buttons @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  const sent = await open(
    page,
    { ...ASK, scopes: ALL.map((id) => ({ id, status: 'ask' })) },
    back('/legal/terms?code=c0de&state=xyz'),
  );
  await title(page, 'Example Books wants to connect to your TipMe account');
  await expect(main(page)).toContainText('books.example.com');
  await expect(main(page)).toContainText('Reviewed by TipMe');
  await expect(main(page)).toContainText('Signed in as @kemi');
  await expect(
    page.getByRole('region', { name: 'It will be able to' }).locator('li'),
  ).toHaveCount(ALL.length);
  await expect(main(page)).toContainText('It can never move money, withdraw');
  await expect(heart(page)).toHaveCount(0);
  await expect(page.locator('.site-header')).toBeHidden();
  const [a, c] = [
    (await allow(page).boundingBox())!,
    (await cancel(page).boundingBox())!,
  ];
  expect([Math.round(a.width), Math.round(a.height)]).toEqual([
    Math.round(c.width),
    Math.round(c.height),
  ]);
  // Nobody allows before the whole list: the buttons come after it.
  const never = (await main(page).locator('.pub-never').boundingBox())!;
  expect(a.y).toBeGreaterThan(never.y + never.height);
  await sound(page);
  // The app's black tile would vanish on the dark page.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(main(page).locator('.pub-app')).toHaveCSS(
    'background-color',
    'rgb(255, 255, 255)',
  );
  await sound(page);
  await allow(page).click();
  await page.waitForURL(/\/legal\/terms\?code=c0de&state=xyz$/);
  expect(sent).toEqual([{ query: QUERY, decision: 'allow' }]);
});

test('Cancel goes back to the app; a failed Allow says nothing was shared', async ({
  page,
}) => {
  await redesignOn(page);
  await open(page, ASK);
  await allow(page).click();
  await expect(page.locator('.pub-note[role="alert"]')).toContainText(
    'That didn’t go throughNothing was shared. Try again.',
  );
  await expect(allow(page)).toBeEnabled();
  await sound(page);
  const sent = await open(
    page,
    ASK,
    back('/legal/privacy?error=access_denied'),
  );
  await cancel(page).click();
  await page.waitForURL(/\/legal\/privacy\?error=access_denied$/);
  expect(sent).toMatchObject([{ decision: 'cancel' }]);
});

test('a fee comes first, a raised one asks again, and Allow sends its token', async ({
  page,
}) => {
  await redesignOn(page);
  const fee = { kind: 'percent', bps: 500, isNew: false } as const;
  const sent = await open(
    page,
    { ...ASK, fee, feeToken: 'tok_shown' },
    back('/legal/terms'),
  );
  await expect(main(page).locator('.pub-fee')).toContainText(
    'Adds 5% to each tip to you, paid by supporters',
  );
  await expect(main(page).locator('.pub-fee')).toContainText(
    'the supporter pays ₦5,250 and Example Books gets ₦250',
  );
  await sound(page);
  await allow(page).click();
  await page.waitForURL(/\/legal\/terms$/);
  expect(sent).toMatchObject([{ feeToken: 'tok_shown' }]);

  await open(page, {
    ...ASK,
    scopes: [{ id: 'pages:read', status: 'had' }],
    fee: { ...fee, bps: 700, isNew: true, was: { kind: 'percent', bps: 500 } },
  });
  await title(page, 'Example Books is asking again');
  await expect(main(page).locator('.pub-fee')).toContainText(
    'Its fee goes up: 5% → 7%',
  );
  await expect(main(page)).toContainText('Already allowed');
  await sound(page);
});

test('test mode, one more thing, and your own app with its emailed code', async ({
  page,
}) => {
  await redesignOn(page);
  await open(page, { ...ASK, mode: 'test', app: { ...APP, reviewed: false } });
  await expect(main(page)).toContainText('Test mode: no real money');
  await expect(main(page)).toContainText('(not checked yet)');
  await expect(main(page)).toContainText('Not yet reviewed by TipMe');
  await open(page, {
    ...ASK,
    scopes: [
      { id: 'pages:read', status: 'had' },
      { id: 'balance:read', status: 'new' },
    ],
  });
  await title(page, 'Example Books is asking for one more thing');
  await expect(page.getByText('New', { exact: true })).toBeVisible();

  const sent = await open(
    page,
    {
      ...ASK,
      own: true,
      liveCode: true,
      app: { ...APP, reviewed: false },
    },
    'CODE_INVALID',
  );
  await answer(page, '/v1/me/developer/keys/code', { data: { sent: true } });
  await expect(main(page)).toContainText('This is your own app');
  await expect(allow(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByText('Code sent. Check your email.')).toBeVisible();
  await expect(allow(page)).toBeDisabled();
  await page.getByLabel('Code from your email').fill('204816');
  await allow(page).click();
  await expect(page.getByText(/^That code isn’t right/)).toBeVisible();
  await expect(page.getByLabel('Code from your email')).toHaveValue('204816');
  expect(sent).toMatchObject([{ decision: 'allow', emailCode: '204816' }]);
  await sound(page);
});

test('signed out: sign in, then back to this exact request @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  await open(page, { view: 'signin', app: APP });
  await title(page, 'Sign in to TipMe first');
  await expect(heart(page)).toHaveAttribute('data-mood', 'glad');
  await expect(
    main(page).getByRole('link', { name: 'Sign in', exact: true }),
  ).toHaveAttribute(
    'href',
    `/sign-in?next=${encodeURIComponent(`/oauth/authorize?${QUERY}`)}`,
  );
  await sound(page);
});

test('“Not you?” signs out and leaves no dashboard ticket for the next person', async ({
  page,
}) => {
  await redesignOn(page);
  await open(page, ASK);
  await answer(page, '/v1/auth/sign-out', { data: {} });
  const cleared: Record<string, unknown> = {};
  await page.route(/\/api\/dashboard-(preview|trial)$/, (route) => {
    const request = route.request();
    cleared[new URL(request.url()).pathname] = request.postDataJSON();
    return route.fulfill({ json: {} });
  });
  await page.getByRole('button', { name: 'Not you?' }).click();
  await expect
    .poll(() => cleared)
    .toEqual({
      '/api/dashboard-preview': { ticket: null },
      '/api/dashboard-trial': { ticket: null },
    });
});

test('links that can’t be used never lead to the app, but for one not open yet', async ({
  page,
}) => {
  await redesignOn(page);
  for (const check of [{ view: 'bad' } as const, 404]) {
    await open(page, check);
    await title(page, 'This link to connect an app isn’t right');
    await expect(page.locator('a[href*="books.example.com"]')).toHaveCount(0);
  }
  await page.getByText('For the app’s makers').click();
  await expect(page.getByText(/^Unknown client_id/)).toBeVisible();
  await sound(page);

  await open(page, { view: 'suspended', app: { name: 'Example Lookalike' } });
  await title(page, 'TipMe has stopped this app');
  await expect(heart(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Go to TipMe' })).toBeVisible();

  const href = 'https://books.example.com/back?error=access_denied&state=xyz';
  await open(page, {
    view: 'blocked',
    app: { ...APP, reviewed: false },
    back: href,
  });
  await title(page, 'Example Books isn’t open to other accounts yet');
  await expect(
    page.getByRole('link', { name: 'Back to Example Books' }),
  ).toHaveAttribute('href', href);
  await sound(page);

  await open(page, 500);
  await title(page, 'This didn’t load');
  await expect(main(page)).toContainText('Nothing was shared.');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('a very long app name fits; with the switch off, the page is today’s', async ({
  page,
}) => {
  await open(page, ASK);
  await expect(page.locator('.apc')).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
  await redesignOn(page);
  await open(page, {
    ...ASK,
    handle: 'oluwadamilola_hair_and_bridal',
    app: {
      ...APP,
      name: 'The Lagos Creators Festival Ticketing and Tipping Companion',
    },
  });
  await expect(allow(page)).toBeVisible();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await fitsViewport(page)).toBe(true);
  }
});
