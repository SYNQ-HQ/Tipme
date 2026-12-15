import { mkdirSync } from 'node:fs';
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { signUpRecipient } from './helpers';
import { accountOf } from './business-fixtures';
import { seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';

// Shared by the poster Giving "Set up." specs (the Giving board's G11–G14, batch B): the sections
// sit under the Giving home's "Set up." heading, one row each, opening in place. Made-up names only.

export const PHONE = { width: 390, height: 844 };
export const DESKTOP = { width: 1440, height: 900 };

/** The live-events stream answers at once (its long poll holds pages). */
export async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

export type SetupRole = 'owner' | 'hq_admin' | 'finance';

/**
 * A signed-in person with `role` at a fresh organisation named Grace Assembly. The organisation
 * reads are the real API's; each spec stands in for the money reads and writes it needs.
 */
export async function personAt(
  page: Page,
  testInfo: TestInfo,
  {
    role = 'owner',
    status = 'verified',
    plan = 'free',
    route = 'direct',
  }: {
    role?: SetupRole;
    status?: 'pending' | 'verified' | 'suspended';
    plan?: 'free' | 'pro';
    route?: 'direct' | 'collect';
  } = {},
) {
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const seeded = await seedOrganisation({
    owner: role === 'owner' ? userId : undefined,
    status,
    plan,
    route,
  });
  if (role !== 'owner')
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role)
       VALUES (gen_random_uuid(), $1, $2, $3)`,
      [seeded.organisationId, userId, role],
    );
  return { who, userId, ...seeded };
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
 * Photos for the PR only when GIVING_POSTER_SCREENS names a folder; never a baseline, never in CI.
 * `target` (the band by default) is shot alone, so the photo shows the section, not the overview.
 */
async function photo(page: Page, name: string, target?: Locator) {
  const dir = process.env.GIVING_POSTER_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  // No focus ring left over from a click (the skip link once took it).
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await (target ?? setupBand(page)).screenshot({
    // A tall element photo scrolls, so the phone's fixed tab bar lands over it, and the skip link
    // can show mid-way: both left out of the photo, never out of the page.
    style: '.dps-tabbar, .skip-link { visibility: hidden; }',
    path: `${dir}/${name}-${width}.png`,
    animations: 'disabled',
    caret: 'hide',
  });
}

/** At the phone's and the desktop's width: no sideways scroll, and a photo. */
export async function atBothWidths(page: Page, name: string, target?: Locator) {
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => fits(page)).toBe(true);
    await photo(page, name, target);
  }
  await page.setViewportSize(PHONE);
}

/**
 * Loads `path` afresh. Going to the address the page is already on (the same hash) only scrolls,
 * so the page's reads would keep the last answer; then reload instead.
 */
export async function freshLoad(page: Page, path: string) {
  const before = page.url();
  await page.goto(path);
  if (page.url() === before) await page.reload();
}
