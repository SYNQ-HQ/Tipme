import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, type Route } from '@playwright/test';
import type {
  ApiKeyView,
  DeveloperOverview,
  DeveloperUsage,
  RequestLogRow,
  WebhookEndpointView,
} from '../../packages/contracts/src';
import { DEVELOPER_LIMIT_DEFAULTS } from '../../packages/contracts/src/public-api/limits';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { UI_CHECKS } from './ui-checks';
import { WEB_ORIGIN } from './stack';

// Answers for the developer dashboard's routes (public API step 6b), shared by its spec and its
// PR screenshots: each state exact, no switch flipped.

export type Info = Parameters<typeof signUpRecipient>[1];
export const ID = (p: string, n: number) =>
  `${p}_${String(n).padStart(24, '0')}`;
export const NOW = new Date().toISOString();

export function key(n: number, over: Partial<ApiKeyView> = {}): ApiKeyView {
  const mode = over.mode ?? 'test';
  const kind = over.kind ?? 'secret';
  return {
    id: ID('key', n),
    name: `Shop server ${n}`,
    mode,
    kind,
    prefix: `tm_${mode}_${kind === 'secret' ? 'sk' : 'pk'}_`,
    last4: `k${String(n).padStart(3, '0')}`,
    scopes: ['checkouts:write'],
    allowedOrigins: [],
    returnUrls: [],
    status: 'active',
    createdAt: NOW,
    lastUsedAt: null,
    pausedUntil: null,
    expiresAt: null,
    revokedAt: null,
    ...over,
  };
}

export function endpoint(
  n: number,
  over: Partial<WebhookEndpointView> = {},
): WebhookEndpointView {
  return {
    id: ID('we', n),
    mode: 'test',
    url: `https://shop.example.com/hooks/${n}`,
    events: ['checkout.paid'],
    description: null,
    enabled: true,
    disabledReason: null,
    disabledAt: null,
    secretLast4: `s${String(n).padStart(3, '0')}`,
    previousSecretUntil: null,
    createdAt: NOW,
    ...over,
  };
}

export function usage(over: Partial<DeveloperUsage> = {}): DeveloperUsage {
  return {
    mode: 'live',
    plan: 'free',
    plans: DEVELOPER_LIMIT_DEFAULTS,
    testRequestsPerMinute: 60,
    testWebhookEndpoints: 5,
    thisMinute: { secret: 3, publishable: 1 },
    today: { secret: 1284, publishable: 312 },
    todayResetsAt: NOW,
    checkoutsThisHour: 9,
    liveSecretKeys: 0,
    livePublishableKeys: 0,
    webhookEndpoints: 0,
    monthCalls: 21930,
    ...over,
  };
}

export const row = (n: number, status = 200): RequestLogRow => ({
  at: NOW,
  method: 'GET',
  route: '/v1/me',
  status,
  requestId: ID('req', n),
  durationMs: 40 + n,
  key: {
    id: ID('key', 1),
    name: 'Shop server 1',
    kind: 'secret',
    last4: 'k001',
  },
  app: null,
});

export type Api = {
  overview?: DeveloperOverview | 404;
  keys?: ApiKeyView[];
  usage?: DeveloperUsage;
  endpoints?: WebhookEndpointView[];
  /** Extra answers by "METHOD /path-after-developer", checked first. */
  on?: Record<string, (route: Route, body: unknown) => unknown>;
  seen?: string[];
};

/** The CORS a cross-origin credentialed call needs (the web and the API are on different ports). */
function cors(route: Route): Record<string, string> {
  const asked = route.request().headers()['access-control-request-headers'];
  return {
    'access-control-allow-origin': WEB_ORIGIN,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE',
    ...(asked ? { 'access-control-allow-headers': asked } : {}),
  };
}
/** The API's envelope: `{ data }`; 204 when there is nothing to answer. */
export const ok = (route: Route, data: unknown, status = 200) =>
  status === 204
    ? route.fulfill({ status, headers: cors(route) })
    : route.fulfill({
        status,
        headers: cors(route),
        json: { data: data ?? {} },
      });
export const refuse = (
  route: Route,
  status: number,
  error: Record<string, unknown>,
) => route.fulfill({ status, headers: cors(route), json: { error } });

