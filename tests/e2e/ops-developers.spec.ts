import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type {
  OpsDeveloperLimits,
  OpsDeveloperOverview,
  OpsKeyAlert,
  OpsKeyRow,
} from '../../packages/contracts/src';
import {
  DEVELOPER_LIMIT_DEFAULTS,
  DEVELOPER_LIMIT_NAMES,
} from '../../packages/contracts/src/public-api/limits';
import { NOW, ok } from './developer-stubs';
import { expectAccessible, fitsViewport } from './helpers';
import { enrolOwner, sql, takeGrantedOwners } from './ops-helpers';
import { posterOn } from './poster-preview';

// Ops → Developers (public API step 10, boards O1–O4, plan Task 6), behind the dashboard_poster
// switch. Its routes are answered by the test in the server's shapes, so nothing real changes (the
// real routes, permissions, fresh code and serious action are proven in
// tests/integration/ops-developers-api.test.mjs and ops-developer-limits-api.test.mjs).

const KEY = 'key_abcdefghijklmnopqrstuvwx';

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

function keyRow(over: Partial<OpsKeyRow> = {}): OpsKeyRow {
  return {
    keyId: KEY,
    name: 'Example shop server',
    start: 'tm_live_sk_',
    last4: 'x9Qa',
    mode: 'live',
    kind: 'secret',
    ownerHandle: 'ada',
    ownerUserId: '0193e1d2-aaaa-7000-8000-0000000000ad',
    ownerEmail: 'a•••@example.com',
    calls: 4210,
    errors: 31,
    checkouts: 182,
    paid: 96,
    paused: false,
    pausedUntil: null,
    state: 'working',
    scopes: ['pages:read', 'checkouts:write'],
    madeAt: NOW,
    lastUsedAt: NOW,
    revokedAt: null,
    revokedReason: null,
    revokedBy: null,
    issueId: null,
    revokedNote: null,
    revokeEmailed: false,
    ...over,
  };
}

const overview = (): OpsDeveloperOverview => ({
  window: '24h',
  mode: 'live',
  calls: 11395,
  errors: 479,
  errorRateBps: 420,
  liveKeysWorking: 38,
  topKeys: [
    keyRow(),
    keyRow({
      keyId: 'key_bbbbbbbbbbbbbbbbbbbbbbbb',
      name: 'Ticket desk',
      ownerHandle: 'lagosjazz',
      last4: 'T1ck',
      paused: true,
      pausedUntil: new Date(Date.now() + 3_600_000).toISOString(),
      state: 'paused',
    }),
  ],
  topApps: [],
  failingEndpoints: [
    {
      url: 'https://tickets.example.com/tipme/hook',
      ownerHandle: 'lagosjazz',
      mode: 'live',
      failingSince: NOW,
      disabledAt: NOW,
      disabledReason: 'failing',
      lastStatusCode: 502,
      lastError: null,
    },
  ],
  alerts: {
    notHandled: 1,
    last30Days: 4,
    github: 2,
    browser: 1,
    alreadyRevoked: 1,
  },
  open: true,
  countedAt: NOW,
});

const limits = (): OpsDeveloperLimits => ({
  plans: Object.fromEntries(
    (['free', 'pro', 'business_pro'] as const).map((plan) => [
      plan,
      DEVELOPER_LIMIT_NAMES.map((name) => ({
        name,
        value:
          plan === 'free' && name === 'requests_per_minute'
            ? 120
            : DEVELOPER_LIMIT_DEFAULTS[plan][name],
        default: DEVELOPER_LIMIT_DEFAULTS[plan][name],
        changed: plan === 'free' && name === 'requests_per_minute',
      })),
    ]),
  ) as OpsDeveloperLimits['plans'],
  history: [],
  waiting: [],
  bounds: { min: 1, max: 1_000_000 },
});

const alert = (over: Partial<OpsKeyAlert> = {}): OpsKeyAlert => ({
  id: '0193e1d2-5a6b-7c8d-9e0f-112233445566',
  kind: 'github',
  outcome: 'revoked',
  source: 'commit',
  url: 'https://github.com/example-dev/shop-demo/blob/3f2a1c9/.env',
  key: {
    keyId: KEY,
    name: 'Example shop server',
    start: 'tm_live_sk_',
    last4: 'x9Qa',
    mode: 'live',
    kind: 'secret',
    ownerHandle: 'ada',
    ownerUserId: '0193e1d2-aaaa-7000-8000-0000000000ad',
    ownerEmail: 'a•••@example.com',
  },
  ownerEmailed: true,
  foundAt: NOW,
  handledAt: null,
  handledBy: null,
  handledNote: null,
  ...over,
});

