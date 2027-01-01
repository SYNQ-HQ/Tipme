import { mkdirSync } from 'node:fs';
import { randomBytes, randomInt } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import type {
  OpsAppEarnings,
  OpsCollectDisputeDetail,
} from '../../packages/contracts/src';
import { seedBusiness } from './business-fixtures';
import { NOW, ok } from './developer-stubs';
import { seedOrganisation, seedOwner } from './giving-fixtures';
import {
  UI_CHECKS,
  axeViolations,
  expectAccessible,
  identity,
  signInWithEmail,
  violationLines,
} from './helpers';
import { enrolOwner, grantOwner, mismatchedTip, sql } from './ops-helpers';
import { WEB_ORIGIN } from './stack';

// The admin in the redesigned dashboard's look (owner, 27 Dec 2026), behind the ops_redesign switch,
// drawn here for one browser. What each page does is today's (the other ops specs); this checks that
// every page opens in the new look, reads well, fits, and that nothing serious happens on one press.

/** The new look in this browser only, never the lane's shared switch. */
const redesigned = (context: BrowserContext) =>
  context.addCookies([
    // OPS_REDESIGN_COOKIE in apps/web/src/lib/ops-redesign.ts.
    { name: 'tm-redesign-ops', value: '1', url: WEB_ORIGIN },
  ]);

/** Photos for the review only when GIVE_SCREENS names a folder; never a baseline, never in CI. */
async function photo(page: Page, name: string, full = true) {
  const dir = process.env.GIVE_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `${dir}/${name}-${width}.png`,
      fullPage: full,
      caret: 'hide',
    });
  }
}

const main = (page: Page) => page.locator('main.opr');

/** Nothing scrolls sideways or is cut, and every control fits a finger. */
async function fits(page: Page, name: string) {
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const found = await page.evaluate(() => {
      const root = document.documentElement;
      const slides = (one: Element) => {
        for (let at = one.parentElement; at; at = at.parentElement)
          if (/auto|scroll/.test(getComputedStyle(at).overflowX)) return true;
        return false;
      };
      const shown = [...document.querySelectorAll('main.opr *')].filter(
        (one) => one.checkVisibility() && !one.closest('.sr-only'),
      );
      const say = (one: Element) =>
        `${one.tagName}.${one.className} "${(one.textContent ?? '').slice(0, 40)}"`;
      return {
        sideways: root.scrollWidth - root.clientWidth,
        cut: shown
          .filter((one) => {
            const box = one.getBoundingClientRect();
            return (
              one.matches('h1, h2, h3, p, a, button, b, input, td') &&
              box.width > 0 &&
              box.right > root.clientWidth + 1 &&
              !slides(one)
            );
          })
          .map(say),
        // A table wider than its card hides its last columns. Only the roles' grid slides on purpose.
        hidden: shown
          .filter(
            (one) =>
              one.matches('.ops-ot') &&
              !one.querySelector('tbody th') &&
              one.scrollWidth > one.clientWidth + 1,
          )
          .map(
            (one) =>
              `${one.querySelector('table')?.getAttribute('aria-label')} +${one.scrollWidth - one.clientWidth}`,
          ),
        small: shown
          .filter((one) => {
            if (!one.matches('button, select, summary, input, .dp-pill'))
              return false;
            // A tick box is pressed by its label's row.
            const box = (
              one.matches('[type=checkbox], [type=radio]')
                ? (one.closest('label') ?? one)
                : one
            ).getBoundingClientRect();
            return box.width > 1 && box.height > 1 && box.height < 43.5;
          })
          .map(say),
        tiny: [
          ...new Set(
            shown
              .filter(
                (one) =>
                  [...one.childNodes].some(
                    (node) => node.nodeType === 3 && node.textContent?.trim(),
                  ) && parseFloat(getComputedStyle(one).fontSize) < 13,
              )
              .map(say),
          ),
        ],
      };
    });
    expect.soft(found, `${name} at ${width}`).toEqual({
      sideways: 0,
      cut: [],
      hidden: [],
      small: [],
      tiny: [],
    });
  }
}

