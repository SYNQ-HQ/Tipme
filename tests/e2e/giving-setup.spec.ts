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
// here: the owner sends the organisation for verification (get-ready, 10 Dec; this lifts G-R38,
// which kept verification read only). Every read is the real API.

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

/** A document's one control: its button, named by what it does and which document it is. */
const documentButton = (scope: Locator, kind: string) =>
  scope.getByRole('button', {
    name: new RegExp(
      `^(Choose a file|Replace file) ${kind.replace(/[()]/g, '\\$&')}$`,
    ),
  });

/** Picks a file the way a person does: press the button, hand the file chooser the file. */
async function pickDocument(
  page: Page,
  scope: Locator,
  kind: string,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const chooser = page.waitForEvent('filechooser');
  await documentButton(scope, kind).click();
  await (await chooser).setFiles(file);
}

/** A 1x1 PNG. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);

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
      // The get-ready checklist: the third step is where the owner is.
      const ready = page.getByRole('region', {
        name: 'Get ready to take gifts',
      });
      await expect(ready).toBeVisible();
      const steps = ready.getByRole('listitem');
      await expect(steps).toHaveCount(6);
      for (const [at, name] of [
        'Organisation created',
        'Your categories are ready',
        'Send for verification',
        'TipMe is checking',
        'Verified',
        'Add your organisation’s bank account',
      ].entries())
        await expect(steps.nth(at)).toContainText(name);
      // The categories step keeps its name and links to the section on a line of its own.
      await expect(
        steps.nth(1).getByRole('link', { name: 'Review your categories' }),
      ).toHaveAttribute('href', '#categories');
      await expect(steps.nth(2)).toHaveAttribute('aria-current', 'step');
      // The owner's form, not yet sendable.
      const verification = section(page, 'Verification');
      await expect(
        verification.getByTestId('giving-verification'),
      ).toContainText('Not verified yet');
      for (const label of [
        'Registered name',
        'Registration number (CAC)',
        'Contact person',
      ])
        await expect(verification.getByLabel(label)).toBeVisible();
      for (const kind of [
        'Registration certificate (CAC)',
        'Proof of authority to receive funds',
      ])
        await expect(documentButton(verification, kind)).toBeVisible();
      await expect(
        verification.getByRole('button', { name: 'Send to TipMe' }),
      ).toBeDisabled();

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

      // The More menu: its items, Escape, the keyboard, and Cancel on a delete.
      const moreOffering = categories.getByRole('button', {
        name: 'More for Sunday Offering',
      });
      await moreOffering.click();
      const menu = categories.getByRole('menu', {
        name: 'More for Sunday Offering',
      });
      await expect(menu.getByRole('menuitem')).toHaveText([
        'Up',
        'Down',
        'Hide',
        'Archive',
        'Delete',
      ]);
      // Second row: it can go up.
      await expect(
        menu.getByRole('menuitem', { name: 'Up' }),
      ).not.toHaveAttribute('aria-disabled', 'true');
      expect(await fits(page)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(moreOffering).toBeFocused();
      // By keyboard: Enter opens on Up, ArrowDown reaches Down, Enter moves the row.
      await moreOffering.press('Enter');
      await page.keyboard.press('ArrowDown');
      await expect(menu.getByRole('menuitem', { name: 'Down' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(rows.nth(2).locator('strong')).toHaveText('Sunday Offering');
      // Focus is back on the row's More button once the move is done.
      await expect(moreOffering).toBeFocused();
      // Delete, then Cancel: the row stays and More has focus again.
      await categories.getByRole('button', { name: 'More for Tithe' }).click();
      await categories
        .getByRole('menu', { name: 'More for Tithe' })
        .getByRole('menuitem', { name: 'Delete' })
        .click();
      const sure = categories.getByRole('group', { name: 'Delete Tithe' });
      await expect(sure.getByRole('button', { name: 'Yes' })).toBeVisible();
      await sure.getByRole('button', { name: 'Cancel' }).click();
      await expect(sure).toHaveCount(0);
      await expect(rows.nth(0).locator('strong')).toHaveText('Tithe');
      await expect(
        categories.getByRole('button', { name: 'More for Tithe' }),
      ).toBeFocused();
      // Names get the row: overflow and readability, so this is enforced.
      const widths = await rows.evaluateAll((items) =>
        items.map((row) => {
          const who = row.querySelector('.giving-category__who');
          return (
            (who?.getBoundingClientRect().width ?? 0) /
            row.getBoundingClientRect().width
          );
        }),
      );
      for (const share of widths) expect(share).toBeGreaterThanOrEqual(0.6);

      // A 7th on Free: the API's limit words.
      const add = categories.getByRole('form', { name: 'Add a category' });
      await add.getByLabel('Name').fill('Youth Fund');
      await add.getByRole('button', { name: 'Add category' }).click();
      await expect(add.getByRole('alert')).toHaveText(
        'Free keeps up to 6 categories showing. Hide or archive one first, or upgrade to Giving Pro.',
      );
      await expect(rows).toHaveCount(6);

      // An archived row has one Delete button and no More menu. Cancel returns focus to it.
      await categories.getByRole('button', { name: 'More for Other' }).click();
      await categories
        .getByRole('menu', { name: 'More for Other' })
        .getByRole('menuitem', { name: 'Archive' })
        .click();
      await categories
        .getByRole('group', { name: 'Archive Other' })
        .getByRole('button', { name: 'Yes' })
        .click();
      const archivedDelete = categories.getByRole('button', {
        name: 'Delete Other',
      });
      await expect(archivedDelete).toBeVisible();
      // The row moved under Archived: focus went with it, onto its Delete button.
      await expect(archivedDelete).toBeFocused();
      await expect(
        categories.getByRole('button', { name: 'More for Other' }),
      ).toHaveCount(0);
      await archivedDelete.click();
      const sureOther = categories.getByRole('group', { name: 'Delete Other' });
      await sureOther.getByRole('button', { name: 'Cancel' }).click();
      await expect(sureOther).toHaveCount(0);
      await expect(archivedDelete).toBeFocused();

      // Codes wait for verification, and link to where the owner is.
      await expect(section(page, 'Codes')).toContainText(
        'Your codes can be printed once TipMe has verified Grace Assembly',
      );
      await expect(
        section(page, 'Codes').getByRole('link', {
          name: 'Send for verification',
        }),
      ).toHaveAttribute('href', '#verification');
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

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`verification at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('the owner sends for verification, with a wrong file refused first', async ({
      page,
    }, testInfo) => {
      const who = await signUpRecipient(page, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const { organisationId } = await seedOrganisation({
        owner: userId,
        status: 'pending',
      });
      await page.goto(`/dashboard/giving?org=${organisationId}`);
      const verification = section(page, 'Verification');
      await verification
        .getByLabel('Registered name', { exact: true })
        .fill('Grace Assembly Incorporated Trustees');
      await verification
        .getByLabel('Registration number (CAC)', { exact: true })
        .fill('RC 123456');
      await verification
        .getByLabel('Contact person', { exact: true })
        .fill('Church Office');
      const send = verification.getByRole('button', { name: 'Send to TipMe' });
      // A file that says it is a PDF and is not is refused before it leaves the browser: the
      // refusal is the first error here, nothing is sent, and no preview is made of it.
      let certificateUploads = 0;
      await page.route(
        '**/verification/documents?kind=registration_certificate',
        async (route) => {
          certificateUploads += 1;
          await route.continue();
        },
      );
      await pickDocument(page, verification, 'Registration certificate (CAC)', {
        name: 'fake.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('<html>not a pdf</html>'),
      });
      await expect(
        verification.getByText('Choose a PDF, PNG or JPEG file.'),
      ).toBeVisible();
      expect(certificateUploads).toBe(0);
      await expect(verification.locator('img, iframe')).toHaveCount(0);
      await expect(send).toBeDisabled();
      // So is a file of the wrong type.
      await pickDocument(page, verification, 'Registration certificate (CAC)', {
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('not a certificate'),
      });
      await expect(
        verification.getByText('Choose a PDF, PNG or JPEG file.'),
      ).toBeVisible();
      expect(certificateUploads).toBe(0);
      await page.unroute(
        '**/verification/documents?kind=registration_certificate',
      );

      // A picture shows as soon as it is picked, while its upload is held.
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        '**/verification/documents?kind=proof_of_authority',
        async (route) => {
          await held;
          await route.continue();
        },
      );
      await pickDocument(
        page,
        verification,
        'Proof of authority to receive funds',
        {
          name: 'proof.png',
          mimeType: 'image/png',
          buffer: PIXEL,
        },
      );
      await expect(
        verification.getByRole('img', {
          name: 'Proof of authority to receive funds, preview',
        }),
      ).toBeVisible();
      await expect(verification.getByText('proof.png · 1 KB')).toBeVisible();
      await screen(page, 'giving-setup-previews');
      release();
      await expect(
        verification.getByRole('button', {
          name: 'Replace file Proof of authority to receive funds',
        }),
      ).toBeVisible();
      await page.unroute('**/verification/documents?kind=proof_of_authority');

      await pickDocument(page, verification, 'Registration certificate (CAC)', {
        name: 'document.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
      });
      await expect(
        verification.getByRole('button', {
          name: 'Replace file Registration certificate (CAC)',
        }),
      ).toBeVisible();

      // Saved first: a reload keeps what was saved, not what was only typed.
      await verification.getByRole('button', { name: 'Save details' }).click();
      await expect(verification.getByText('Saved.')).toBeVisible();

      // After a reload the saved picture is fetched again from the owner's route, with no file name.
      await page.reload();
      const proof = verification.getByRole('img', {
        name: 'Proof of authority to receive funds, preview',
      });
      await expect(proof).toBeVisible();
      await expect(
        verification.getByText(
          /^Proof of authority to receive funds · 1 KB · added /,
        ),
      ).toBeVisible();
      await expect(send).toBeEnabled();
      // Send saves what is typed first: no "Save details" needed.
      await send.click();

      await expect(verification).toContainText('TipMe is checking');
      await expect(verification.getByRole('textbox')).toHaveCount(0);
      // What was sent shows as previews, and cannot be replaced now.
      await expect(
        verification.getByRole('img', {
          name: 'Proof of authority to receive funds, preview',
        }),
      ).toBeVisible();
      await expect(
        verification.getByRole('button', { name: /^Replace file/ }),
      ).toHaveCount(0);
      // The form is gone: focus lands on where the organisation now stands, so it is heard.
      await expect(
        verification.getByTestId('giving-verification'),
      ).toBeFocused();
      // Both previews are in (each has its Open full size link) before the review screenshot.
      await expect(
        verification.getByRole('link', { name: /^Open full size: / }),
      ).toHaveCount(2);
      await screen(page, 'giving-setup-sent');
      const ready = page.getByRole('region', {
        name: 'Get ready to take gifts',
      });
      await expect(
        ready.getByRole('listitem').filter({ hasText: 'TipMe is checking' }),
      ).toHaveAttribute('aria-current', 'step');
      await expect(
        section(page, 'Codes').getByRole('link', { name: 'TipMe is checking' }),
      ).toBeVisible();
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);

      const rows = await sql<{ state: string; registered_name: string }>(
        `SELECT state, registered_name FROM giving_verifications WHERE organisation_id = $1`,
        [organisationId],
      );
      expect(rows).toEqual([
        {
          state: 'submitted',
          registered_name: 'Grace Assembly Incorporated Trustees',
        },
      ]);
    });

    test('an upload that fails takes its preview away and says why', async ({
      page,
    }, testInfo) => {
      const who = await signUpRecipient(page, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const { organisationId } = await seedOrganisation({
        owner: userId,
        status: 'pending',
      });
      await page.goto(`/dashboard/giving?org=${organisationId}`);
      const verification = section(page, 'Verification');
      const kind = 'Registration certificate (CAC)';
      await pickDocument(page, verification, kind, {
        name: 'first.png',
        mimeType: 'image/png',
        buffer: PIXEL,
      });
      const first = verification.getByText('first.png · 1 KB');
      await expect(first).toBeVisible();

      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        '**/verification/documents?kind=registration_certificate',
        async (route) => {
          await held;
          await route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: '{"error":{"code":"GIVING_DOCUMENT_LIMIT"}}',
          });
        },
      );
      await pickDocument(page, verification, kind, {
        name: 'second.png',
        mimeType: 'image/png',
        buffer: PIXEL,
      });
      await expect(verification.getByText('second.png · 1 KB')).toBeVisible();
      release();
      await expect(verification.getByText('second.png · 1 KB')).toHaveCount(0);
      // The upload's refusal is told in the form's own line; the earlier document is back.
      await expect(
        verification.getByText('That didn’t save. Try again in a moment.'),
      ).toBeVisible();
      await expect(first).toBeVisible();
      await expect(
        verification.getByRole('img', { name: `${kind}, preview` }),
      ).toBeVisible();
    });

    test('more needed: TipMe’s note comes first and the form opens again', async ({
      page,
    }, testInfo) => {
      const who = await signUpRecipient(page, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const { organisationId } = await seedOrganisation({
        owner: userId,
        status: 'pending',
      });
      const [seeded] = await sql<{ id: string }>(
        `INSERT INTO giving_verifications (id, organisation_id, state, registered_name, contact_person,
           submitted_by, submitted_at, decided_by, decided_at, staff_note)
         VALUES (gen_random_uuid(), $1, 'more_needed', 'Grace Assembly Incorporated Trustees',
           'Church Office', $2, now(), $2, now(), 'Please send a clearer certificate.')
         RETURNING id`,
        [organisationId, userId],
      );
      for (const kind of ['registration_certificate', 'proof_of_authority'])
        await sql(
          `INSERT INTO giving_documents (id, verification_id, kind, content_type, size_bytes, bytes, uploaded_by)
           VALUES (gen_random_uuid(), $1, $2, 'application/pdf', 9, decode('255044462d312e340a', 'hex'), $3)`,
          [seeded!.id, kind, userId],
        );
      await page.goto(`/dashboard/giving?org=${organisationId}#verification`);
      const verification = section(page, 'Verification');
      const note = verification.getByText('Please send a clearer certificate.');
      await expect(note).toBeVisible();
      const field = verification.getByLabel('Registered name', {
        exact: true,
      });
      await expect(field).toBeVisible();
      // The note sits above the form.
      const noteBox = await note.boundingBox();
      const fieldBox = await field.boundingBox();
      expect(noteBox!.y).toBeLessThan(fieldBox!.y);
      await expect(
        verification.getByRole('button', { name: 'Send to TipMe' }),
      ).toBeEnabled();
      // The link from a wait line lands on the section: its top is at the top of the window.
      await expect
        .poll(async () => (await verification.boundingBox())?.y ?? Infinity)
        .toBeLessThan(160);
    });
  });
}

