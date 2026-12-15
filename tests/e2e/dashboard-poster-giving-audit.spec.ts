import AxeBuilder from '@axe-core/playwright';
import { mkdirSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { signUpRecipient, UI_CHECKS, violationLines, withAxe } from './helpers';
import { accountOf } from './business-fixtures';
import { seedOrganisation, seedOwner } from './giving-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Audit log behind the dashboard_poster switch (the Giving board's G9, approved 15 Dec
// 2026, on the base scene in light and dark): /dashboard/giving/audit picks it on the server while
// the switch is on, and today's page otherwise. Every row and later page is today's
// (useGivingOrganisation, useGivingAudit). Behaviour only: how it looks is checked by eye on the
// PR's photos (GIVING_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. The file runs in order in one worker: the switch-off test first, then the rest with
// the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
type Theme = 'light' | 'dark';

/** The frame's theme, as its button sets it (the saved choice), without reloading the page. */
async function setTheme(page: Page, theme: Theme) {
  await page.evaluate((value) => {
    localStorage.setItem('tm-theme', value);
    window.dispatchEvent(new StorageEvent('storage'));
  }, theme);
  const frame = page.locator('main.dps');
  await expect(frame).toHaveAttribute('data-theme', theme);
  // The frame eases its colour over 0.7 s: measured and photographed once it has landed.
  await expect(frame).toHaveCSS(
    'background-color',
    theme === 'dark' ? 'rgb(11, 11, 11)' : 'rgb(244, 242, 238)',
  );
}

/** No sideways scroll: the table reflows on a phone, it never scrolls the page. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * No axe violations (WCAG 2.2 AA, colour contrast included) in this page's own content, the root
 * .dpga, when TIPME_UI_CHECKS=enforce. The frame around it (top row, footer) is shared by every
 * poster page and checked with them.
 */
async function pageAccessible(page: Page) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include('.dpga')
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });
}

/**
 * At each width, in light and (while photos or UI checks are wanted) dark: no sideways scroll, no
 * axe violations in the page's content (UI checks only), and a photo when GIVING_POSTER_SCREENS
 * names a folder (never a baseline, never in CI). Ends on the phone, light.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.GIVING_POSTER_SCREENS;
  const themes: Theme[] =
    dir || UI_CHECKS === 'enforce' ? ['light', 'dark'] : ['light'];
  for (const theme of themes) {
    await setTheme(page, theme);
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => fits(page)).toBe(true);
      if (viewport === PHONE) await pageAccessible(page);
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      // No focus ring left over from a click (the skip link once took it).
      await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.blur(),
      );
      await page.screenshot({
        // A full-page photo draws the phone's fixed tab bar partway down, over the page, and can
        // catch the skip link mid-way: both left out of the photo, never out of the page.
        style:
          viewport === PHONE
            ? '.dps-tabbar, .skip-link { visibility: hidden; }'
            : '.skip-link { visibility: hidden; }',
        path: `${dir}/${name}-${theme}-${viewport.width}.png`,
        fullPage: true,
        animations: 'disabled',
        caret: 'hide',
      });
    }
  }
  await setTheme(page, 'light');
  await page.setViewportSize(PHONE);
}

/** The live-events stream answers at once (its long poll holds pages). */
async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

/**
 * A signed-in owner of a fresh organisation, and a way to write its audit rows: by them ("You"), by
 * another person with no page ("A TipMe user"), or by TipMe (no actor). Made-up people only.
 */
async function ownerWithAudit(page: Page, testInfo: TestInfo) {
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const { organisationId } = await seedOrganisation({ owner: userId });
  const other = await seedOwner();
  const write = (
    action: string,
    by: 'you' | 'other' | 'tipme',
    minutesAgo: number,
  ) =>
    sql(
      `INSERT INTO giving_audit_events (id, organisation_id, actor_user_id, action, created_at)
       VALUES (gen_random_uuid(), $1, $2, $3, now() - make_interval(mins => $4))`,
      [
        organisationId,
        by === 'you' ? userId : by === 'other' ? other : null,
        action,
        minutesAgo,
      ],
    );
  return { organisationId, write };
}

const audit = (organisationId: string) =>
  `/dashboard/giving/audit?org=${organisationId}`;

const rows = (page: Page) => page.locator('.dpga .dpga-rows li');

