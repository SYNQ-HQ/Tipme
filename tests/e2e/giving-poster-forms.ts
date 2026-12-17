import { createHash, randomInt, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { signUpRecipient, violationLines, withAxe } from './helpers';
import { accountOf } from './business-fixtures';
import { seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';
import { clearCookiesKeepPoster } from './poster-preview';

// Shared by the poster Giving specs for the Giving board's G19–G22 (batch D: Codes, Look, Giving
// page settings, and the empty, error and join states). G19–G21 are rows under the Giving home's
// "Set up." heading, opening in place on the base scene. Made-up names only; every read and write
// is the real API's (Giving setup only: no payment request is made).

export const PHONE = { width: 390, height: 844 };
export const DESKTOP = { width: 1440, height: 900 };

/** The live-events stream answers at once (its long poll holds pages). */
export async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

/** A signed-in owner of a fresh organisation named Grace Assembly, on its Giving page. */
export async function ownerAt(
  page: Page,
  testInfo: TestInfo,
  options: Parameters<typeof seedOrganisation>[0] = {},
  go = true,
) {
  await quietEvents(page);
  // A second owner in one test starts signed out, so sign-up shows its email field.
  await clearCookiesKeepPoster(page);
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const seeded = await seedOrganisation({ owner: userId, ...options });
  if (go) await page.goto(`/dashboard/giving?org=${seeded.organisationId}`);
  return { who, userId, ...seeded };
}

/**
 * An open invitation by link to `organisationId` (an HQ admin's), as the owner's "Make invitation
 * link" stores it: only the code's sha256 is kept. Returns the code for `#join=`.
 */
export async function seedInvitation(
  organisationId: string,
  invitedBy: string,
) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const code = Array.from(
    { length: 16 },
    () => alphabet[randomInt(alphabet.length)],
  ).join('');
  await sql(
    `INSERT INTO giving_invitations (id, organisation_id, role, target, code_sha256, invited_by,
       created_at, expires_at)
     VALUES ($1, $2, 'hq_admin', 'link', $3, $4, now(), now() + interval '7 days')`,
    [
      randomUUID(),
      organisationId,
      createHash('sha256').update(code).digest('hex'),
      invitedBy,
    ],
  );
  return code;
}

/** The "Set up." band on the poster Giving home. */
export const setupBand = (page: Page) => page.getByTestId('giving-setup');

/** Opens a section's row (if it is closed) and returns its panel. */
export async function openRow(page: Page, name: string, id: string) {
  const row = setupBand(page).getByRole('button', { name, exact: true });
  await expect(row).toBeVisible();
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  const panel = page.locator(`#${id}-panel`);
  await expect(panel).toBeVisible();
  return panel;
}

/** No sideways scroll at the page's current width. */
export const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * No axe violations (WCAG 2.2 AA, colour contrast included) in `selector`, when
 * TIPME_UI_CHECKS=enforce.
 */
export async function accessible(page: Page, selector: string) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include(selector)
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });
}

type Theme = 'light' | 'dark';

/** The frame's theme, as its button sets it (the saved choice), without reloading the page. */
export async function setTheme(page: Page, theme: Theme) {
  await page.evaluate((value) => {
    localStorage.setItem('tm-theme', value);
    window.dispatchEvent(new StorageEvent('storage'));
  }, theme);
}

/**
 * Photos for the PR only when GIVING_POSTER_SCREENS names a folder; never a baseline, never in CI.
 * `target` shoots one region (a section's row); none shoots the whole page.
 */
async function photo(page: Page, name: string, target?: Locator) {
  const dir = process.env.GIVING_POSTER_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(() => document.fonts.ready);
  // No hover or focus ring left over from a click.
  await page.mouse.move(0, 0);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  // The frame eases its colour (scene and theme) over 0.7 s: shot once it has landed.
  await page.waitForTimeout(900);
  const options = {
    // The phone's tab bar floats over the page; the skip link can be caught mid-way.
    style: '.dps-tabbar, .skip-link { visibility: hidden; }',
    path: `${dir}/${name}-${width}.png`,
    animations: 'disabled' as const,
    caret: 'hide' as const,
  };
  if (target) await target.screenshot(options);
  else await page.screenshot({ ...options, fullPage: true });
}

/**
 * At the phone's and the desktop's width: no sideways scroll, no axe violations in `body` (UI
 * checks only), and a photo (of `target`, or the page). In `themes` (light only unless the state
 * differs in dark). Ends on the phone, light.
 */
export async function atBothWidths(
  page: Page,
  name: string,
  body: string,
  {
    target,
    themes = ['light'],
  }: { target?: Locator; themes?: readonly Theme[] } = {},
) {
  for (const theme of themes) {
    if (themes.length > 1 || theme !== 'light') await setTheme(page, theme);
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => fits(page)).toBe(true);
      if (viewport === PHONE) await accessible(page, body);
      await photo(page, themes.length > 1 ? `${name}-${theme}` : name, target);
    }
  }
  if (themes.some((theme) => theme !== 'light')) await setTheme(page, 'light');
  await page.setViewportSize(PHONE);
}