/** One page: opens in the new frame, one h1, no loading left, reads well and fits. */
async function look(page: Page, path: string, name: string) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(path);
  await expect(main(page)).toBeVisible();
  await expect(main(page).locator('h1')).toHaveCount(1);
  await expect(main(page).locator('h1')).toBeVisible();
  await expect(
    page.locator(
      ':is(.site-header, .site-footer, .ops-frame, .dps-foot):visible',
    ),
  ).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  await expect(page.getByText(/^Loading/)).toHaveCount(0);
  // The poster's own decoration has no place here.
  await expect(
    page.locator(':is(.ops-slam, .dp-tape, .dp-stk, .dps-coin):visible'),
  ).toHaveCount(0);
  await expect(main(page).getByText(/\b[Hh]old (to|the|a) /)).toHaveCount(0);
  await photo(page, name);
  await fits(page, name);
  // Soft, so one page's trouble never hides the next page's.
  if (UI_CHECKS === 'enforce')
    expect
      .soft(violationLines(await axeViolations(page)), `${name}: axe`)
      .toEqual([]);
}

const GROUPS: Record<
  string,
  (request: APIRequestContext) => Promise<[string, string][]>
> = {
  'Now and People': async (request) => {
    const { businessId } = await seedBusiness({ owner: await seedOwner() });
    const { organisationId } = await seedOrganisation({
      name: 'Bright Steps',
    });
    const issueId = await mismatchedTip(request, 'tobi');
    return [
      ['/ops', 'overview'],
      ['/ops/approvals', 'approvals'],
      ['/ops/issues', 'issues'],
      [`/ops/issues/${issueId}`, 'issue'],
      ['/ops/search', 'search'],
      ['/ops/users', 'people'],
      ['/ops/businesses', 'businesses'],
      [`/ops/businesses/${businessId}`, 'business'],
      ['/ops/pages', 'pages'],
      ['/ops/usernames', 'usernames'],
      ['/ops/referrals', 'referrals'],
      ['/ops/giving', 'giving'],
      ['/ops/giving/gifts', 'giving-gifts'],
      ['/ops/giving/verifications', 'giving-verifications'],
      ['/ops/giving/fees', 'giving-fees'],
      ['/ops/giving/limits', 'giving-limits'],
      ['/ops/giving/settings', 'giving-settings'],
      [`/ops/giving/organisations/${organisationId}`, 'giving-organisation'],
    ];
  },
  'Money and Developers': async () => [
    ['/ops/pro-price', 'prices'],
    ['/ops/giving/pro-price', 'giving-pro-price'],
    ['/ops/plan-fees', 'plan-fees'],
    ['/ops/plan-fees/waivers', 'waivers'],
    ['/ops/plan-fees/dollar-tips', 'dollar-tips'],
    ['/ops/collect', 'collect'],
    ['/ops/collect/held', 'collect-held'],
    ['/ops/collect/transfers', 'collect-transfers'],
    ['/ops/collect/disputes', 'collect-disputes'],
    ['/ops/collect/reserve', 'collect-reserve'],
    ['/ops/collect/unclaimed', 'collect-unclaimed'],
    ['/ops/collect/settings', 'collect-settings'],
    ['/ops/collect/bank-names', 'collect-bank-names'],
    ['/ops/older-accounts', 'older-accounts'],
    ['/ops/split-accounts', 'split-accounts'],
    ['/ops/developers', 'developers'],
    ['/ops/developers/apps', 'developer-apps'],
    ['/ops/developers/keys', 'developer-keys'],
    ['/ops/developers/limits', 'developer-limits'],
    ['/ops/developers/alerts', 'developer-alerts'],
    ['/ops/developers/app-fees', 'developer-app-fees'],
  ],
  'Platform, Record and Staff': async () => {
    const number = randomInt(100_000, 2_000_000_000);
    await sql(
      `INSERT INTO changelog_entries (pr_number, merge_sha, merged_at, pr_title, staff_text, user_text, audience)
       VALUES ($1, $2, now() + interval '1 year', 'Pin a note', 'Staff can see pinned notes too.', 'You can pin a note.', 'everyone')`,
      [number, randomBytes(20).toString('hex')],
    );
    return [
      ['/ops/switches', 'switches'],
      ['/ops/providers', 'providers'],
      ['/ops/providers/confirm', 'provider-test'],
      ['/ops/email', 'email'],
      ['/ops/visibility', 'visibility'],
      ['/ops/market', 'market'],
      ['/ops/audit', 'audit'],
      ['/ops/changelog', 'changelog'],
      [`/ops/changelog/${number}`, 'changelog-entry'],
      ['/ops/announcements', 'announcements'],
      ['/ops/staff', 'your-access'],
      ['/ops/staff/people', 'staff'],
      ['/ops/staff/roles', 'roles'],
      ['/ops/no-such-page', 'missing'],
    ];
  },
};

