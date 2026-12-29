import { expect, test, type Page } from '@playwright/test';
import type { OAuthAppList, OAuthAppView } from '../../packages/contracts/src';
import {
  copyThenSave,
  expectDevelopersAccessible,
  expectHeldOpen,
  NOW,
  ok,
  overview,
  refuse,
  signedIn,
  stub,
  type Api,
} from './developer-stubs';
import { fitsViewport } from './helpers';
import { posterOn } from './poster-preview';

// Developers → Apps (public API step 8, boards A1–A4, plan Task 7): behaviour and accessibility. The
// developer routes are answered by the test in the server's shapes (developer-stubs.ts; the real
// ones are proven in tests/integration/oauth-app-api.test.mjs). The page is a real signed-up one.

const APPS = '/dashboard/developers/apps';
const CLIENT = 'app_abcdefghijklmnopqrstuvwx';
const SECRET = `tm_cs_${'s'.repeat(43)}`;

function app(over: Partial<OAuthAppView> = {}): OAuthAppView {
  return {
    clientId: CLIENT,
    name: 'Example Books',
    logoUploadId: null,
    kind: 'server',
    website: 'https://books.example.com',
    privacyUrl: 'https://books.example.com/privacy',
    redirectUris: ['https://books.example.com/oauth/tipme'],
    returnUrls: [],
    scopes: ['pages:read', 'tips:read'],
    description: '',
    reviewState: 'draft',
    reviewNote: null,
    reviewSentAt: null,
    reviewReason: null,
    reviewedAt: null,
    suspendedAt: null,
    pendingRevision: null,
    rejectedRevision: null,
    secretLast4: 'abcd',
    secretMadeAt: NOW,
    previousSecretUntil: null,
    webhooks: { test: null, live: null },
    connections: { live: 0, test: 2 },
    createdAt: NOW,
    ...over,
  };
}

const list = (apps: OAuthAppView[], over: Partial<OAuthAppList> = {}) => ({
  apps,
  plan: 'pro' as const,
  limit: 5,
  ...over,
});

const nav = (page: Page) =>
  page.getByRole('navigation', { name: 'Developers' });

