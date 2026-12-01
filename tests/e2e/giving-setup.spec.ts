import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { accountOf } from './business-fixtures';
import { seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';
import { WEB_ORIGIN } from './stack';

// TipMe Giving, Task 10 (spec §6.2–§6.4, §9a): the organisation's setup screens in the dashboard.
// The e2e stack runs with the `giving` switch on (playwright.config.ts). Verification is read only
// here (ruling G-R38): no document upload or submission. Every read is the real API.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

type Decode = (
  data: Uint8ClampedArray,
  w: number,
  h: number,
) => { data: string } | null;
const jsQR = createRequire(resolve('apps/web/package.json'))('jsqr') as Decode;
const sharp = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
) => {
  ensureAlpha(): {
    raw(): {
      toBuffer(o: { resolveWithObject: true }): Promise<{
        data: Buffer;
        info: { width: number; height: number };
      }>;
    };
  };
};

/** What a scanner reads from a PNG. */
async function decodePng(png: Buffer): Promise<string | undefined> {
  const { data, info } = await sharp(png)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
}

/** What a scanner reads from a drawn canvas. */
async function scan(canvas: Locator): Promise<string | undefined> {
  const png = await canvas.evaluate((element) => {
    const target = element as HTMLCanvasElement;
    return target.width === 0 ? null : target.toDataURL('image/png');
  });
  if (!png) return undefined;
  return decodePng(
    Buffer.from(png.replace(/^data:image\/png;base64,/, ''), 'base64'),
  );
}

/**
 * Review screenshots (VISUAL-QUALITY-GATE.md): only when GIVING_SCREENS names a folder. Never a
 * baseline, and never run in CI. `target` shoots one section; without it, the whole page.
 */
async function screen(page: Page, name: string, target?: Locator) {
  const dir = process.env.GIVING_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  const options = {
    path: `${dir}/${name}-${width}.png`,
    animations: 'disabled' as const,
    caret: 'hide' as const,
  };
  if (target) await target.screenshot(options);
  else await page.screenshot({ ...options, fullPage: true });
}

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

const section = (page: Page, name: string) =>
  page.getByRole('region', { name, exact: true });