for (const [group, pages] of Object.entries(GROUPS))
  test(`${group}: every page opens in the new look, reads well and fits`, async ({
    page,
    context,
    request,
  }, testInfo) => {
    test.setTimeout(300_000);
    await redesigned(context);
    await enrolOwner(page, testInfo);
    for (const [path, name] of await pages(request))
      await test.step(name, () => look(page, path, name));
  });

// Two pages about one thing, answered here in the server's shapes: nothing in the lane has a dispute
// or an app that took a fee. The real answers are proven by the integration tests.
test('one dispute, one app’s fees and one person open in the new look', async ({
  page,
  context,
}, testInfo) => {
  const id = '0193f000-0000-7000-8000-0000000000a1';
  const dispute: OpsCollectDisputeDetail = {
    id,
    handle: 'oluwadamilola_adebayo_ogunlesi',
    amountMinor: '123456700',
    currency: 'NGN',
    status: 'open',
    reason: 'fraudulent',
    respondBy: NOW,
    evidenceState: 'draft',
    heldMinor: '123456700',
    settledAt: null,
    createdAt: NOW,
    partnerDisputeId: 'dsp_e2e_1',
    shareStep: 'balance',
    decidedAt: null,
    feeMinor: null,
    feeCurrency: null,
    evidence: {
      state: 'draft',
      files: [{ contentType: 'application/pdf', bytes: 20_480 }],
      askedAt: null,
      submittedAt: null,
      canSubmit: true,
      late: false,
      maxFiles: 1,
    },
    holdRelease: {
      possible: false,
      why: 'Only a dispute closed without a ruling keeps its hold for a refund.',
    },
  };
  const app: OpsAppEarnings = {
    app: {
      appId: id,
      clientId: 'app_abcdefghijklmnopqrstuvwx',
      name: 'Example Books and Bindery of Victoria Island',
      ownerHandle: 'tobi',
    },
    balanceMinor: '123456700',
    belowZero: false,
    totals: { readyMinor: '123456700', waitingMinor: '0', heldMinor: '0' },
    issueId: null,
    lines: (['refund_kept', 'fee'] as const).map((kind) => ({
      at: NOW,
      kind,
      tip: '0193f000-0000-7000-8000-0000000000b2',
      payout: null,
      amountMinor: kind === 'fee' ? '123456700' : '0',
      direction: 'credit',
    })),
  };
  await page.route(`**/v1/ops/collect/disputes/${id}`, (route) =>
    ok(route, dispute),
  );
  await page.route(`**/v1/ops/developers/app-fees/${id}`, (route) =>
    ok(route, app),
  );
  await redesigned(context);
  await enrolOwner(page, testInfo);
  await look(page, `/ops/collect/disputes/${id}`, 'collect-dispute');
  await expect(main(page)).toContainText('@oluwadamilola_adebayo_ogunlesi');
  await look(page, `/ops/developers/app-fees/${id}`, 'developer-app-earnings');
  await expect(main(page)).toContainText('Example Books and Bindery');

  await page.goto('/ops/users');
  await page
    .getByTestId('ops-people')
    .getByRole('row')
    .getByRole('button')
    .first()
    .click();
  await expect(page.getByTestId('person-sheet')).toBeVisible();
  await photo(page, 'person-sheet', false);
  await fits(page, 'person-sheet');
  await expectAccessible(page);
});

