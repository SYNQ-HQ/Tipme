import { mkdirSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';
import type { AuthorizeCheck } from '../../packages/contracts/src';
import { ok } from './developer-stubs';
import { expectAccessible, fitsViewport } from './helpers';
import { WEB_ORIGIN } from './stack';

// Connect with TipMe's consent screen (public API step 8, board A6, plan Task 6): every state,
// behaviour and accessibility. The API's check and decide are answered by the test in the server's
// shapes (the real ones are proven in tests/integration/oauth-app-api.test.mjs); how it looks is
// checked by eye on the PR's photos.

const QUERY =
  'response_type=code&client_id=app_abcdefghijklmnopqrstuvwx&redirect_uri=https%3A%2F%2Fbooks.example.com%2Fback&scope=pages%3Aread+tips%3Aread&state=xyz&code_challenge=abcdefghijklmnopqrstuvwxyzabcdefghijklmnopq&code_challenge_method=S256';
const PAGE = `/oauth/authorize?${QUERY}`;

const APP = {
  clientId: 'app_abcdefghijklmnopqrstuvwx',
  name: 'Example Books',
  website: 'https://books.example.com',
  privacyUrl: 'https://books.example.com/privacy',
  logoUploadId: null,
  reviewed: true,
};

const ASK: AuthorizeCheck = {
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

type Stub = {
  check: AuthorizeCheck | 404;
  decide?: (body: {
    query: string;
    decision: string;
    emailCode?: string;
  }) => AuthorizeCheck;
  asked?: string[];
};

async function stub(page: Page, api: Stub) {
  api.asked ??= [];
  await page.route('**/v1/oauth/authorize/**', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': WEB_ORIGIN,
          'access-control-allow-credentials': 'true',
          'access-control-allow-methods': 'GET, POST',
          'access-control-allow-headers':
            request.headers()['access-control-request-headers'] ?? '',
        },
      });
    const url = new URL(request.url());
    if (url.pathname.endsWith('/check')) {
      api.asked!.push(url.search);
      if (api.check === 404)
        return route.fulfill({
          status: 404,
          json: { error: { code: 'NOT_FOUND' } },
          headers: {
            'access-control-allow-origin': WEB_ORIGIN,
            'access-control-allow-credentials': 'true',
          },
        });
      return ok(route, api.check);
    }
    const body = request.postDataJSON() as {
      query: string;
      decision: string;
      emailCode?: string;
    };
    return ok(route, api.decide!(body));
  });
}

const allow = (page: Page) => page.getByRole('button', { name: 'Allow' });

/** Phone and desktop photos for the PR when APP_FEES_SCREENS names a folder (step 9, round 4). */
async function photos(page: Page, name: string) {
  const dir = process.env.APP_FEES_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const [width, height, label] of [
    [390, 844, 'phone'],
    [1440, 900, 'desktop'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `${dir}/${name}-${label}.png`,
      fullPage: true,
      animations: 'disabled',
      caret: 'hide',
    });
  }
}
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel' });

