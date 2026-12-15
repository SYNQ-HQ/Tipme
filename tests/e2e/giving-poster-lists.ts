import { randomUUID } from 'node:crypto';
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
import { seedOrganisation, type SeedCategory } from './giving-fixtures';
import { sql } from './ops-helpers';

// Shared by the poster Giving "Set up." specs for the Giving board's G15–G18 (batch C: Profile,
// Categories, Branches, Admins): each section is a row under the Giving home's "Set up." heading,
// opening in place on the base scene. Made-up names only; every read and write is the real API's
// (Giving setup only: no payment request is made).

export const PHONE = { width: 390, height: 844 };
export const DESKTOP = { width: 1440, height: 900 };

/** The live-events stream answers at once (its long poll holds pages). */
export async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

export type ListRole = 'owner' | 'hq_admin' | 'branch_admin';

/**
 * A signed-in person with `role` at a fresh organisation named Grace Assembly (a branch admin at
 * its first branch), on the organisation's Giving page.
 */
export async function personAt(
  page: Page,
  testInfo: TestInfo,
  {
    role = 'owner',
    status = 'verified',
    plan = 'free',
    branchesOn = false,
    branches = [],
    categories,
  }: {
    role?: ListRole;
    status?: 'pending' | 'verified';
    plan?: 'free' | 'pro';
    branchesOn?: boolean;
    branches?: {
      slug: string;
      name: string;
      city?: string;
      closed?: boolean;
    }[];
    categories?: readonly SeedCategory[];
  } = {},
) {
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const seeded = await seedOrganisation({
    owner: role === 'owner' ? userId : undefined,
    status,
    plan,
    branchesOn,
    branches,
    ...(categories ? { categories } : {}),
  });
  if (role !== 'owner') {
    const branchId =
      role === 'branch_admin' ? Object.values(seeded.branches)[0] : null;
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
      [seeded.organisationId, userId, role, branchId],
    );
  }
  await page.goto(`/dashboard/giving?org=${seeded.organisationId}`);
  return { who, userId, ...seeded };
}

/**
 * Another person on the organisation, with a page name (the name Admins shows) and an email (which
 * Admins must never show). Returns their email.
 */
export async function seedPerson(
  organisationId: string,
  {
    name,
    role,
    branchId = null,
    paused = false,
  }: {
    name: string;
    role: 'hq_admin' | 'branch_admin' | 'finance' | 'viewer';
    branchId?: string | null;
    paused?: boolean;
  },
) {
  const token = randomUUID().slice(0, 8);
  const email = `person.${token}@example.com`;
  const [user] = await sql<{ id: string }>(
    `INSERT INTO users (id, email) VALUES (gen_random_uuid(), $1) RETURNING id`,
    [email],
  );
  await sql(
    `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state, plan)
     VALUES (gen_random_uuid(), $1, $2, $2, $3, 'not_live', 'free')`,
    [user!.id, `p${token}`, name],
  );
  await sql(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id, lapse_suspended_at)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, CASE WHEN $5 THEN now() END)`,
    [organisationId, user!.id, role, branchId, paused],
  );
  return email;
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
 * No axe violations (WCAG 2.2 AA, colour contrast included) in the section's own poster body, when
 * TIPME_UI_CHECKS=enforce.
 */
export async function bodyAccessible(page: Page, selector: string) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include(selector)
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });
}

/**
 * Photos for the PR only when GIVING_POSTER_SCREENS names a folder; never a baseline, never in CI.
 * The section's row is shot alone (its heading and its open panel).
 */
async function photo(page: Page, name: string, target: Locator) {
  const dir = process.env.GIVING_POSTER_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(() => document.fonts.ready);
  // No hover or focus ring left over from a click, unless the state is about focus.
  await page.mouse.move(0, 0);
  await target.screenshot({
    // The phone's tab bar floats over the page: left out of the section's photo.
    style: '.dps-tabbar, .skip-link { visibility: hidden; }',
    path: `${dir}/${name}-${width}.png`,
    animations: 'disabled',
    caret: 'hide',
  });
}

/**
 * At the phone's and the desktop's width: no sideways scroll, no axe violations in the body (UI
 * checks only), and a photo of the section's row. Ends on the phone.
 */
export async function atBothWidths(
  page: Page,
  name: string,
  id: string,
  body: string,
) {
  const row = page.locator(`section#${id}`);
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => fits(page)).toBe(true);
    if (viewport === PHONE) await bodyAccessible(page, body);
    await photo(page, name, row);
  }
  await page.setViewportSize(PHONE);
}
