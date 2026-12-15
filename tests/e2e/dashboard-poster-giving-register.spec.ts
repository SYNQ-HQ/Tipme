import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { signUpRecipient, UI_CHECKS, violationLines, withAxe } from './helpers';
import { accountOf } from './business-fixtures';
import { seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Register an organisation behind the dashboard_poster switch (the Giving board's G8,
// approved 15 Dec 2026, on the base scene in light and dark): /dashboard/giving/register picks it on
// the server while the switch is on, and today's form otherwise. The email check, the fields, the
// register call and its refusals are today's (useGivingRegister). Behaviour only: how it looks is
// checked by eye on the PR's photos (GIVING_POSTER_SCREENS names a folder for them).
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
 * .dpgn, when TIPME_UI_CHECKS=enforce. The frame around it (top row, footer) is shared by every
 * poster page and checked with them.
 */
async function pageAccessible(page: Page) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include('.dpgn')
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

const REGISTER = '/dashboard/giving/register';

/** A signed-in person with no organisation yet, on the register page. */
async function personOnRegister(page: Page, testInfo: TestInfo) {
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo, { live: false });
  await page.goto(REGISTER);
  return who;
}

const form = (page: Page) => page.locator('.dpgn form');
const formLine = (page: Page) =>
  form(page).locator('.dpgn-send [role="alert"]');

/** The organisation's fields, filled in with made-up details. */
async function fillIn(page: Page, slug: string) {
  await page.getByLabel('Organisation name').fill('Grace Assembly');
  await page.getByLabel('Address on TipMe').fill(slug);
  await page.getByLabel('Contact name').fill('Church Office');
  await page.getByLabel('Contact email').fill('office@example.com');
}

test("@alone with the switch off, Register an organisation is today's form", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await personOnRegister(page, testInfo);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Register an organisation' }),
  ).toBeVisible();
  await expect(page.locator('.business-apply__form')).toBeVisible();
  await expect(page.locator('.dpgn')).toHaveCount(0);
  await expect(page.locator('main.dps')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's form again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone the calm form, light and dark: fields marked, the address taken, no connection', async ({
    page,
  }, testInfo) => {
    await personOnRegister(page, testInfo);
    // The calm base scene: the frame's own, no poster colour.
    await expect(page.locator('main.dps')).toBeVisible();
    await expect(page.locator('main.dps')).not.toHaveAttribute(
      'data-scene',
      /.+/,
    );
    const head = page.getByRole('region', { name: 'Register an organisation' });
    await expect(head.locator('.dp-chip')).toHaveText('Giving');
    await expect(head.locator('em')).toHaveText('TipMe has verified it');
    await expect(head).toContainText(
      'It uses your own TipMe account. You can set everything up and preview its giving page now. It takes gifts once TipMe has verified it.',
    );
    await expect(
      form(page).getByRole('group', { name: 'Your organisation' }),
    ).toBeVisible();
    await expect(
      form(page).getByRole('group', { name: 'Contact for TipMe' }),
    ).toContainText(
      'Only your admins and TipMe staff see this. Givers never do.',
    );
    // The address is suggested from the name, as today, and shown in full under its field.
    await page.getByLabel('Organisation name').fill('Grace Assembly');
    await expect(page.getByLabel('Address on TipMe')).toHaveValue(
      'grace-assembly',
    );
    await expect(form(page)).toContainText('/give/grace-assembly');
    await expect(
      page.getByRole('combobox', { name: 'Type of organisation' }),
    ).toHaveValue('church');
    await page.getByLabel('Contact name').fill('Church Office');
    const register = form(page).getByRole('button', {
      name: 'Register organisation',
    });
    expect((await register.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
      44,
    );
    await atBothWidths(page, 'g8-1-form');
    // Built for the dark theme too (the frame's button is there).
    await setTheme(page, 'dark');
    await expect(
      page.getByRole('button', { name: 'Switch to light theme' }),
    ).toBeVisible();
    await setTheme(page, 'light');

    // Fields marked: today's refusal, each under its field, the first one focused.
    await page.getByLabel('Organisation name').fill('');
    await page.getByLabel('Address on TipMe').fill('Example Church!');
    await page.getByLabel('Contact email').fill('contact@');
    await page.getByLabel('Contact phone (optional)').fill('12');
    await register.click();
    await expect(formLine(page)).toHaveText('Check the fields marked above.');
    await expect(page.getByLabel('Organisation name')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(page.getByLabel('Organisation name')).toBeFocused();
    await expect(form(page)).toContainText(
      'Enter a name, up to 80 characters.',
    );
    await expect(form(page)).toContainText(
      'Use 3 to 40 lower-case letters, numbers and hyphens inside.',
    );
    await expect(form(page)).toContainText('Enter an email address.');
    await expect(form(page)).toContainText(
      'Enter a phone number with at least 7 digits, or leave it empty.',
    );
    await expect(page.locator('.dpgn .dpgn-err')).toHaveCount(4);
    await atBothWidths(page, 'g8-2-errors');

    // The address taken by another organisation.
    const { slug } = await seedOrganisation();
    await fillIn(page, slug);
    await page.getByLabel('Contact phone (optional)').fill('');
    await register.click();
    await expect(form(page)).toContainText(
      'That address is taken. Try another.',
    );
    await expect(page.getByLabel('Address on TipMe')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(page.locator('.dpgn .dpgn-err')).toHaveCount(1);
    await atBothWidths(page, 'g8-3-taken');

    // No connection: today's words on the form's line.
    const post = (url: URL) => url.pathname === '/v1/me/giving/organisations';
    await page.route(post, (route) =>
      route.request().method() === 'POST' ? route.abort() : route.fallback(),
    );
    await page
      .getByLabel('Address on TipMe')
      .fill(`grace-${randomUUID().slice(0, 8)}`);
    await register.click();
    await expect(formLine(page)).toHaveText(
      'We couldn’t reach TipMe. Check your connection and try again.',
    );
    await atBothWidths(page, 'g8-5-net');
    await page.unroute(post);
  });

  test('@alone registering: busy, then the new organisation’s Giving home', async ({
    page,
  }, testInfo) => {
    await personOnRegister(page, testInfo);
    const slug = `grace-${randomUUID().slice(0, 8)}`;
    await fillIn(page, slug);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const post = (url: URL) => url.pathname === '/v1/me/giving/organisations';
    await page.route(post, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await held;
      return route.continue();
    });
    await form(page)
      .getByRole('button', { name: 'Register organisation' })
      .click();
    const busy = form(page).getByRole('button', { name: 'Registering…' });
    await expect(busy).toBeDisabled();
    await atBothWidths(page, 'g8-4-busy');
    release();
    // On success it opens the new organisation's Giving home (G1), as today.
    await expect(page).toHaveURL(/\/dashboard\/giving\?org=[0-9a-f-]{36}$/);
    await expect(
      page.getByRole('heading', { level: 1, name: /Grace Assembly/ }),
    ).toBeVisible();
  });

  test('@alone email not confirmed: the slip and the way to Settings, no form', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const who = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(who.email);
    await sql(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
      userId,
    ]);
    await page.goto(REGISTER);
    const slip = page.locator('.dpgn .dpgn-slip');
    await expect(
      slip.getByRole('heading', {
        level: 2,
        name: 'Confirm your email first.',
      }),
    ).toBeVisible();
    await expect(slip).toContainText(
      'TipMe writes to you there about your organisation, so your account needs a confirmed email before you register one.',
    );
    await expect(
      slip.getByRole('link', { name: 'Go to Settings' }),
    ).toHaveAttribute('href', '/dashboard/settings');
    await expect(page.locator('.dpgn form')).toHaveCount(0);
    await atBothWidths(page, 'g8-6-email');
  });
});