test.describe('developers → apps', () => {
  test.beforeEach(async ({ context, page }) => {
    await posterOn(context);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('the Apps tab shows only while oauth_apps is on, before Button & links', async ({
    page,
  }, testInfo) => {
    const api: Api = { overview: overview({}, true, false) };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers');
    await expect(
      nav(page).getByRole('link', { name: 'API keys' }),
    ).toBeVisible();
    await expect(nav(page).getByRole('link', { name: 'Apps' })).toHaveCount(0);
    await expect(page.getByText('Coming later')).toBeVisible();
    api.overview = overview({}, true, true);
    await page.reload();
    await expect(nav(page).getByRole('link', { name: 'Apps' })).toBeVisible();
    await expect(page.getByText('Coming later')).toHaveCount(0);
    const names = await nav(page).getByRole('link').allTextContents();
    expect(names.indexOf('Apps')).toBe(names.indexOf('Button & links') - 1);
  });

  test('list, empty and the plan limit, with Coming later and no Test/Live switch', async ({
    page,
  }, testInfo) => {
    let answer = list([]);
    await stub(page, {
      overview: overview({}, true, true),
      on: { 'GET /apps': (route) => ok(route, answer) },
    });
    await signedIn(page, testInfo);
    await page.goto(APPS);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Apps' }),
    ).toBeVisible();
    await expect(page.getByText('No apps yet.')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Mode' })).toHaveCount(0);
    await expect(
      page.getByText(
        'One app works in test and live. Test connections never touch real money.',
      ),
    ).toBeVisible();
    await expectDevelopersAccessible(page);

    answer = list(
      [app({ reviewState: 'reviewed', connections: { live: 128, test: 3 } })],
      { plan: 'free', limit: 1 },
    );
    await page.reload();
    await expect(page.getByText('128 live connections · 3 test')).toBeVisible();
    await expect(
      page.getByText('You have 1 apps, the most on Free.'),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Make an app' }),
    ).toBeDisabled();
    await expect(page.getByRole('link', { name: 'See Pro' })).toBeVisible();
    await expect(page.getByText('Coming later')).toBeVisible();
    await expectDevelopersAccessible(page);

    // Once apps can take a fee, nothing here says it is still to come.
    answer = list([app({ feesOpen: true })]);
    await page.reload();
    await expect(page.getByText(/^Made /)).toBeVisible();
    await expect(page.getByText('Coming later')).toHaveCount(0);
  });

  test('make an app: fields marked, then the secret shown once and held until copied', async ({
    page,
  }, testInfo) => {
    let tries = 0;
    const codes: string[] = [];
    await stub(page, {
      overview: overview({}, true, true),
      on: {
        'GET /apps': (route) => ok(route, list([])),
        'POST /apps': (route) => {
          tries += 1;
          codes.push(route.request().postDataJSON().emailCode);
          if (tries === 1)
            return refuse(route, 400, {
              code: 'VALIDATION_FAILED',
              message: 'Check the fields.',
              fields: ['website', 'redirectUris'],
            });
          return ok(
            route,
            { app: app(), clientSecret: SECRET, webhookSecrets: {} },
            201,
          );
        },
        [`GET /apps/${CLIENT}`]: (route) => ok(route, app()),
      },
    });
    await signedIn(page, testInfo);
    await page.goto(`${APPS}/new`);
    await page.getByLabel('App name').fill('Example Books');
    // A server app's secret works live: the emailed code first (fix round 1, I-1).
    const withCode = async () => {
      await page.getByRole('button', { name: 'Make app' }).click();
      const code = page.getByTestId('dpa-code-sheet');
      await expect(code.getByLabel('Code')).toBeFocused();
      await code.getByLabel('Code').fill('123456');
      await code.getByRole('button', { name: 'Make app' }).click();
    };
    await withCode();
    await expect(
      page.getByText('Check the 2 fields marked below.'),
    ).toBeVisible();
    await expect(
      page.getByText('Use an address that starts with https://.'),
    ).toBeVisible();
    await withCode();
    expect(codes).toEqual(['123456', '123456']);
    const sheet = page.getByTestId('dpa-secret-sheet');
    // Open and settled first, as the key sheets: the secret shown and Copy focused.
    await expect(sheet.getByTestId('dpd-revealed')).toHaveText(SECRET);
    await expect(sheet.getByRole('button', { name: 'Copy' })).toBeFocused();
    await expectHeldOpen(page, sheet, SECRET, 'secret');
    await copyThenSave(page, sheet);
    await page.waitForURL(new RegExp(`${APPS}/${CLIENT}\\?tab=credentials$`));
    await expect(page.getByText(CLIENT)).toBeVisible();
    await expect(page.getByText('tm_cs_••••abcd')).toBeVisible();
    await expectDevelopersAccessible(page);
  });

  test('review: send with a note; delete needs the name typed exactly', async ({
    page,
  }, testInfo) => {
    let current = app();
    let deleted = '';
    await stub(page, {
      overview: overview({}, true, true),
      on: {
        [`GET /apps/${CLIENT}`]: (route) => ok(route, current),
        [`POST /apps/${CLIENT}/review`]: (route, body) => {
          current = app({
            reviewState: 'under',
            reviewNote: (body as { note: string }).note,
            reviewSentAt: NOW,
          });
          return ok(route, current);
        },
        [`DELETE /apps/${CLIENT}`]: (route, body) => {
          deleted = (body as { name: string }).name;
          return ok(route, null, 204);
        },
        'GET /apps': (route) => ok(route, list([])),
      },
    });
    await signedIn(page, testInfo);
    await page.goto(`${APPS}/${CLIENT}?tab=review`);
    await expect(page.getByText('What TipMe checks')).toBeVisible();
    await page.getByRole('button', { name: 'Send for review' }).click();
    const review = page.getByTestId('dpa-review-sheet');
    await review.getByLabel('Note to TipMe').fill('Authors connect TipMe.');
    await review.getByRole('button', { name: 'Send for review' }).click();
    await expect(page.getByText('Waiting.')).toBeVisible();

    await page.goto(`${APPS}/${CLIENT}`);
    await page.getByRole('button', { name: 'Delete app…' }).click();
    const sheet = page.getByTestId('dpa-delete-sheet');
    const confirm = sheet.getByRole('button', { name: 'Delete app' });
    await sheet
      .getByLabel('Type the app’s name to confirm')
      .fill('example books');
    await expect(confirm).toBeDisabled();
    await sheet
      .getByLabel('Type the app’s name to confirm')
      .fill('Example Books');
    await confirm.click();
    await page.waitForURL(new RegExp(`${APPS}$`));
    expect(deleted).toBe('Example Books');
  });

  test('fix round 2: the logo uploads only on save; a new live webhook address asks for the emailed code', async ({
    page,
  }, testInfo) => {
    const LOGO = '0193f5a4-2222-7aaa-8bbb-123456789abc';
    const LIVE = 'https://books.example.com/hooks/live';
    let current = app();
    let uploads = 0;
    const patches: Record<string, unknown>[] = [];
    await stub(page, {
      overview: overview({}, true, true),
      on: {
        [`GET /apps/${CLIENT}`]: (route) => ok(route, current),
        'PUT /apps/logo': (route) => {
          uploads += 1;
          return ok(route, { id: LOGO });
        },
        [`PATCH /apps/${CLIENT}`]: (route, body) => {
          const sent = body as Record<string, unknown>;
          patches.push(sent);
          // As the API: a new live address without the code is refused; the same one again isn't.
          if (
            sent.webhookUrlLive &&
            sent.webhookUrlLive !== current.webhooks.live?.url &&
            !sent.emailCode
          )
            return refuse(route, 400, {
              code: 'CODE_INVALID',
              message: 'That code isn’t right.',
            });
          current = app({
            logoUploadId: (sent.logoUploadId as string | null) ?? null,
            webhooks: {
              test: null,
              live: sent.webhookUrlLive
                ? { url: LIVE, secretLast4: 'wxyz' }
                : null,
            },
          });
          return ok(route, { app: current, webhookSecrets: {} });
        },
        'GET /apps': (route) => ok(route, list([])),
      },
    });
    await signedIn(page, testInfo);
    await page.goto(`${APPS}/${CLIENT}`);
    await page.locator('input.dpa-file').setInputFiles(await logoFile(page));
    // Picked, not uploaded: the tile previews the file from the browser (N-1 ruling).
    await expect(page.locator('.dpa-logo .dpa-tile img')).toHaveAttribute(
      'src',
      /^blob:/,
    );
    expect(uploads).toBe(0);
    await page.getByLabel('Webhook URL, live (optional)').fill(LIVE);
    await page.getByRole('button', { name: 'Save changes' }).click();
    const code = page.getByTestId('dpa-code-sheet');
    await expect(code.getByLabel('Code')).toBeFocused();
    await expect(code).toContainText('live webhook address');
    await code.getByLabel('Code').fill('123456');
    await code.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    expect(uploads).toBe(1);
    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({
      logoUploadId: LOGO,
      webhookUrlLive: LIVE,
      emailCode: '123456',
    });
    // The same address again, and a name edit, need no code.
    await page.getByLabel('App name').fill('Example Ledger');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    expect(patches).toHaveLength(2);
    expect(patches[1]?.emailCode).toBeUndefined();
    expect(uploads).toBe(1);
  });

  test('a phone: no sideways scroll on the list and an app’s page', async ({
    page,
  }, testInfo) => {
    await stub(page, {
      overview: overview({}, true, true),
      on: {
        'GET /apps': (route) =>
          ok(route, list([app({ reviewState: 'reviewed' })])),
        [`GET /apps/${CLIENT}`]: (route) => ok(route, app()),
      },
    });
    await signedIn(page, testInfo);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(APPS);
    await expect(
      page.getByRole('link', { name: 'Open Example Books' }),
    ).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
    await page.goto(`${APPS}/${CLIENT}?tab=credentials`);
    await expect(page.getByText(CLIENT)).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
    await expectDevelopersAccessible(page);
  });
});

/** A small PNG made in the browser, for the logo's file chooser. */
async function logoFile(page: Page) {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#5b2bd9';
    g.fillRect(0, 0, 64, 64);
    const blob = await new Promise<Blob>((done) =>
      canvas.toBlob((b) => done(b!), 'image/png'),
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  });
  return {
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(base64, 'base64'),
  };
}
