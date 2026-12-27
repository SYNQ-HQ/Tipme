import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { OAuthAppView } from '../../packages/contracts/src';
import { NOW, ok, refuse } from './developer-stubs';
import { expectAccessible, fitsViewport } from './helpers';
import { enrolOwner, sql, takeGrantedOwners } from './ops-helpers';
import { posterOn } from './poster-preview';
import { WEB_ORIGIN } from './stack';

// Ops → Developers → Apps (public API step 8, boards A7–A8, plan Task 9): the review queue and one
// app's sheet, behind the dashboard_poster switch. The ops developer routes are answered by the test
// in the server's shapes, so nothing real changes (the real routes, permissions and fresh-code rule
// are proven in tests/integration/oauth-app-api.test.mjs).

const REASON = 'The privacy policy link does not open.';
const CLIENT = 'app_abcdefghijklmnopqrstuvwx';

test.beforeEach(() => {
  takeGrantedOwners();
});
test.afterEach(async () => {
  const emails = takeGrantedOwners();
  if (emails.length === 0) return;
  await sql(
    `UPDATE staff s SET revoked_at = now() FROM users u
      WHERE u.id = s.user_id AND s.revoked_at IS NULL
        AND lower(u.email) = ANY($1::text[])`,
    [emails.map((email) => email.toLowerCase())],
  );
});