test('an HQ admin and a suspended organisation see no checklist', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const { organisationId } = await seedOrganisation({ status: 'pending' });
  await sql(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES (gen_random_uuid(), $1, $2, 'hq_admin')`,
    [organisationId, userId],
  );
  await page.goto(`/dashboard/giving?org=${organisationId}`);
  const verification = section(page, 'Verification');
  await expect(verification).toContainText(
    'Your organisation’s owner sends it for verification.',
  );
  await expect(
    page.getByRole('region', { name: 'Get ready to take gifts' }),
  ).toHaveCount(0);
  await expect(verification.getByLabel('Registered name')).toHaveCount(0);
  await expect(section(page, 'Codes').getByRole('link')).toHaveCount(0);

  const suspended = await seedOrganisation({
    owner: userId,
    status: 'suspended',
  });
  await page.goto(`/dashboard/giving?org=${suspended.organisationId}`);
  await expect(section(page, 'Verification')).toContainText('Paused by TipMe');
  await expect(
    page.getByRole('region', { name: 'Get ready to take gifts' }),
  ).toHaveCount(0);
});

test('Finance sees the setup note and only the bank, read-only; the account menu lists the organisation', async ({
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
  // Task 11: Finance sees the money views, and no setup section: only the link to Settlement
  // (slice 3b) and the organisation's bank, which Finance may read (slice 3a, spec §8) and never
  // change.
  await expect(
    page.getByRole('region', { name: 'Giving', exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('section.giving-section:not(#overview)'),
  ).toHaveCount(2);
  await expect(page.locator('section.giving-section#settlement')).toBeVisible();
  const bankSection = page.locator('section.giving-section#bank');
  await expect(bankSection.getByTestId('giving-bank')).toBeVisible();
  await expect(
    bankSection.getByText('Only the owner can add or change the bank account.'),
  ).toBeVisible();
  await expect(bankSection.locator('form')).toHaveCount(0);
  await expect(bankSection.getByRole('button')).toHaveCount(0);
  await page.getByRole('button', { name: /^Account:/ }).click();
  await expect(
    page
      .getByRole('menu', { name: 'Switch account' })
      .getByRole('group', { name: 'Organisations' })
      .getByRole('menuitem', { name: /Grace Assembly/ }),
  ).toBeVisible();
});