test('the frame: the menu, the open group’s pages, every page one press away, and the way out', async ({
  page,
  context,
}, testInfo) => {
  await redesigned(context);
  await enrolOwner(page, testInfo);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/ops/audit');
  await expect(main(page).getByRole('note').first()).toHaveText(
    'Staff area · every view and action is recorded',
  );
  await expect(
    page
      .getByRole('navigation', { name: 'Admin', exact: true })
      .getByRole('link', { name: 'Audit log' }),
  ).toHaveAttribute('aria-current', 'page');
  const beside = page.getByRole('navigation', { name: 'Record pages' });
  await expect(beside.getByRole('link')).toHaveText([
    'Audit log',
    'Changelog',
    'Announcements',
  ]);
  await beside.getByRole('link', { name: 'Changelog' }).click();
  await expect(page).toHaveURL(/\/ops\/changelog$/);
  await expect(beside.locator('[aria-current]')).toHaveText('Changelog');

  await page.getByRole('button', { name: /^All \d+ pages$/ }).click();
  const all = page.getByRole('dialog', { name: /^All \d+ pages$/ });
  await expect(all.getByRole('heading', { level: 3 })).toHaveText([
    'Now',
    'People',
    'Money',
    'Platform',
    'Record',
    'Staff',
  ]);
  await expect(all).toContainText('Your role Owner');
  await expectAccessible(page);
  await photo(page, 'all-pages', false);
  await all.getByRole('link', { name: 'Usernames' }).click();
  await expect(page).toHaveURL(/\/ops\/usernames$/);
  await expect(all).toBeHidden();

  // A phone: the bar at the bottom, and the same sheet behind More.
  await page.setViewportSize({ width: 390, height: 844 });
  const bar = page.getByRole('navigation', { name: 'Admin, bottom' });
  await expect(bar.getByRole('link')).toHaveText([
    'Overview',
    /^Approvals/,
    'Issues',
    'People',
  ]);
  // The group's row slides, and the open page's link is never out of sight.
  await page.goto('/ops/referrals');
  await expect(
    page.locator('.opr-beside a[aria-current="page"]'),
  ).toBeInViewport({ ratio: 1 });
  await bar.getByRole('button', { name: 'More' }).click();
  // Waited for from before the press: the dashboard sends this person, who has no page, on to sign-up.
  const left = page.waitForURL(/\/dashboard/, { waitUntil: 'commit' });
  await all.getByRole('button', { name: 'Leave admin' }).click();
  await left;
});

test('switches: one press asks first, and Cancel changes nothing', async ({
  page,
  context,
}, testInfo) => {
  await redesigned(context);
  await enrolOwner(page, testInfo);
  await page.goto('/ops/switches');
  const lever = main(page).getByRole('switch', { name: 'Page Studio' });
  const before = await lever.getAttribute('aria-checked');
  const asked: string[] = [];
  page.on('request', (one) => {
    if (one.method() === 'POST' && /\/v1\/ops\//.test(one.url()))
      asked.push(one.url());
  });
  await lever.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await expect(sheet).not.toContainText(/[Hh]old/);
  await expectAccessible(page);
  await photo(page, 'switch-sheet', false);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(lever).toHaveAttribute('aria-checked', before!);
  expect(asked).toEqual([]);
});

test('before the admin opens: setting up the authenticator reads well and fits', async ({
  page,
  context,
}, testInfo) => {
  await redesigned(context);
  const { email } = identity(testInfo);
  const enrolmentCode = await grantOwner(email);
  await signInWithEmail(page, email, '/sign-in?next=/ops');
  await expect(
    page.getByRole('heading', { name: 'Set up your authenticator' }),
  ).toBeVisible();
  await photo(page, 'enrol');
  await fits(page, 'enrol');
  await expectAccessible(page);
  await page.getByLabel('Enrolment code').fill(enrolmentCode);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(
    page.getByRole('img', { name: /QR code for your authenticator/ }),
  ).toBeVisible();
  await photo(page, 'enrol-code');
  await fits(page, 'enrol-code');
  await expectAccessible(page);
});

test('the switch off: today’s admin', async ({ page }, testInfo) => {
  await enrolOwner(page, testInfo);
  await page.goto('/ops/audit');
  await expect(page.locator('main.ops-page')).toBeVisible();
  await expect(page.locator('.opr')).toHaveCount(0);
});