function app(over: Partial<OAuthAppView> = {}): OAuthAppView {
  return {
    clientId: CLIENT,
    name: 'Example Books',
    logoUploadId: null,
    kind: 'server',
    website: 'https://books.example.com',
    privacyUrl: 'https://books.example.com/privacy',
    redirectUris: [
      'https://books.example.com/oauth/tipme',
      'https://elsewhere.test/cb',
      'http://localhost:3000/cb',
    ],
    returnUrls: [],
    scopes: ['pages:read', 'tips.messages:read'],
    description: '',
    reviewState: 'under',
    reviewNote: 'Authors connect TipMe to their book pages.',
    reviewSentAt: NOW,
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

const row = (a: OAuthAppView) => ({
  clientId: a.clientId,
  name: a.name,
  ownerHandle: 'bookshop',
  ownerPlan: 'pro',
  scopes: a.scopes,
  website: a.website,
  reviewState: a.reviewState,
  changes: false,
  sentAt: a.reviewSentAt,
  suspendedAt: a.suspendedAt,
});

/** The ops developer routes: the queue by state, one app, and the four decisions (remembered). */
async function holdApps(page: Page, start: OAuthAppView[]) {
  const state = {
    apps: start,
    asked: [] as { action: string; body: unknown }[],
  };
  await page.route('**/v1/ops/developers/apps**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return ok(route, null, 204);
    const url = new URL(req.url());
    const rest = url.pathname.replace(/^.*\/v1\/ops\/developers\/apps/, '');
    if (req.method() === 'GET' && rest === '') {
      const want = url.searchParams.get('state') ?? 'under';
      return ok(
        route,
        state.apps
          .filter((a) => want === 'all' || a.reviewState === want)
          .map(row),
      );
    }
    const [, id, action] = rest.split('/');
    const found = state.apps.find((a) => a.clientId === id);
    if (!found)
      return refuse(route, 404, { code: 'NOT_FOUND', message: 'Not found.' });
    // Fix round 1: the URL check (a checklist item, never a block).
    if (req.method() === 'GET' && action === 'url-check')
      return ok(route, {
        website: {
          url: found.website,
          reachable: true,
          status: 200,
          problem: null,
        },
        privacyUrl: {
          url: found.privacyUrl,
          reachable: false,
          status: 404,
          problem: 'http_status',
        },
        checkedAt: NOW,
      });
    if (req.method() === 'GET')
      return ok(route, {
        app: found,
        ownerHandle: 'bookshop',
        ownerPlan: 'pro',
        ownerSince: NOW,
        history: [
          {
            action: 'rejected',
            at: NOW,
            staff: 't•••@example.com',
            reason: 'No privacy page yet.',
          },
        ],
      });
    state.asked.push({ action: action!, body: req.postDataJSON() });
    found.reviewState =
      action === 'approve'
        ? 'reviewed'
        : action === 'reject'
          ? 'rejected'
          : action === 'suspend'
            ? 'suspended'
            : 'reviewed';
    return ok(route, { done: true });
  });
  return state;
}

/** Holds a control with the mouse: 0.9 s does what it does. */
async function hold(page: Page, control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const box = (await control.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.mouse.up();
}

test.describe('ops → developer apps', () => {
  test.beforeEach(async ({ context }) => {
    await posterOn(context);
  });

  test('the queue from the menu; approve by hold, with the address tags in the sheet', async ({
    page,
  }, testInfo) => {
    const state = await holdApps(page, [app()]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    // The poster menu: every screen under All, Developers in Platform (step 10: it opens the
    // overview); the Apps tab shows while oauth_apps is on.
    await page
      .getByRole('navigation', { name: 'Admin' })
      .getByRole('button', { name: /^All \d+$/ })
      .click();
    await page
      .getByRole('dialog', { name: /^All \d+ screens$/ })
      .getByRole('link', { name: 'Developers', exact: true })
      .click();
    await page.waitForURL(/\/ops\/developers$/);
    await page
      .getByRole('navigation', { name: 'Developers' })
      .getByRole('link', { name: 'Apps', exact: true })
      .click();
    await page.waitForURL(/\/ops\/developers\/apps$/);
    await expect(
      page.getByText('Apps waiting for review:').first(),
    ).toBeVisible();
    // Boards A7–A8: the base (cream) scene, so the sheet's details read on a light card.
    await expect(page.locator('main.dps.ops-dps')).not.toHaveAttribute(
      'data-scene',
      /.+/,
    );
    const table = page.getByRole('table', { name: 'Developer apps' });
    await expect(table.getByText('@bookshop · Pro')).toBeVisible();
    await expect(table.getByText('Messages')).toBeVisible();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    await page.getByRole('button', { name: 'Example Books. Open' }).click();
    const sheet = page.getByTestId('ops-app-sheet');
    await expect(sheet.getByText(CLIENT)).toBeVisible();
    await expect(sheet.getByText('Same domain')).toBeVisible();
    await expect(sheet.getByText('Different domain')).toBeVisible();
    await expect(sheet.getByText('Test only')).toBeVisible();
    await expectAccessible(page);
    await expect(
      sheet.getByText('Authors connect TipMe to their book pages.'),
    ).toBeVisible();
    // Fix round 1: who decided what, and whether the pages open.
    await expect(sheet.getByText('No privacy page yet.')).toBeVisible();
    await expect(sheet.getByText(/t•••@example\.com/)).toBeVisible();
    await expect(
      sheet.getByText('None: people see the first letter'),
    ).toBeVisible();
    await sheet.getByRole('button', { name: 'Check they open' }).click();
    await expect(sheet.getByText('Opens (200)')).toBeVisible();
    await expect(sheet.getByText('Answers 404')).toBeVisible();
    await hold(
      page,
      sheet.getByRole('button', { name: 'Hold to approve Example Books' }),
    );
    await expect(page.locator('.ops-slam')).toHaveText('ACCEPTED');
    await expect(page.getByText('Nothing waiting.')).toBeVisible();
    expect(state.asked).toEqual([{ action: 'approve', body: {} }]);
  });

  test('in the redesigned admin, one press asks first, approves once, and says so', async ({
    page,
    context,
  }, testInfo) => {
    // OPS_REDESIGN_COOKIE in apps/web/src/lib/ops-redesign.ts.
    await context.addCookies([
      { name: 'tm-redesign-ops', value: '1', url: WEB_ORIGIN },
    ]);
    const state = await holdApps(page, [app()]);
    await enrolOwner(page, testInfo);
    await page.goto('/ops/developers/apps');
    await page.getByRole('button', { name: 'Example Books' }).click();
    const approve = page
      .getByTestId('ops-app-sheet')
      .getByRole('button', { name: 'Approve Example Books' });
    await approve.click();
    const ask = page.getByRole('dialog', { name: 'Are you sure?' });
    await expect(ask).toContainText('Example Books');
    expect(state.asked).toEqual([]);
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toBeHidden();
    expect(state.asked).toEqual([]);

    await approve.click();
    await page.waitForTimeout(500);
    await ask.getByRole('button', { name: 'Yes, approve' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Example Books is approved' }),
    ).toBeVisible();
    expect(state.asked).toEqual([{ action: 'approve', body: {} }]);
  });

  test('reject and suspend need a reason the developer sees; restore from Suspended', async ({
    page,
  }, testInfo) => {
    const state = await holdApps(page, [
      app(),
      app({
        clientId: 'app_bbbbbbbbbbbbbbbbbbbbbbbb',
        name: 'Old Shop',
        reviewState: 'suspended',
        suspendedAt: NOW,
        reviewReason: 'Spam.',
      }),
    ]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/developers/apps');
    await page.getByRole('button', { name: 'Example Books. Open' }).click();
    const sheet = page.getByTestId('ops-app-sheet');
    await sheet.getByRole('button', { name: 'Reject…' }).click();
    await sheet.getByLabel('Reason, shown to the developer').fill(REASON);
    await sheet.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(page.locator('.ops-slam')).toHaveText('REJECTED');
    expect(state.asked).toEqual([
      { action: 'reject', body: { reason: REASON } },
    ]);

    await page
      .getByRole('group', { name: 'Show' })
      .getByRole('button', { name: 'Suspended' })
      .click();
    await expect(page.getByText('Suspended apps:').first()).toBeVisible();
    await page.getByRole('button', { name: 'Old Shop. Open' }).click();
    await hold(
      page,
      sheet.getByRole('button', { name: 'Hold to restore Old Shop' }),
    );
    await sheet
      .getByLabel('Reason for restoring')
      .fill('Spoke to the owner; fixed today.');
    await sheet.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.locator('.ops-slam')).toHaveText('RESTORED');
    expect(state.asked[1]).toEqual({
      action: 'restore',
      body: { reason: 'Spoke to the owner; fixed today.' },
    });
  });

  test('a phone: the queue fits at 390px', async ({ page }, testInfo) => {
    await holdApps(page, [app()]);
    await page.setViewportSize({ width: 390, height: 844 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/developers/apps');
    await expect(page.getByText('Example Books').first()).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
    // The sheet stacks each label over its value on a phone (board A8, fix round 1).
    await page.getByRole('button', { name: 'Example Books. Open' }).click();
    const sheet = page.getByTestId('ops-app-sheet');
    const pair = sheet
      .locator('.ops-kv > div')
      .filter({ hasText: 'Client id' });
    const label = (await pair.locator('dt').boundingBox())!;
    const value = (await pair.locator('dd').boundingBox())!;
    expect(value.y).toBeGreaterThanOrEqual(label.y + label.height - 1);
  });

  test('F9 (round 5): a custom TipMe rate by agreement, never below 2%, sent for a second person', async ({
    page,
  }, testInfo) => {
    const APP_ID = '0193f000-0000-7000-8000-0000000000a1';
    await holdApps(page, [app({ reviewState: 'reviewed', reviewedAt: NOW })]);
    // The sheet's App fees facts (A8 with F9 inside).
    await page.route(`**/v1/ops/developers/apps/${CLIENT}`, (route) =>
      ok(route, {
        app: app({
          reviewState: 'reviewed',
          reviewedAt: NOW,
          ownerOnCollect: true,
        }),
        ownerHandle: 'bookshop',
        ownerPlan: 'pro',
        ownerSince: NOW,
        history: [],
        appFees: {
          appId: APP_ID,
          fee: { kind: 'percent', bps: 500 },
          customFeeBps: null,
          agreement: null,
        },
      }),
    );
    const rate = { waiting: false, posted: [] as unknown[] };
    const waiting = {
      requestId: '0193f000-0000-7000-8000-0000000000d4',
      reason: 'Signed partner terms with Example Books.',
      requestedBy: 's•••@example.com',
      requestedAt: NOW,
      mine: true,
      appId: APP_ID,
      bps: 300,
      agreement: 'Partner agreement 2026-12',
    };
    await page.route('**/v1/ops/developers/app-fees', (route) =>
      ok(route, {
        current: { capBps: 1000, processingPayer: 'app', effectiveFrom: NOW },
        history: [],
        waitingRequestId: null,
        waiting: null,
        rates: rate.waiting ? [waiting] : [],
        switchOn: true,
        sandbox: null,
        sandboxWaiting: null,
        apps: [],
      }),
    );
    await page.route(`**/v1/ops/developers/apps/${APP_ID}/rate`, (route) => {
      rate.posted.push(route.request().postDataJSON());
      rate.waiting = true;
      return ok(route, { requestId: waiting.requestId }, 202);
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/developers/apps');
    await page
      .getByRole('group', { name: 'Show' })
      .getByRole('button', { name: 'All' })
      .click();
    await page.getByRole('button', { name: 'Example Books. Open' }).click();
    const sheet = page.getByTestId('ops-app-sheet');
    const section = sheet.getByRole('region', { name: 'Custom TipMe rate' });
    await expect(
      section.getByText('Each recipient’s plan rate (no custom rate)'),
    ).toBeVisible();
    await expect(section.getByText('5% of the tip')).toBeVisible();
    // I-3 (round 6): whether the owner can be paid an app fee at all.
    const owner = sheet
      .locator('.ops-kv > div')
      .filter({ hasText: 'Owner on You collect' });
    await expect(owner.locator('dd')).toHaveText('Yes');
    await photos(page, 'i3-ops-owner', owner);
    await page.setViewportSize({ width: 1440, height: 900 });
    await section.getByRole('button', { name: 'Set a custom rate…' }).click();
    const field = section.getByRole('textbox', { name: 'Custom TipMe rate' });
    // Below the 2% floor: said at once, and nothing can be sent.
    await field.fill('1.5');
    await expect(
      section.getByText(
        'Never below 2%. That’s the floor for every TipMe rate.',
      ),
    ).toBeVisible();
    await expect(
      section.getByRole('button', { name: 'Hold to send for approval' }),
    ).toBeDisabled();
    await expectAccessible(page);
    await photos(page, 'f9-below-floor');
    await page.setViewportSize({ width: 1440, height: 900 });
    await field.fill('3');
    await section
      .getByRole('textbox', { name: 'Agreement' })
      .fill('Partner agreement 2026-12');
    await section
      .getByRole('textbox', { name: 'Why?' })
      .fill('Signed partner terms with Example Books.');
    await hold(
      page,
      section.getByRole('button', {
        name: 'Hold to send for approval: this app’s custom TipMe rate',
      }),
    );
    await expect(section.getByText('Sent for approval')).toBeVisible();
    expect(rate.posted).toEqual([
      {
        bps: 300,
        agreement: 'Partner agreement 2026-12',
        reason: 'Signed partner terms with Example Books.',
      },
    ]);
    await expect(
      section.getByText('Waiting for a second person'),
    ).toBeVisible();
    await expect(
      section.getByRole('button', { name: 'Cancel request' }),
    ).toBeVisible();
    await expectAccessible(page);
    await photos(page, 'f9-waiting');
  });
});

/** Phone and desktop photos for the PR when APP_FEES_SCREENS names a folder (round 5). */
async function photos(page: Page, name: string, focus?: Locator) {
  const dir = process.env.APP_FEES_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const [width, height, label] of [
    [390, 844, 'phone'],
    [1440, 900, 'desktop'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    if (focus) await focus.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${dir}/${name}-${label}.png`,
      animations: 'disabled',
      caret: 'hide',
    });
  }
}
