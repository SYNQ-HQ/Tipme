import { expect, test, type Page, type Route } from '@playwright/test';
import { setPosterSwitch } from './poster-switch';
import {
  atBothWidths,
  freshLoad,
  openRow,
  personAt,
  PHONE,
} from './giving-poster-setup';

// The poster "How gifts reach you" behind the dashboard_poster switch (the Giving board's G14,
// approved 15 Dec 2026 with its big words "You collect" and "Direct"): under the Giving home's
// "Set up.", the route's name big, today's sentence, and the organisation's own account with its one
// next step. The read, the owner-only set-up, Check again and every refusal are today's
// (useGivingRoute). The route and account calls stand in for the server in its shapes: nothing
// reaches our payment partner, and set-up is refused rather than opened.
//
// @alone: the switch changes the dashboard for every account on the lane. Serial: switch off first.
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: PHONE });

type Account = 'none' | 'setting_up' | 'needs_action' | 'ready' | 'unavailable';

const view = (route: 'direct' | 'collect', account: Account | null) => ({
  route,
  takingGifts: account === 'ready' || route === 'collect',
  notTakingReason:
    account === 'ready' || route === 'collect' ? null : 'account_not_ready',
  directAccount: account ? { state: account, requirementsDue: 0 } : null,
  canSetUp: account === 'none',
});

/** Answers the route's read with `state()`; a failed read with 'error'; set-up is refused. */
async function standIn(
  page: Page,
  state: () =>
    { route: 'direct' | 'collect'; account: Account | null } | 'error',
) {
  const calls = { start: 0, refresh: 0 };
  await page.route(
    '**/v1/me/giving/organisations/*/route**',
    (route: Route) => {
      const url = route.request().url();
      if (url.endsWith('/direct-account')) {
        calls.start += 1;
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: 'GIVING_ROUTE_UNAVAILABLE',
              message: 'x',
              reference: 'r',
            },
          },
        });
      }
      if (url.endsWith('/refresh')) calls.refresh += 1;
      const now = state();
      if (now === 'error')
        return route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL', message: 'x', reference: 'r' } },
        });
      return route.fulfill({ json: { data: view(now.route, now.account) } });
    },
  );
  return calls;
}

const ROW = 'How gifts reach you';

test("@alone with the switch off, How gifts reach you is today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await standIn(page, () => ({ route: 'collect', account: null }));
  const { organisationId } = await personAt(page, testInfo);
  await page.goto(`/dashboard/giving?org=${organisationId}`);
  const section = page.locator('section.giving-section#route');
  await expect(section.locator('.giving-route')).toContainText(
    'TipMe collects your gifts and pays them out to you.',
  );
  await expect(page.locator('.dpgu')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone the owner: You collect, then Direct in each of its account’s states', async ({
    page,
  }, testInfo) => {
    let now:
      { route: 'direct' | 'collect'; account: Account | null } | 'error' = {
      route: 'collect',
      account: null,
    };
    const calls = await standIn(page, () => now);
    const { organisationId } = await personAt(page, testInfo);
    const show = async (next: typeof now, photo: string) => {
      now = next;
      await freshLoad(page, `/dashboard/giving?org=${organisationId}#route`);
      const panel = await openRow(page, ROW, 'route');
      await expect(panel.getByTestId('giving-route-word')).toBeVisible();
      await atBothWidths(page, photo);
      return panel;
    };

    // G14.1: You collect, the big words and today's sentence, no account.
    let panel = await show(
      { route: 'collect', account: null },
      'g14-1-collect',
    );
    await expect(panel.getByTestId('giving-route-word')).toHaveText(
      'You collect',
    );
    await expect(panel).toContainText(
      'TipMe collects your gifts and pays them out to you.',
    );
    await expect(panel).toContainText(
      'TipMe sets this. Contact TipMe if you think it should change.',
    );
    await expect(panel.getByTestId('giving-route-account')).toHaveCount(0);

    // G14.2: Direct, no account: Set up account (refused here, in today's words).
    panel = await show({ route: 'direct', account: 'none' }, 'g14-2-none');
    await expect(panel.getByTestId('giving-route-word')).toHaveText('Direct');
    await expect(panel).toContainText(
      'Gifts go into your organisation’s account with our payment partner.',
    );
    await expect(panel.getByTestId('giving-route-account')).toContainText(
      'Set up your organisation’s account with our payment partner to start taking gifts.',
    );
    await panel.getByRole('button', { name: 'Set up account' }).click();
    await expect(panel.getByRole('alert')).not.toBeEmpty();
    expect(calls.start).toBe(1);

    panel = await show(
      { route: 'direct', account: 'setting_up' },
      'g14-4-setting',
    );
    await expect(
      panel.getByRole('button', { name: 'Continue setting up' }),
    ).toBeVisible();
    panel = await show(
      { route: 'direct', account: 'needs_action' },
      'g14-6-action',
    );
    await expect(panel.getByTestId('giving-route-account')).toContainText(
      'Our payment partner needs more from you before gifts can be taken.',
    );
    panel = await show({ route: 'direct', account: 'ready' }, 'g14-7-ready');
    await expect(panel.getByTestId('giving-route-account')).toContainText(
      'Your account with our payment partner is ready.',
    );
    await expect(panel.getByRole('button')).toHaveCount(0);
    panel = await show(
      { route: 'direct', account: 'unavailable' },
      'g14-8-unavail',
    );
    await expect(panel.getByTestId('giving-route-account')).toContainText(
      'Setting up your own account isn’t open here yet.',
    );

    // G14.9: the read failed: today's words and Check again, which reads afresh.
    now = 'error';
    await freshLoad(page, `/dashboard/giving?org=${organisationId}#route`);
    panel = await openRow(page, ROW, 'route');
    const again = panel.getByRole('button', { name: 'Check again' });
    await expect(again).toBeVisible();
    await expect(panel.getByRole('alert')).not.toBeEmpty();
    await atBothWidths(page, 'g14-9-error');
    now = { route: 'collect', account: null };
    await again.click();
    await expect(panel.getByTestId('giving-route-word')).toHaveText(
      'You collect',
    );
  });

  test('@alone an HQ admin: told the owner sets it up, and may check again', async ({
    page,
  }, testInfo) => {
    let now: { route: 'direct' | 'collect'; account: Account | null } = {
      route: 'direct',
      account: 'none',
    };
    const calls = await standIn(page, () => now);
    const { organisationId } = await personAt(page, testInfo, {
      role: 'hq_admin',
    });
    await page.goto(`/dashboard/giving?org=${organisationId}#route`);
    let panel = await openRow(page, ROW, 'route');
    await expect(panel.getByTestId('giving-route-account')).toContainText(
      'Your organisation’s owner sets this up.',
    );
    await expect(panel.getByRole('button')).toHaveCount(0);
    await atBothWidths(page, 'g14-3-noneo');

    now = { route: 'direct', account: 'setting_up' };
    await page.reload();
    panel = await openRow(page, ROW, 'route');
    await expect(panel.getByTestId('giving-route-account')).toContainText(
      'Your account with our payment partner isn’t finished yet. Your organisation’s owner sets this up.',
    );
    await panel.getByRole('button', { name: 'Check again' }).click();
    await expect.poll(() => calls.refresh).toBe(1);
    await atBothWidths(page, 'g14-5-settingo');
  });
});