/** Answers every developer route from `api`, which a test may change as it goes. */
export async function stub(page: Page, api: Api) {
  api.seen ??= [];
  await page.route('**/v1/me/developer/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors(route) });
    const url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/v1\/me\/developer/, '');
    const name = `${req.method()} ${path}`;
    api.seen!.push(`${name}${url.search}`);
    // A logo upload's body is the picture, not JSON.
    let body: unknown = null;
    try {
      body = req.postDataJSON?.() ?? null;
    } catch {
      body = null;
    }
    const own = api.on?.[name];
    if (own) return own(route, body);
    const mode = url.searchParams.get('mode') ?? 'test';
    if (name === 'GET /overview')
      return api.overview === 404
        ? refuse(route, 404, { code: 'NOT_FOUND', message: 'Not found.' })
        : ok(route, api.overview ?? overview());
    if (name === 'GET /keys')
      return ok(
        route,
        (api.keys ?? []).filter((k) => k.mode === mode),
      );
    if (name === 'GET /usage')
      return ok(route, { ...(api.usage ?? usage()), mode });
    if (name === 'GET /webhook-endpoints')
      return ok(
        route,
        (api.endpoints ?? []).filter((e) => e.mode === mode),
      );
    if (name === 'GET /requests/summary')
      return ok(route, { calls: 0, refused: 0, errors: 0 });
    if (name === 'GET /requests')
      return ok(route, { requests: [], nextCursor: null });
    if (name === 'POST /keys/code') return ok(route, { sent: true });
    if (/^GET \/webhook-endpoints\/[^/]+\/deliveries$/.test(name))
      return ok(route, []);
    return refuse(route, 404, { code: 'NOT_FOUND', message: 'Not found.' });
  });
}

export function overview(
  over: Partial<DeveloperOverview['steps']> = {},
  live = true,
  oauthApps = false,
): DeveloperOverview {
  return {
    modes: { test: true, live },
    oauthApps,
    steps: {
      testKey: false,
      testCall: false,
      testCheckoutPaid: false,
      testEndpoint: false,
      liveKey: false,
      ...over,
    },
  };
}

export async function signedIn(
  page: Page,
  testInfo: Info,
  plan: 'free' | 'pro' = 'free',
) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  const { handle } = await signUpRecipient(page, testInfo);
  await sql(`UPDATE profiles SET plan = $2 WHERE handle_lower = $1`, [
    handle,
    plan,
  ]);
  return handle;
}

export async function useMode(page: Page, mode: 'Test' | 'Live') {
  await page
    .getByRole('group', { name: 'Mode' })
    .getByRole('button', { name: mode })
    .click();
}

export const keySheet = (page: Page) => page.getByTestId('dpd-key-sheet');

/**
 * No axe violations in the developer screens (their sheets render inside them), when
 * TIPME_UI_CHECKS=enforce. The shell around them is checked apart: its footer line and Test mode
 * pill, reported in fix round 1 (I3), now read 4.5:1 (dashboard-poster-shell-css and
 * dashboard-poster-lower-css tests, review of #545).
 */
export async function expectDevelopersAccessible(page: Page) {
  if (UI_CHECKS !== 'enforce') return;
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .include('.dpd')
    .analyze();
  expect(
    violations.map(
      ({ id, nodes }) =>
        `${id}: ${nodes.map((n) => n.target.join(' ')).join(', ')}`,
    ),
  ).toEqual([]);
}

/**
 * A sheet showing a secret once stays open until it is copied (owner, 19 Dec 2026; was M6): it has
 * no close button, and Escape or a backdrop tap asks first, in the sheet: "Close without copying?"
 * with Keep it open and Close anyway, read out as an alert, focus on Keep it open. Keep it open
 * leaves the secret where it was and focus back on Copy.
 */
export async function expectHeldOpen(
  page: Page,
  sheet: Locator,
  secret: string,
  what: 'key' | 'secret' = 'key',
) {
  await expect(sheet.getByRole('button', { name: 'Close' })).toHaveCount(0);
  const prompt = sheet.getByRole('alert').filter({
    hasText: `Close without copying? You won’t see this ${what} again.`,
  });
  const keep = sheet.getByRole('button', { name: 'Keep it open' });
  for (const dismiss of [
    () => page.keyboard.press('Escape'),
    // The backdrop: a click outside the sheet lands on the dialog itself.
    () => page.mouse.click(4, 4),
    // "I’ve saved it" before a copy asks too (review of #554, I1).
    () => sheet.getByRole('button', { name: 'I’ve saved it' }).click(),
  ]) {
    await dismiss();
    await expect(sheet).toBeVisible();
    await expect(prompt).toBeVisible();
    await expect(keep).toBeFocused();
    await expect(
      sheet.getByRole('button', { name: 'Close anyway' }),
    ).toBeVisible();
    // A second Escape while it asks still leaves the sheet open.
    await page.keyboard.press('Escape');
    await expect(sheet).toBeVisible();
    await keep.click();
    await expect(prompt).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: 'Copy' })).toBeFocused();
  }
  await expect(sheet.getByTestId('dpd-revealed')).toHaveText(secret);
}

/** Copy, then "I’ve saved it": the way out once the secret is copied (owner, 19 Dec 2026). */
export async function copyThenSave(page: Page, sheet: Locator) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await sheet.getByRole('button', { name: 'Copy' }).click();
  await expect(sheet.getByRole('button', { name: 'Copied' })).toBeVisible();
  await sheet.getByRole('button', { name: 'I’ve saved it' }).click();
}