const unique = () => Math.random().toString(36).slice(2, 8);

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('register a church, see its six categories, rename one, and read the Free limit on a 7th', async ({
      page,
    }, testInfo) => {
      await signUpRecipient(page, testInfo, { live: false });
      await page.goto('/dashboard/giving/register');
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: 'Register an organisation',
        }),
      ).toBeVisible();
      const slug = `grace-${unique()}`;
      await page.getByLabel('Organisation name').fill('Grace Assembly');
      // Suggested from the name; a unique one here, as other runs share the database.
      await expect(page.getByLabel('Address on TipMe')).toHaveValue(
        'grace-assembly',
      );
      await page.getByLabel('Address on TipMe').fill(slug);
      await page.getByLabel('Type of organisation').selectOption('church');
      await page.getByLabel('Contact name').fill('Church Office');
      await page.getByLabel('Contact email').fill('office@example.com');
      await expectAccessible(page);
      await screen(page, 'register');
      await page.getByRole('button', { name: 'Register organisation' }).click();

      await expect(page).toHaveURL(/\/dashboard\/giving\?org=[0-9a-f-]{36}$/);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Grace Assembly' }),
      ).toBeVisible();
      await expect(page.getByTestId('giving-status')).toHaveText(
        'Not verified yet · Owner · Giving Free',
      );
      // Where verification stands, read only: no upload, no submission (G-R38).
      const verification = section(page, 'Verification');
      await expect(
        verification.getByTestId('giving-verification'),
      ).toContainText('Not verified yet');
      await expect(verification.getByRole('button')).toHaveCount(0);
      await expect(
        page.locator('input[type="file"][accept*="pdf"]'),
      ).toHaveCount(0);

      const categories = section(page, 'Categories');
      const rows = categories.getByTestId('giving-category');
      await expect(rows).toHaveCount(6);
      await expect(rows.locator('strong')).toHaveText([
        'Tithe',
        'Offering',
        'Thanksgiving',
        'Building Project',
        'Welfare',
        'Other',
      ]);
      await expect(categories.getByTestId('giving-category-count')).toHaveText(
        '6 of 6 showing on Free.',
      );

      // Rename one.
      await categories.getByRole('button', { name: 'Edit Offering' }).click();
      const edit = categories.getByRole('form', { name: 'Edit Offering' });
      await edit.getByLabel('Name').fill('Sunday Offering');
      await edit.getByRole('button', { name: 'Save category' }).click();
      await expect(rows.nth(1).locator('strong')).toHaveText('Sunday Offering');

      // A 7th on Free: the API's limit words.
      const add = categories.getByRole('form', { name: 'Add a category' });
      await add.getByLabel('Name').fill('Youth Fund');
      await add.getByRole('button', { name: 'Add category' }).click();
      await expect(add.getByRole('alert')).toHaveText(
        'Free keeps up to 6 categories showing. Hide or archive one first, or upgrade to Giving Pro.',
      );
      await expect(rows).toHaveCount(6);

      // Codes wait for verification.
      await expect(section(page, 'Codes')).toContainText(
        'Your codes can be printed once TipMe has verified Grace Assembly',
      );
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      for (const name of [
        'Verification',
        'Profile',
        'Categories',
        'Branches',
        'Admins',
        'Codes',
        'Look',
        'Giving page settings',
      ])
        await screen(
          page,
          `pending-${name.toLowerCase().replace(/\s+/g, '-')}`,
          section(page, name),
        );
      await screen(page, 'pending-page');
    });

    test('a verified organisation: download the organisation’s code as a PNG, and print every code', async ({
      page,
    }, testInfo) => {
      const who = await signUpRecipient(page, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const { organisationId, slug } = await seedOrganisation({
        owner: userId,
      });
      await page.goto(`/dashboard/giving?org=${organisationId}`);
      await expect(page.getByTestId('giving-status')).toHaveText(
        'Verified · Owner · Giving Free',
      );
      const codes = section(page, 'Codes');
      // 1 for the organisation and 1 per category: no branches on Free.
      await expect(codes.getByTestId('giving-code')).toHaveCount(7);
      const preview = codes.getByRole('img', {
        name: /^Code for Grace Assembly/,
      });
      await expect
        .poll(() => scan(preview))
        .toBe(`${WEB_ORIGIN}/give/${slug}?src=qr`);
      await expectAccessible(page);
      await screen(page, 'verified-codes', codes);

      const download = page.waitForEvent('download');
      await codes
        .getByRole('button', { name: 'Download Grace Assembly code' })
        .click();
      const file = await download;
      expect(file.suggestedFilename()).toBe(`tipme-give-${slug}.png`);
      const png = readFileSync(await file.path());
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      expect(await decodePng(png)).toBe(`${WEB_ORIGIN}/give/${slug}?src=qr`);

      await codes.getByRole('link', { name: 'Print every code' }).click();
      await expect(page).toHaveURL(/\/dashboard\/giving\/codes\/print\?/);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Print your codes' }),
      ).toBeVisible();
      const sheets = page.getByRole('img', {
        name: /^Code for Grace Assembly · /,
      });
      await expect(sheets).toHaveCount(7);
      await expect
        .poll(() => scan(sheets.nth(1)))
        .toBe(`${WEB_ORIGIN}/give/${slug}/tithe?src=qr`);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'print');
    });

    test('a Pro organisation with a branch: branches, admins and the look, previewed as the giving page', async ({
      page,
    }, testInfo) => {
      const who = await signUpRecipient(page, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const { organisationId } = await seedOrganisation({
        owner: userId,
        plan: 'pro',
        branchesOn: true,
        branches: [{ slug: 'ikeja', name: 'Ikeja', city: 'Lagos' }],
      });
      await page.goto(`/dashboard/giving?org=${organisationId}`);
      const branches = section(page, 'Branches');
      await expect(branches.getByTestId('giving-branch')).toHaveText(/Ikeja/);
      await expect(
        branches.getByRole('button', { name: 'Turn branches off' }),
      ).toBeVisible();
      // 1 + 6, then the branch and its 6.
      await expect(
        section(page, 'Codes').getByTestId('giving-code'),
      ).toHaveCount(14);
      const admins = section(page, 'Admins');
      await expect(admins.getByTestId('giving-admin')).toHaveCount(1);
      await expect(admins.getByTestId('giving-admin')).toContainText('Owner');
      await admins.getByLabel('Role').selectOption('finance');
      await admins.getByRole('radio', { name: 'By link' }).check();
      await admins
        .getByRole('button', { name: 'Make invitation link' })
        .click();
      await expect(
        admins.getByTestId('giving-invitation-link').getByRole('textbox'),
      ).toHaveValue(/\/dashboard\/giving#join=[A-Z2-7]{16}$/);

      const look = section(page, 'Look');
      const preview = look.getByTestId('giving-look-preview');
      await expect(preview).toHaveAttribute('data-look', 'classic');
      await look.getByRole('radio', { name: /^Journal/ }).check();
      await expect(preview).toHaveAttribute('data-look', 'journal');
      // The giving page itself: its header and its first question.
      await expect(preview.locator('.giving-header__name')).toHaveText(
        'Grace Assembly',
      );
      await expect(preview.locator('.give-panel__title')).toHaveText(
        'Which branch are you giving to?',
      );
      await look.getByRole('button', { name: 'Save look' }).click();
      await expect(look.getByRole('status')).toHaveText('Saved.');
      const [row] = await sql<{ studio_style: string }>(
        `SELECT studio_style FROM giving_organisations WHERE id = $1`,
        [organisationId],
      );
      expect(row?.studio_style).toBe('journal');
      // The preview never restyles the dashboard around it (the logo-only header is the page's).
      await expect(
        page.getByRole('navigation', { name: 'Dashboard' }),
      ).toBeVisible();
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      for (const name of ['Branches', 'Admins', 'Look'])
        await screen(page, `pro-${name.toLowerCase()}`, section(page, name));
    });
  });
}

test('Finance sees no setup sections; the account menu lists the organisation', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const { organisationId } = await seedOrganisation({ plan: 'pro' });
  await sql(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES (gen_random_uuid(), $1, $2, 'finance')`,
    [organisationId, userId],
  );
  await page.goto(`/dashboard/giving?org=${organisationId}`);
  await expect(page.getByTestId('giving-status')).toHaveText(
    'Verified · Finance · Giving Pro',
  );
  await expect(
    page.getByText('Setup is for the organisation’s owner and admins.', {
      exact: false,
    }),
  ).toBeVisible();
  // Task 11: Finance sees the money views, and no setup section.
  await expect(
    page.getByRole('region', { name: 'Giving', exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('section.giving-section:not(#overview)'),
  ).toHaveCount(0);
  await page.getByRole('button', { name: /^Account:/ }).click();
  await expect(
    page
      .getByRole('menu', { name: 'Switch account' })
      .getByRole('group', { name: 'Organisations' })
      .getByRole('menuitem', { name: /Grace Assembly/ }),
  ).toBeVisible();
});