test("@alone with the switch off, the audit log is today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { organisationId, write } = await ownerWithAudit(page, testInfo);
  await write('export.csv', 'you', 1);
  await page.goto(audit(organisationId));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Audit log' }),
  ).toBeVisible();
  await expect(
    page.locator('.giving-audit .giving-audit__list li'),
  ).toHaveCount(1);
  await expect(page.locator('.dpga')).toHaveCount(0);
  await expect(page.locator('main.dps')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's audit log again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone the quiet list: bold action, then who and when, light and dark', async ({
    page,
  }, testInfo) => {
    const { organisationId, write } = await ownerWithAudit(page, testInfo);
    await write('verification.submit', 'you', 30);
    await write('verification.decided', 'tipme', 20);
    await write('category.add', 'other', 10);
    await write('export.csv', 'you', 1);
    await page.goto(audit(organisationId));
    // The calm base scene: the frame's own, no poster colour.
    await expect(page.locator('main.dps')).toBeVisible();
    await expect(page.locator('main.dps')).not.toHaveAttribute(
      'data-scene',
      /.+/,
    );
    const head = page.getByRole('region', { name: 'Audit log' });
    await expect(
      head.getByRole('link', { name: 'Back to Giving' }),
    ).toHaveAttribute('href', `/dashboard/giving?org=${organisationId}`);
    await expect(head.getByText('Grace Assembly')).toBeVisible();
    await expect(head.locator('.dp-chip')).toHaveText('Giving');
    await expect(head.locator('em')).toHaveText('and when');

    // Newest first, each as today's words: the action bold, then who and when.
    await expect(rows(page)).toHaveCount(4);
    await expect(rows(page).nth(0).locator('strong')).toHaveText(
      'Downloaded gifts as CSV',
    );
    await expect(rows(page).nth(0).locator('span')).toHaveText(
      /^You · \d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}$/,
    );
    await expect(rows(page).nth(0).locator('time')).toHaveAttribute(
      'datetime',
      /^\d{4}-\d{2}-\d{2}T/,
    );
    await expect(rows(page).nth(1)).toContainText('Added a category');
    await expect(rows(page).nth(1)).toContainText('A TipMe user ·');
    await expect(rows(page).nth(2)).toContainText('Verification decided');
    await expect(rows(page).nth(2)).toContainText('TipMe ·');
    await expect(rows(page).nth(3)).toContainText('Sent the verification');
    await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(
      0,
    );
    await atBothWidths(page, 'g9-1-loaded');
    // Built for the dark theme too (the frame's button is there).
    await setTheme(page, 'dark');
    await expect(
      page.getByRole('button', { name: 'Switch to light theme' }),
    ).toBeVisible();
    await setTheme(page, 'light');
  });

  test('@alone nothing has changed yet: today’s words on a slip', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await ownerWithAudit(page, testInfo);
    await page.goto(audit(organisationId));
    await expect(
      page
        .locator('.dpga')
        .getByRole('heading', { level: 2, name: 'Nothing has changed yet.' }),
    ).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await atBothWidths(page, 'g9-3-empty');
  });

  test('@alone Show more: a page that fails says so and stays; the next try adds it', async ({
    page,
  }, testInfo) => {
    const { organisationId, write } = await ownerWithAudit(page, testInfo);
    for (let i = 0; i < 51; i += 1) await write('look.change', 'you', i + 1);
    await page.goto(audit(organisationId));
    await expect(rows(page)).toHaveCount(50);
    const nextPage = (url: URL) =>
      url.pathname.startsWith('/v1/') &&
      url.pathname.endsWith('/audit') &&
      url.searchParams.has('cursor');
    await page.route(nextPage, (route) => route.abort());
    const more = page.getByRole('button', { name: 'Show more' });
    await more.click();
    await expect(
      page
        .locator('.dpga')
        .getByRole('alert')
        .filter({ hasText: 'Those changes didn’t load. Try again.' }),
    ).toBeVisible();
    await expect(more).toBeVisible();
    await atBothWidths(page, 'g9-2-more-failed');
    await page.unroute(nextPage);
    await more.click();
    await expect(rows(page)).toHaveCount(51);
    await expect(more).toHaveCount(0);
  });

  test('@alone loading, then a failed read with Try again; another organisation is not found', async ({
    page,
  }, testInfo) => {
    const { organisationId, write } = await ownerWithAudit(page, testInfo);
    await write('export.csv', 'you', 1);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = false;
    // The API's read, never the page's own address (/dashboard/giving/audit).
    const read = (url: URL) =>
      url.pathname.startsWith('/v1/') && url.pathname.endsWith('/audit');
    await page.route(read, async (route) => {
      if (fail) return route.fulfill({ status: 500, body: '{}' });
      await held;
      return route.continue();
    });
    await page.goto(audit(organisationId));
    await expect(
      page.locator('.dpga-list').getByText('Loading your giving'),
    ).toBeAttached();
    await atBothWidths(page, 'g9-4-loading');
    release();
    await expect(rows(page)).toHaveCount(1);

    fail = true;
    await page.goto(audit(organisationId));
    await expect(
      page.locator('.dpga-list').getByText('Your giving didn’t load.'),
    ).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await atBothWidths(page, 'g9-5-error');
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(rows(page)).toHaveCount(1);

    await page.unroute(read);
    await page.goto(audit('00000000-0000-7000-8000-000000000009'));
    await expect(
      page.getByRole('heading', { name: 'We can’t find that page.' }),
    ).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
  });
});
