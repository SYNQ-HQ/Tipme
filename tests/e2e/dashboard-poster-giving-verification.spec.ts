import { expect, test, type Locator, type Page } from '@playwright/test';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';
import {
  atBothWidths,
  DESKTOP,
  openRow,
  personAt,
  PHONE,
  setupBand,
} from './giving-poster-setup';

// The poster Get ready and Verification behind the dashboard_poster switch (the Giving board's G11,
// approved 15 Dec 2026): under the Giving home's "Set up." heading, on the calm base scene, the
// owner's six-step checklist with lamps and the Verification row. Every read, role check, file
// check, save and send is today's (getReadyState, useOwnerVerification, useVerificationForm, on our
// own API: nothing here moves money). Behaviour only: how it looks is checked by eye on the PR's
// photos (GIVING_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes the dashboard for every account on the lane. Serial: switch off first.
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: PHONE });

/** A 1x1 PNG. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);

const pick = async (
  page: Page,
  scope: Locator,
  kind: string,
  file: { name: string; mimeType: string; buffer: Buffer },
) => {
  const chooser = page.waitForEvent('filechooser');
  await scope
    .getByRole('button', {
      name: new RegExp(
        `^(Choose a file|Replace file) ${kind.replace(/[()]/g, '\\$&')}$`,
      ),
    })
    .click();
  await (await chooser).setFiles(file);
};

const readyCard = (page: Page) =>
  setupBand(page).getByRole('region', { name: 'Get ready to take gifts' });

/** A checked bank on file: the money read stands in (the checklist is done once it is checked). */
async function checkedBank(page: Page) {
  await page.route('**/settlement/bank', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            data: {
              bankName: 'Example Bank',
              last4: '1234',
              nameCheck: 'matched',
              heldUntil: null,
              settingUp: false,
            },
          },
        })
      : route.abort(),
  );
}