test.describe('consent screen', () => {
  test('ask: who asks, the plain words, the never line; Allow and Cancel the same size', async ({
    page,
  }) => {
    const api: Stub = { check: ASK };
    await stub(page, api);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Example Books wants to connect to your TipMe account',
      }),
    ).toBeVisible();
    // The page asks with the link's own query, untouched.
    expect(api.asked).toEqual([`?${QUERY}`]);
    await expect(page.getByText('Reviewed by TipMe')).toBeVisible();
    await expect(
      page.getByText('books.example.com', { exact: true }),
    ).toBeVisible();
    for (const words of [
      'See your public tip page',
      'See your tips',
      'Read the messages with your tips',
      'It can never move money, withdraw, change your bank, page or settings, or see a supporter’s email or phone number.',
    ])
      await expect(page.getByText(words)).toBeVisible();
    await expect(page.getByText('Private', { exact: true })).toBeVisible();
    await expect(page.getByText('@kemi')).toBeVisible();
    // The site's header and footer step aside: the logo only, and this page's own footer.
    await expect(page.locator('.site-header')).toBeHidden();
    await expect(page.getByRole('link', { name: 'TipMe home' })).toBeVisible();
    const a = (await allow(page).boundingBox())!;
    const c = (await cancel(page).boundingBox())!;
    expect(Math.round(a.width)).toBe(Math.round(c.width));
    expect(Math.round(a.height)).toBe(Math.round(c.height));
    expect(a.x).toBeLessThan(c.x);
    await expectAccessible(page);
  });

  test('Allow sends the person where the API says, after showing it is busy', async ({
    page,
  }) => {
    let decided = '';
    await stub(page, {
      check: ASK,
      decide: ({ query, decision }) => {
        decided = `${decision} ${query}`;
        return {
          view: 'auto',
          redirect: `${WEB_ORIGIN}/legal/terms?code=c0de&state=xyz`,
        };
      },
    });
    await page.goto(PAGE);
    await allow(page).click();
    await page.waitForURL(/\/legal\/terms\?code=c0de&state=xyz$/);
    expect(decided).toBe(`allow ${QUERY}`);
  });

  test('Cancel goes back with access_denied from the API', async ({ page }) => {
    await stub(page, {
      check: ASK,
      decide: ({ decision }) => ({
        view: 'auto',
        redirect: `${WEB_ORIGIN}/legal/privacy?error=${decision === 'cancel' ? 'access_denied' : 'x'}&state=xyz`,
      }),
    });
    await page.goto(PAGE);
    await cancel(page).click();
    await page.waitForURL(/\/legal\/privacy\?error=access_denied&state=xyz$/);
  });

  test('a phone: no sideways scroll, and Allow and Cancel are on screen without scrolling', async ({
    page,
  }) => {
    await stub(page, {
      check: {
        ...ASK,
        scopes: [
          { id: 'pages:read', status: 'ask' },
          { id: 'checkouts:write', status: 'ask' },
          { id: 'tips:read', status: 'ask' },
          { id: 'tips.messages:read', status: 'ask' },
          { id: 'balance:read', status: 'ask' },
          { id: 'payouts:read', status: 'ask' },
          { id: 'events:read', status: 'ask' },
        ],
      },
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await expect(allow(page)).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
    for (const button of [allow(page), cancel(page)]) {
      const box = (await button.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(844);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await expectAccessible(page);
  });

  test('test mode, own app, and one new scope each say so', async ({
    page,
  }) => {
    const api: Stub = {
      check: { ...ASK, mode: 'test', app: { ...APP, reviewed: false } },
    };
    await stub(page, api);
    await page.goto(PAGE);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Example Books wants to connect to your TipMe account in test mode',
      }),
    ).toBeVisible();
    await expect(page.getByText('Test mode: no real money.')).toBeVisible();
    await expect(
      page.getByText('books.example.com (not checked yet)'),
    ).toBeVisible();
    await expect(page.getByText('Not yet reviewed by TipMe')).toBeVisible();

    api.check = { ...ASK, own: true, app: { ...APP, reviewed: false } };
    await page.reload();
    await expect(page.getByText('This is your own app.')).toBeVisible();
    // "Books’", not "Books’s" (fix round 1).
    await expect(
      page.getByText(/Read Example Books’ privacy policy/),
    ).toBeVisible();

    api.check = {
      ...ASK,
      scopes: [
        { id: 'pages:read', status: 'had' },
        { id: 'balance:read', status: 'new' },
      ],
    };
    await page.reload();
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Example Books is asking for one more thing',
      }),
    ).toBeVisible();
    await expect(page.getByText('New', { exact: true })).toBeVisible();
    await expect(page.getByText('Already allowed')).toBeVisible();
  });

  test('signed out: Sign in comes back to this exact request', async ({
    page,
  }) => {
    await stub(page, { check: { view: 'signin', app: APP } });
    await page.goto(PAGE);
    await expect(
      page.getByRole('heading', { name: 'Sign in to TipMe first' }),
    ).toBeVisible();
    const href = await page
      .getByRole('link', { name: 'Sign in', exact: true })
      .getAttribute('href');
    expect(href).toBe(`/sign-in?next=${encodeURIComponent(PAGE)}`);
    await expectAccessible(page);
  });

  test('a bad link: a plain page, no way to the app, the footer at the bottom', async ({
    page,
  }) => {
    await stub(page, { check: { view: 'bad' } });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'This link to connect an app isn’t right',
      }),
    ).toBeVisible();
    await expect(page.locator('a[href*="books.example.com"]')).toHaveCount(0);
    const foot = (await page
      .getByRole('navigation', { name: 'Footer' })
      .boundingBox())!;
    expect(Math.abs(foot.y + foot.height - 900)).toBeLessThan(2);
    await expectAccessible(page);
  });

  test('switch off (404): the same plain page', async ({ page }) => {
    await stub(page, { check: 404 });
    await page.goto(PAGE);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'This link to connect an app isn’t right',
      }),
    ).toBeVisible();
  });

  test('blocked: back to the app with its own access_denied; suspended: no way back', async ({
    page,
  }) => {
    const api: Stub = {
      check: {
        view: 'blocked',
        app: { ...APP, name: 'Example Studio Bot', reviewed: false },
        back: 'https://books.example.com/back?error=access_denied&state=xyz',
      },
    };
    await stub(page, api);
    await page.goto(PAGE);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Example Studio Bot isn’t open to other accounts yet',
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Back to Example Studio Bot' }),
    ).toHaveAttribute(
      'href',
      'https://books.example.com/back?error=access_denied&state=xyz',
    );
    api.check = { view: 'suspended', app: { name: 'Example Lookalike' } };
    await page.reload();
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'TipMe has stopped this app',
      }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to TipMe' })).toBeVisible();
    await expect(page.locator('a[href*="books.example.com"]')).toHaveCount(0);
    await expectAccessible(page);
  });
});