/** Every ops developer route, remembered: what was asked, and what the page sent. */
async function holdDevelopers(page: Page) {
  const state = {
    keyQueries: [] as string[],
    revoked: [] as unknown[],
    limitChanges: [] as unknown[],
    handled: [] as unknown[],
    revealed: [] as unknown[],
    approvals: [] as { path: string; body: unknown }[],
    key: keyRow(),
    alerts: [alert()],
    limits: limits(),
  };
  // The People reveal and the approval decisions the Developers pages reuse (fix round 1).
  await page.route('**/v1/ops/users/*/reveal', async (route) => {
    if (route.request().method() === 'OPTIONS') return ok(route, null, 204);
    state.revealed.push(route.request().postDataJSON());
    return ok(route, { email: 'ada@example.com' });
  });
  await page.route('**/v1/ops/approvals/*/*', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return ok(route, null, 204);
    state.approvals.push({
      path: new URL(req.url()).pathname.replace(/^.*\/v1\/ops\/approvals/, ''),
      body: req.postDataJSON(),
    });
    state.limits = { ...state.limits, waiting: [] };
    return ok(route, { result: 'done' });
  });
  await page.route('**/v1/ops/developers/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return ok(route, null, 204);
    const url = new URL(req.url());
    const rest = url.pathname.replace(/^.*\/v1\/ops\/developers/, '');
    if (rest.startsWith('/apps')) return ok(route, []);
    if (rest === '/overview') {
      const base = overview();
      return ok(route, {
        ...base,
        alerts: {
          ...base.alerts,
          notHandled: state.alerts.filter((a) => !a.handledAt).length,
        },
      });
    }
    if (rest === '/keys') {
      state.keyQueries.push(url.search);
      return ok(
        route,
        url.searchParams.get('last4') === 'Q7zP' ? [] : [state.key],
      );
    }
    if (rest === `/keys/${KEY}/revoke`) {
      state.revoked.push(req.postDataJSON());
      state.key = keyRow({
        state: 'revoked',
        revokedAt: NOW,
        revokedReason: 'leaked',
      });
      return ok(route, { result: 'revoked' });
    }
    if (rest === '/limits' && req.method() === 'GET')
      return ok(route, state.limits);
    if (rest === '/limits') {
      state.limitChanges.push(req.postDataJSON());
      state.limits = {
        ...state.limits,
        waiting: [
          {
            requestId: '0193e1d2-0000-7000-8000-000000000001',
            plan: 'pro',
            name: 'webhook_endpoints',
            from: 5,
            to: 8,
            reason: 'Launch partners need more endpoints.',
            requestedBy: 's•••@example.com',
            requestedAt: NOW,
            mine: true,
          },
        ],
      };
      return ok(
        route,
        { requestId: '0193e1d2-0000-7000-8000-000000000001' },
        202,
      );
    }
    if (rest === '/alerts') {
      const open = state.alerts.filter((a) => !a.handledAt);
      return ok(route, {
        alerts:
          url.searchParams.get('show') === 'not_handled' ? open : state.alerts,
        notHandled: open.length,
        nextBefore: null,
      });
    }
    if (rest.endsWith('/handled')) {
      state.handled.push(req.postDataJSON());
      state.alerts = state.alerts.map((a) => ({
        ...a,
        handledAt: NOW,
        handledBy: 's•••@example.com',
      }));
      return ok(route, { result: 'handled' });
    }
    return route.fulfill({
      status: 404,
      json: { error: { code: 'NOT_FOUND' } },
    });
  });
  return state;
}

