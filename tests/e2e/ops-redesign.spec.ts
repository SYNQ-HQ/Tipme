import { mkdirSync } from 'node:fs';
import { randomBytes, randomInt } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { seedBusiness } from './business-fixtures';
import { seedOrganisation, seedOwner } from './giving-fixtures';
import {
  UI_CHECKS,
  axeViolations,
  expectAccessible,
  identity,
  signInWithEmail,
  violationLines,
} from './helpers';
import { enrolOwner, grantOwner, sql } from './ops-helpers';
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

const GROUPS: Record<string, () => Promise<[string, string][]>> = {
  'Now and People': async () => {
    const { businessId } = await seedBusiness({ owner: await seedOwner() });
    const { organisationId } = await seedOrganisation({
      name: 'Bright Steps',
    });
    const [issue] = await sql<{ id: string }>(
      `SELECT id FROM issues ORDER BY id DESC LIMIT 1`,
    );
    return [
      ['/ops', 'overview'],
      ['/ops/approvals', 'approvals'],
      ['/ops/issues', 'issues'],
      ...(issue
        ? ([[`/ops/issues/${issue.id}`, 'issue']] as [string, string][])
        : []),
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
    ['/ops/collect', 'collect'],
    ['/ops/collect/held', 'collect-held'],
    ['/ops/collect/transfers', 'collect-transfers'],
    ['/ops/collect/disputes', 'collect-disputes'],
    ['/ops/collect/reserve', 'collect-reserve'],
    ['/ops/collect/unclaimed', 'collect-unclaimed'],
    ['/ops/collect/settings', 'collect-settings'],
    ['/ops/collect/bank-names', 'collect-bank-names'],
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
  }, testInfo) => {
    test.setTimeout(300_000);
    await redesigned(context);
    await enrolOwner(page, testInfo);
    for (const [path, name] of await pages())
      await test.step(name, () => look(page, path, name));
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
  await all.getByRole('button', { name: 'Leave admin' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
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
