import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { ConnectedAppView } from '../../packages/contracts/src';
import { ok, refuse } from './developer-stubs';
import { fitsViewport, signUpRecipient } from './helpers';
import { posterOn } from './poster-preview';

// Settings → Connected apps (public API step 8, board A5, plan Task 8): the last part of Sign-in and
// security, for every account. The connected-apps routes are answered by the test in the server's
// shapes (the real ones are proven in tests/integration/oauth-app-api.test.mjs).

const UI_CHECKS = process.env.TIPME_UI_CHECKS ?? 'advisory';
const NOW = new Date().toISOString();

const conn = (over: Partial<ConnectedAppView> = {}): ConnectedAppView => ({
  grant: 'grant_1',
  appName: 'Example Books',
  website: 'https://books.example.com',
  mode: 'live',
  reviewed: true,
  suspended: false,
  scopes: ['pages:read', 'tips.messages:read'],
  allowedAt: NOW,
  lastUsedAt: null,
  ...over,
});

type Answer = ConnectedAppView[] | 404 | 500;

async function stubConnected(
  page: Page,
  state: { list: Answer; calls: string[] },
) {
  await page.route('**/v1/me/connected-apps**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return ok(route, null, 204);
    const path = new URL(req.url()).pathname.replace(
      /^.*\/v1\/me\/connected-apps/,
      '',
    );
    state.calls.push(`${req.method()} ${path}`);
    if (req.method() === 'GET') {
      if (state.list === 404)
        return refuse(route, 404, { code: 'NOT_FOUND', message: 'x' });
      if (state.list === 500)
        return refuse(route, 500, { code: 'INTERNAL', message: 'x' });
      return ok(route, state.list);
    }
    const grant = path.split('/')[1] ?? '';
    if (Array.isArray(state.list))
      state.list = state.list.filter((a) => a.grant !== grant);
    return ok(
      route,
      path.endsWith('/remove') ? { removed: true } : { revoked: true },
    );
  });
}

async function openSecurity(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/settings#security');
  await expect(page.locator('.dpst')).toBeVisible();
}

async function expectAccessible(page: Page) {
  if (UI_CHECKS !== 'enforce') return;
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .include('#connected-apps')
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
}

test.describe('settings → connected apps', () => {
  test.beforeEach(async ({ context, page }) => {
    await posterOn(context);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('nothing shows while oauth_apps is off', async ({ page }, testInfo) => {
    const state = { list: 404 as Answer, calls: [] as string[] };
    await stubConnected(page, state);
    await openSecurity(page, testInfo);
    await expect.poll(() => state.calls.length).toBeGreaterThan(0);
    await expect(page.locator('#connected-apps')).toHaveCount(0);
  });

  test('empty, then a failed read with Try again', async ({
    page,
  }, testInfo) => {
    const state = { list: [] as Answer, calls: [] as string[] };
    await stubConnected(page, state);
    await openSecurity(page, testInfo);
    const part = page.locator('#connected-apps');
    await expect(
      part.getByRole('heading', { name: 'Connected apps' }),
    ).toBeVisible();
    await expect(part.getByText('No apps connected.')).toBeVisible();
    await expect(part.getByText('What apps can never do')).toBeVisible();
    await expectAccessible(page);
    state.list = 500;
    await page.reload();
    await expect(part.getByText('Connected apps didn’t load.')).toBeVisible();
    state.list = [];
    await part.getByRole('button', { name: 'Try again' }).click();
    await expect(part.getByText('No apps connected.')).toBeVisible();
  });

  test('revoke asks first, then the app is gone; a suspended app is removed', async ({
    page,
  }, testInfo) => {
    const state = {
      list: [
        conn(),
        conn({
          grant: 'grant_2',
          appName: 'Old Shop',
          suspended: true,
          mode: 'test',
        }),
      ] as Answer,
      calls: [] as string[],
    };
    await stubConnected(page, state);
    await openSecurity(page, testInfo);
    const part = page.locator('#connected-apps');
    await expect(part.getByText('books.example.com').first()).toBeVisible();
    await expect(
      part
        .getByRole('list', { name: 'What Example Books can do' })
        .getByRole('listitem'),
    ).toHaveCount(2);
    await expect(part.getByText('Suspended by TipMe')).toBeVisible();
    await expectAccessible(page);

    await part.getByRole('button', { name: 'Revoke Example Books' }).click();
    await expect(part.getByText('Revoke Example Books?')).toBeVisible();
    await part.getByRole('button', { name: 'Cancel' }).click();
    await expect(part.getByText('Revoke Example Books?')).toHaveCount(0);
    await part.getByRole('button', { name: 'Revoke Example Books' }).click();
    await part.getByRole('button', { name: 'Yes, revoke' }).click();
    await expect(
      part.getByText('Example Books can’t reach your account any more.'),
    ).toBeVisible();
    expect(state.calls).toContain('POST /grant_1/revoke');

    await part.getByRole('button', { name: 'Remove Old Shop' }).click();
    await expect(part.getByText('No apps connected.')).toBeVisible();
    expect(state.calls).toContain('POST /grant_2/remove');
  });

  test('a phone: no sideways scroll', async ({ page }, testInfo) => {
    const state = { list: [conn()] as Answer, calls: [] as string[] };
    await stubConnected(page, state);
    await page.setViewportSize({ width: 390, height: 844 });
    await openSecurity(page, testInfo);
    await expect(
      page
        .locator('#connected-apps')
        .getByRole('button', { name: 'Revoke Example Books' }),
    ).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
  });
});