async function hold(page: Page, control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const box = (await control.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.mouse.up();
}

test.describe('ops → developers', () => {
  test.beforeEach(async ({ context }) => {
    await posterOn(context);
  });

  test('O1 from the menu: numbers from the stub, the paused key and the turned-off endpoint marked', async ({
    page,
  }, testInfo) => {
    await holdDevelopers(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page
      .getByRole('navigation', { name: 'Admin' })
      .getByRole('button', { name: /^All \d+$/ })
      .click();
    await page
      .getByRole('dialog', { name: /^All \d+ screens$/ })
      .getByRole('link', { name: 'Developers', exact: true })
      .click();
    await page.waitForURL(/\/ops\/developers$/);
    await expect(
      page.getByText('Live API calls, last 24 hours:').first(),
    ).toBeVisible();
    await expect(page.locator('main.dps.ops-dps')).toHaveAttribute(
      'data-scene',
      'ink',
    );
    await expect(page.getByText('4.2%').first()).toBeVisible();
    const top = page.getByRole('table', { name: /Live keys by calls/ });
    await expect(top.getByText('tm_live_sk_••••x9Qa')).toBeVisible();
    const paused = top.locator('tr', { hasText: 'Ticket desk' });
    await expect(paused).toHaveClass(/ops-hot/);
    await expect(paused.getByText('Paused')).toBeVisible();
    await expect(page.getByText('Turned off after 3 days')).toBeVisible();
    await expect(page.getByText('No apps yet.')).toBeVisible();
    // Fix round 1: the "found in public and revoked" slip, and the paused count in words.
    const slip = page.getByText('A live key was found in public and revoked.');
    await expect(slip).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Open the alert' }),
    ).toHaveAttribute(
      'href',
      '/ops/developers/alerts?alert=0193e1d2-5a6b-7c8d-9e0f-112233445566',
    );
    // The say line names the revoked alert first; once it is handled, the paused key in words.
    await page.getByRole('button', { name: 'Mark handled' }).click();
    await expect(slip).toHaveCount(0);
    await expect(
      page.getByText('One key is paused for failed payments.'),
    ).toBeVisible();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);
  });

  test('O2: a whole key is cleared and never sent; revoke needs a reason, then shows REVOKED after the 200', async ({
    page,
  }, testInfo) => {
    const state = await holdDevelopers(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/developers/keys');
    await expect(page.locator('main.dps.ops-dps')).toHaveAttribute(
      'data-scene',
      'purple',
    );
    const field = page.getByLabel('Last four characters');
    await field.fill(`tm_live_sk_${'A'.repeat(43)}abc123`);
    await expect(field).toHaveValue('');
    await expect(page.locator('#ops-key-err')).toContainText(
      'That looked like a whole key',
    );
    await page.getByRole('button', { name: 'Find' }).click();
    expect(state.keyQueries).toEqual([]);

    await field.fill('Q7zP');
    await page.getByRole('button', { name: 'Find' }).click();
    await expect(
      page.getByText('No key starts tm_live_sk_ and ends Q7zP.'),
    ).toBeVisible();
    await field.fill('x9Qa');
    await page.getByRole('button', { name: 'Find' }).click();
    await expect(page.getByText('tm_live_sk_••••x9Qa').first()).toBeVisible();
    expect(state.keyQueries.at(-1)).toBe('?start=tm_live_sk_&last4=x9Qa');
    await expectAccessible(page);
    // Fix round 1: the owner's People link, and People's own audited reveal.
    await expect(
      page.getByRole('link', { name: 'Open the owner in People' }),
    ).toHaveAttribute('href', '/ops/users?q=ada');
    await page.getByRole('button', { name: 'Reveal…' }).click();
    await page
      .getByRole('textbox', { name: 'Why do you need it?' })
      .fill('Owner asked support to confirm the email on the key.');
    await page.getByRole('button', { name: 'Reveal for this visit' }).click();
    await expect(page.getByText('@ada · ada@example.com')).toBeVisible();
    expect(state.revealed).toEqual([
      { reason: 'Owner asked support to confirm the email on the key.' },
    ]);

    await page.getByRole('button', { name: 'Revoke key…' }).click();
    const sheet = page.getByTestId('ops-key-revoke');
    await hold(page, sheet.getByRole('button', { name: /^Hold to revoke/ }));
    await expect(sheet.getByText('Write what happened.')).toBeVisible();
    expect(state.revoked).toEqual([]);
    await expect(page.getByText('REVOKED', { exact: true })).toHaveCount(0);
    await sheet
      .getByRole('textbox', { name: 'What happened' })
      .fill('Owner called support: key in a screenshot.');
    await hold(page, sheet.getByRole('button', { name: /^Hold to revoke/ }));
    await expect(
      page.getByRole('status').filter({ hasText: 'REVOKED' }),
    ).toBeVisible();
    expect(state.revoked).toEqual([
      { reason: 'leaked', note: 'Owner called support: key in a screenshot.' },
    ]);
    await expect(page.getByText('Revoked').first()).toBeVisible();
  });

  test('O3: a change sends plan, name, value and reason, then shows the waiting note', async ({
    page,
  }, testInfo) => {
    const state = await holdDevelopers(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/developers/limits');
    await expect(page.locator('main.dps.ops-dps')).toHaveAttribute(
      'data-scene',
      'lilac',
    );
    await expect(page.getByText('default 60')).toBeVisible();
    await page
      .getByRole('button', { name: 'Change Live webhook endpoints' })
      .click();
    const sheet = page.getByTestId('ops-limit-change');
    await sheet
      .getByRole('group', { name: 'Plan' })
      .getByRole('button', { name: 'Pro', exact: true })
      .click();
    await sheet.getByLabel('New value').fill('8');
    await sheet.getByLabel('Why?').fill('Launch partners need more endpoints.');
    await expectAccessible(page);
    await hold(
      page,
      sheet.getByRole('button', { name: /^Hold to send for approval/ }),
    );
    await expect(
      page.getByText('Waiting for a second person', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Cancel request' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /^Hold to approve/ }),
    ).toHaveCount(0);
    expect(state.limitChanges).toEqual([
      {
        plan: 'pro',
        name: 'webhook_endpoints',
        value: 8,
        reason: 'Launch partners need more endpoints.',
      },
    ]);
  });

  test('O3: someone else’s change is approved with a code, or refused with a reason, right here', async ({
    page,
  }, testInfo) => {
    const state = await holdDevelopers(page);
    const waiting = {
      requestId: '0193e1d2-0000-7000-8000-000000000002',
      plan: 'free' as const,
      name: 'requests_per_minute' as const,
      from: 60,
      to: 120,
      reason: 'Two Free shops hit 60 a minute at lunch every day.',
      requestedBy: 's•••@example.com',
      requestedAt: NOW,
      mine: false,
    };
    state.limits = { ...state.limits, waiting: [waiting] };
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/developers/limits');
    await expect(page.getByText('Waiting for you:').first()).toBeVisible();
    await expect(
      page.getByText(
        's•••@example.com wants Free calls a minute (live) at 120.',
      ),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Open Approvals' }),
    ).toBeVisible();
    await expectAccessible(page);
    await hold(page, page.getByRole('button', { name: /^Hold to approve/ }));
    const sheet = page.getByTestId('limit-approve');
    await sheet.getByLabel('Authenticator code').fill('123456');
    await sheet.getByRole('button', { name: 'Approve and run' }).click();
    await expect(page.getByText('Approved and done')).toBeVisible();
    expect(state.approvals).toEqual([
      { path: `/${waiting.requestId}/approve`, body: { code: '123456' } },
    ]);

    state.limits = { ...state.limits, waiting: [waiting] };
    await page.reload();
    await page.getByRole('button', { name: 'Refuse…' }).click();
    const refuse = page.getByTestId('limit-refuse');
    await refuse
      .getByRole('textbox', { name: 'Why refuse it?' })
      .fill('120 lets a runaway loop through; try 90 first.');
    await refuse.getByRole('button', { name: 'Refuse change' }).click();
    await expect(page.getByText('Refused. Nothing changed.')).toBeVisible();
    expect(state.approvals.at(-1)).toEqual({
      path: `/${waiting.requestId}/reject`,
      body: { reason: '120 lets a runaway loop through; try 90 first.' },
    });
  });

  test('O4: an alert opens and is marked handled', async ({
    page,
  }, testInfo) => {
    const state = await holdDevelopers(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/developers/alerts');
    await expect(page.getByText('Not handled yet:').first()).toBeVisible();
    await page
      .getByRole('row')
      .filter({ hasText: 'Example shop server' })
      .getByRole('button')
      .click();
    const sheet = page.getByTestId('ops-key-alert');
    await expect(sheet.getByText('true_positive')).toBeVisible();
    await expect(
      sheet.getByRole('link', {
        name: 'github.com/example-dev/shop-demo/blob/3f2a1c9/.env',
      }),
    ).toHaveAttribute('target', '_blank');
    await expectAccessible(page);
    await sheet
      .getByLabel('Note (optional)')
      .fill('Owner rolled their server key.');
    await hold(
      page,
      sheet.getByRole('button', { name: /^Hold to mark handled/ }),
    );
    await expect(page.locator('.ops-slam')).toHaveText('HANDLED');
    expect(state.handled).toEqual([{ note: 'Owner rolled their server key.' }]);
  });

  test('O4: a kept test key is revoked from its alert through Key lookup', async ({
    page,
  }, testInfo) => {
    const state = await holdDevelopers(page);
    state.alerts = [
      alert({
        outcome: 'kept_test',
        key: { ...alert().key!, start: 'tm_test_sk_', mode: 'test' },
      }),
    ];
    state.key = keyRow({ start: 'tm_test_sk_', mode: 'test' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    // The overview's "Open the alert" link opens that alert's sheet.
    await page.goto(
      '/ops/developers/alerts?alert=0193e1d2-5a6b-7c8d-9e0f-112233445566',
    );
    const sheet = page.getByTestId('ops-key-alert');
    await expect(sheet.getByText('@ada')).toBeVisible();
    await sheet.getByRole('link', { name: 'Revoke key…' }).click();
    await page.waitForURL(/\/ops\/developers\/keys\?keyId=key_.*&revoke=1$/);
    await expect(page.getByTestId('ops-key-revoke')).toBeVisible();
    expect(state.keyQueries.at(-1)).toBe(`?keyId=${KEY}`);
  });

  test('without developers.view each page says Not part of your role', async ({
    page,
  }, testInfo) => {
    await holdDevelopers(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const { email } = await enrolOwner(page, testInfo);
    const role = `nodev_${testInfo.workerIndex}_${Date.now() % 100000}`;
    await sql(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [role]);
    await sql(
      `INSERT INTO role_permissions (role_id, permission)
       SELECT $1, permission FROM role_permissions
        WHERE role_id = 'owner' AND permission NOT IN ('developers.view', 'developers.manage')`,
      [role],
    );
    await sql(
      `UPDATE staff s SET role_id = $1 FROM users u WHERE u.id = s.user_id AND lower(u.email) = $2`,
      [role, email.toLowerCase()],
    );
    for (const path of ['', '/keys', '/limits', '/alerts']) {
      await page.goto(`/ops/developers${path}`);
      await expect(page.getByText('Not part of your role')).toBeVisible();
    }
  });

  test('a phone: each page fits at 390px (photos at 390 and 1440 when OPS_DEVELOPERS_SCREENS names a folder)', async ({
    page,
  }, testInfo) => {
    const state = await holdDevelopers(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await enrolOwner(page, testInfo);
    const dir = process.env.OPS_DEVELOPERS_SCREENS;
    for (const [path, name] of [
      ['', 'o1-overview'],
      ['/keys', 'o2-keys'],
      ['/limits', 'o3-limits'],
      ['/alerts', 'o4-alerts'],
      ['/limits', 'o3-limits-approve'],
    ]) {
      // Fix round 1: the last Limits shot is someone else's change waiting for you (board O3 'approve').
      if (name === 'o3-limits-approve')
        state.limits = {
          ...state.limits,
          waiting: [
            {
              requestId: '0193e1d2-0000-7000-8000-000000000002',
              plan: 'free',
              name: 'requests_per_minute',
              from: 60,
              to: 120,
              reason: 'Two Free shops hit 60 a minute at lunch every day.',
              requestedBy: 's•••@example.com',
              requestedAt: NOW,
              mine: false,
            },
          ],
        };
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/ops/developers${path}`);
      await expect(
        page.getByRole('navigation', { name: 'Developers' }),
      ).toBeVisible();
      if (path === '/keys') {
        await page.getByLabel('Last four characters').fill('x9Qa');
        await page.getByRole('button', { name: 'Find' }).click();
        await expect(
          page.getByText('tm_live_sk_••••x9Qa').first(),
        ).toBeVisible();
      }
      expect(await fitsViewport(page), path).toBe(true);
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      for (const width of [390, 1440]) {
        await page.setViewportSize({
          width,
          height: width === 390 ? 844 : 900,
        });
        await page.evaluate(() => document.fonts.ready);
        await page.mouse.move(0, 0);
        await page.evaluate(() =>
          (document.activeElement as HTMLElement | null)?.blur(),
        );
        await page.screenshot({
          style: '.skip-link { visibility: hidden; }',
          path: `${dir}/${name}-${width}.png`,
          fullPage: true,
          animations: 'disabled',
          caret: 'hide',
        });
      }
    }
  });
});