test("@alone with the switch off, Get ready and Verification are today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { organisationId } = await personAt(page, testInfo, {
    status: 'pending',
  });
  await page.goto(`/dashboard/giving?org=${organisationId}`);
  const verification = page.getByRole('region', {
    name: 'Verification',
    exact: true,
  });
  await expect(verification).toHaveClass(/giving-section/);
  await expect(
    verification.getByLabel('Registered name', { exact: true }),
  ).toHaveClass(/tm-input/);
  await expect(
    page.getByRole('region', { name: 'Get ready to take gifts' }),
  ).toHaveClass(/giving-ready/);
  await expect(page.locator('.dpg')).toHaveCount(0);
  await expect(page.locator('.dpgu')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone owner, not sent: the checklist, a refused file, then sent and checking', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo, {
      status: 'pending',
    });
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    // G11.1: Get ready sits on the base scene under "Set up.", six steps with lamps.
    const ready = readyCard(page);
    await expect(ready).toBeVisible();
    await expect(ready).toContainText(
      'Grace Assembly takes gifts once TipMe has verified it. Here is where you are.',
    );
    const steps = ready.getByRole('listitem');
    await expect(steps).toHaveCount(6);
    await expect(steps.nth(0)).toHaveAttribute('data-state', 'done');
    await expect(steps.nth(0)).toContainText('Done');
    await expect(steps.nth(2)).toHaveAttribute('aria-current', 'step');
    await expect(steps.nth(2)).toContainText(
      'Add your details and documents below, then send them to TipMe.',
    );
    await expect(steps.nth(5)).toHaveAttribute('data-state', 'waiting');
    await expect(
      ready.getByRole('link', { name: 'Review your categories' }),
    ).toHaveAttribute('href', '#categories');
    // The step's link opens the Verification row in place.
    await ready.getByRole('link', { name: 'Send for verification' }).click();
    const row = setupBand(page).getByRole('button', { name: 'Verification' });
    await expect(row).toHaveAttribute('aria-expanded', 'true');
    const panel = page.locator('#verification-panel');
    await expect(panel).toContainText('Not verified yet');
    await expect(
      panel.getByRole('button', { name: 'Send to TipMe' }),
    ).toBeDisabled();
    await expect(panel).toContainText(
      'Still needed: Registered name, Contact person, Registration certificate (CAC), Proof of authority to receive funds.',
    );
    await atBothWidths(page, 'g11-1-draft');

    await panel
      .getByLabel('Registered name', { exact: true })
      .fill('Grace Assembly Incorporated Trustees');
    await panel
      .getByLabel('Registration number (CAC)', { exact: true })
      .fill('RC 123456');
    await panel
      .getByLabel('Contact person', { exact: true })
      .fill('Church Office');

    // G11.3: today's file checks, before anything leaves the browser.
    let uploads = 0;
    await page.route('**/verification/documents?kind=*', async (route) => {
      uploads += 1;
      await route.continue();
    });
    await pick(page, panel, 'Registration certificate (CAC)', {
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not a certificate'),
    });
    await expect(
      panel.getByRole('alert').filter({ hasText: 'Choose a PDF' }),
    ).toHaveText('Choose a PDF, PNG or JPEG file.');
    await pick(page, panel, 'Registration certificate (CAC)', {
      name: 'big.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.concat([
        Buffer.from('%PDF-1.4\n'),
        Buffer.alloc(5 * 1024 * 1024 + 1, 32),
      ]),
    });
    await expect(
      panel.getByRole('alert').filter({ hasText: '5 MB' }),
    ).toHaveText('Each file can be 5 MB at most.');
    expect(uploads).toBe(0);
    await atBothWidths(page, 'g11-3-fileerr');

    // Real files go up to our own API, as today.
    await pick(page, panel, 'Registration certificate (CAC)', {
      name: 'certificate.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
    });
    await expect(
      panel.getByRole('button', {
        name: 'Replace file Registration certificate (CAC)',
      }),
    ).toBeVisible();
    await pick(page, panel, 'Proof of authority to receive funds', {
      name: 'proof.png',
      mimeType: 'image/png',
      buffer: PIXEL,
    });
    await expect(
      panel.getByRole('button', {
        name: 'Replace file Proof of authority to receive funds',
      }),
    ).toBeVisible();
    expect(uploads).toBe(2);
    await panel.getByRole('button', { name: 'Save details' }).click();
    await expect(panel.getByRole('status')).toContainText('Saved.');

    // G11.4: Send moves focus to where the organisation now stands.
    await panel.getByRole('button', { name: 'Send to TipMe' }).click();
    const standing = panel.getByTestId('giving-verification');
    await expect(standing).toContainText('TipMe is checking');
    await expect(standing).toBeFocused();
    await expect(panel.getByRole('textbox')).toHaveCount(0);
    await expect(panel).toContainText('Grace Assembly Incorporated Trustees');
    await expect(
      panel.getByRole('link', { name: /^Open full size: / }),
    ).toHaveCount(2);
    await expect(
      readyCard(page)
        .getByRole('listitem')
        .filter({ hasText: 'TipMe is checking' }),
    ).toHaveAttribute('aria-current', 'step');
    await atBothWidths(page, 'g11-4-sent');
    const rows = await sql<{ state: string }>(
      `SELECT state FROM giving_verifications WHERE organisation_id = $1`,
      [organisationId],
    );
    expect(rows).toEqual([{ state: 'submitted' }]);
  });

  test('@alone more needed: TipMe’s note on a slip above the form', async ({
    page,
  }, testInfo) => {
    const { organisationId, userId } = await personAt(page, testInfo, {
      status: 'pending',
    });
    await sql(
      `INSERT INTO giving_verifications (id, organisation_id, state, registered_name, contact_person,
         submitted_by, submitted_at, decided_by, decided_at, staff_note)
       VALUES (gen_random_uuid(), $1, 'more_needed', 'Grace Assembly Incorporated Trustees',
         'Church Office', $2, now(), $2, now(), 'Please send a clearer certificate.')`,
      [organisationId, userId],
    );
    await page.goto(`/dashboard/giving?org=${organisationId}#verification`);
    const panel = await openRow(page, 'Verification', 'verification');
    const slip = panel.getByTestId('giving-verification-more');
    await expect(slip).toContainText('TipMe needs a little more');
    await expect(slip).toContainText(
      'Add what TipMe asks for, then send your details again. “Please send a clearer certificate.”',
    );
    const field = panel.getByLabel('Registered name', { exact: true });
    await expect(field).toHaveValue('Grace Assembly Incorporated Trustees');
    expect((await slip.boundingBox())!.y).toBeLessThan(
      (await field.boundingBox())!.y,
    );
    await expect(readyCard(page).getByRole('listitem').nth(2)).toContainText(
      'TipMe needs a little more. Read its note below and send again.',
    );
    await atBothWidths(page, 'g11-2-more');
  });

  test('@alone verified, bank next: the last step is the bank, and opens its row', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo);
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    const ready = readyCard(page);
    await expect(ready.getByRole('listitem').nth(5)).toHaveAttribute(
      'aria-current',
      'step',
    );
    await expect(ready.getByRole('listitem').nth(4)).toHaveAttribute(
      'data-state',
      'done',
    );
    const panel = await openRow(page, 'Verification', 'verification');
    await expect(panel).toContainText(
      'Verified TipMe has verified Grace Assembly. Its giving page shows the Verified badge.',
    );
    await expect(
      panel.getByRole('link', { name: 'View giving page' }),
    ).toHaveAttribute('target', '_blank');
    await atBothWidths(page, 'g11-5-bank');
    await ready
      .getByRole('link', { name: 'Add your organisation’s bank account' })
      .click();
    await expect(
      setupBand(page).getByRole('button', {
        name: 'Your organisation’s bank',
      }),
    ).toHaveAttribute('aria-expanded', 'true');
  });

  test('@alone verified with a checked bank: no checklist, the Verified card', async ({
    page,
  }, testInfo) => {
    await checkedBank(page);
    const { organisationId } = await personAt(page, testInfo);
    await page.goto(`/dashboard/giving?org=${organisationId}#verification`);
    const panel = await openRow(page, 'Verification', 'verification');
    await expect(panel).toContainText(
      'Your giving page takes gifts. Print your codes so givers can find it.',
    );
    await expect(
      panel.getByRole('link', { name: 'Go to your codes' }),
    ).toHaveAttribute('href', '#codes');
    await expect(readyCard(page)).toHaveCount(0);
    await atBothWidths(page, 'g11-6-verified');
  });

  test('@alone an HQ admin before verification: no checklist, no form', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo, {
      role: 'hq_admin',
      status: 'pending',
    });
    await page.goto(`/dashboard/giving?org=${organisationId}#verification`);
    const panel = await openRow(page, 'Verification', 'verification');
    await expect(panel).toContainText('Not verified yet');
    await expect(panel).toContainText(
      'Your organisation’s owner sends it for verification.',
    );
    await expect(panel.getByRole('textbox')).toHaveCount(0);
    await expect(readyCard(page)).toHaveCount(0);
    await atBothWidths(page, 'g11-7-hq');
  });

  test('@alone paused by TipMe: the slip, no checklist', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo, {
      status: 'suspended',
    });
    await page.goto(`/dashboard/giving?org=${organisationId}#verification`);
    const panel = await openRow(page, 'Verification', 'verification');
    await expect(panel).toContainText('Paused by TipMe');
    await expect(panel).toContainText(
      'Grace Assembly can’t take gifts while TipMe has paused it. Contact TipMe.',
    );
    await expect(readyCard(page)).toHaveCount(0);
    await page.setViewportSize(DESKTOP);
    await atBothWidths(page, 'g11-8-suspended');
  });
});