test.describe('consent screen, fix round 1', () => {
  test('your own app into your own live account: the emailed code, then Allow', async ({
    page,
  }) => {
    const sent: string[] = [];
    await page.route('**/v1/me/developer/keys/code', async (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': WEB_ORIGIN,
            'access-control-allow-credentials': 'true',
            'access-control-allow-methods': 'POST',
            'access-control-allow-headers':
              route.request().headers()['access-control-request-headers'] ?? '',
          },
        });
      sent.push('code');
      return ok(route, { sent: true }, 202);
    });
    const decided: { decision: string; emailCode?: string }[] = [];
    await stub(page, {
      check: { ...ASK, own: true, liveCode: true },
      decide: (body) => {
        decided.push(body);
        return {
          view: 'auto',
          redirect: `${WEB_ORIGIN}/legal/terms?code=abc&state=xyz`,
        };
      },
    });
    await page.goto(PAGE);
    await expect(allow(page)).toBeDisabled();
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await expect(page.getByText('Code sent. Check your email.')).toBeVisible();
    expect(sent).toEqual(['code']);
    await page.getByLabel('Code from your email').fill('123456');
    await expectAccessible(page);
    await allow(page).click();
    await page.waitForURL(/\/legal\/terms\?code=abc&state=xyz$/);
    expect(decided).toEqual([
      expect.objectContaining({ decision: 'allow', emailCode: '123456' }),
    ]);
  });

  test('nothing new to ask: Allow is posted at once, with no screen', async ({
    page,
  }) => {
    const decided: string[] = [];
    await stub(page, {
      check: { view: 'again', app: APP },
      decide: (body) => {
        decided.push(body.decision);
        return {
          view: 'auto',
          redirect: `${WEB_ORIGIN}/legal/terms?code=abc&state=xyz`,
        };
      },
    });
    await page.goto(PAGE);
    await page.waitForURL(/\/legal\/terms\?code=abc&state=xyz$/);
    expect(decided).toEqual(['allow']);
  });
});

test.describe('consent screen, app fees (step 9, board F5)', () => {
  test('a percent fee is the first line, with what a ₦5,000 tip costs; Allow sends its token back', async ({
    page,
  }) => {
    const sent: Record<string, unknown>[] = [];
    const api: Stub = {
      check: {
        ...ASK,
        fee: { kind: 'percent', bps: 500, isNew: false },
        feeToken: 'tok_shown',
      },
      decide: (body) => {
        sent.push(body);
        return {
          view: 'auto',
          redirect: `${WEB_ORIGIN}/legal/terms?code=c0de&state=xyz`,
        };
      },
    };
    await stub(page, api);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE);
    const fee = page.locator('.apc-fee');
    await expect(fee).toContainText(
      'Adds 5% to each tip to you, paid by supporters',
    );
    await expect(fee).toContainText(
      'On a ₦5,000 tip, the supporter pays ₦5,250 and Example Books gets ₦250.',
    );
    await expectAccessible(page);
    await photos(page, 'f5-percent');
    await allow(page).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ decision: 'allow', feeToken: 'tok_shown' });
  });

  test('round 4: test mode shows the board’s test line; no one pays it', async ({
    page,
  }) => {
    await stub(page, {
      check: {
        ...ASK,
        mode: 'test',
        fee: { kind: 'percent', bps: 500, isNew: false },
        feeToken: 'tok_test',
      },
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE);
    const fee = page.locator('.apc-fee');
    await expect(fee).toContainText('Adds 5% to each test tip');
    await expect(fee).toContainText(
      'Test tips use no real money, so no one pays it.',
    );
    await expectAccessible(page);
    await photos(page, 'f5-test');
  });
});
