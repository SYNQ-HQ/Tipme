import { randomInt, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';
import { expectAccessible, tabKey } from './helpers';
import { seedGift, seedOrganisation, seedOwner } from './giving-fixtures';
import {
  codeFor,
  codeWentStale,
  enrolOwner,
  noOtherStaff,
  openOpsLink,
  sql,
} from './ops-helpers';

// TipMe Giving, Task 16 (spec §6.7, ruling G-R41): the staff Giving screens. Staff open the
// verifications, verify an organisation (a lone admin acts alone), look a gift up by its reference
// (masked: never the giver's name, email or note) and read the settings. Reveal details (spec
// 2026-12-10) shows an organisation's contact, contact person, note and documents as previews, for
// one reason and one code. The e2e stack runs with the `giving` switch on.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const REASON = 'Checked the registered name and number today';
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Review screenshots only when GIVING_SCREENS names a folder; never a baseline, never in CI. */
async function screen(page: Page, name: string) {
  const dir = process.env.GIVING_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: `${dir}/${name}-${width}.png`,
    animations: 'disabled',
    caret: 'hide',
    fullPage: true,
  });
}

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

const giftReference = () => {
  const part = () =>
    Array.from({ length: 4 }, () => CROCKFORD[randomInt(32)]).join('');
  return `TMG-${part()}-${part()}`;
};

/** A pending organisation whose details were sent: what staff verify. */
async function sentOrganisation() {
  const name = `Hope Chapel ${randomUUID().slice(0, 6)}`;
  const org = await seedOrganisation({
    owner: await seedOwner(),
    status: 'pending',
    name,
  });
  const verificationId = randomUUID();
  await sql(
    `INSERT INTO giving_verifications (id, organisation_id, state, registered_name, registration_number,
       submitted_by, submitted_at)
     VALUES ($1, $2, 'submitted', 'Example Giving Trust Ltd', 'IT-000000', $3, now())`,
    [verificationId, org.organisationId, org.ownerId],
  );
  return { ...org, name, verificationId };
}

const CONTACT_PERSON = 'Grace Nwosu';
const AUTHORITY_NOTE = 'Church secretary, named in the minutes.';

/** The 1×1 PNG from the contracts' bytes check (plan Task 1). */
const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** A one-page PDF of plain text bytes, with a cross-reference table the browser's viewer accepts. */
function onePagePdf(): Buffer {
  const text = 'BT /F1 18 Tf 40 340 Td (Registration certificate) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets)
    body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

/**
 * A sent organisation with what Reveal details shows: a contact person, a note on authority, and
 * two documents kept in Postgres (a PDF certificate and a PNG proof of authority).
 */
async function sentOrganisationWithDocuments() {
  const org = await sentOrganisation();
  await sql(
    `UPDATE giving_verifications SET contact_person = $2, authority_note = $3 WHERE id = $1`,
    [org.verificationId, CONTACT_PERSON, AUTHORITY_NOTE],
  );
  const pdfId = randomUUID();
  const pngId = randomUUID();
  const pdf = onePagePdf();
  for (const [id, kind, type, bytes] of [
    [pdfId, 'registration_certificate', 'application/pdf', pdf],
    [pngId, 'proof_of_authority', 'image/png', ONE_PIXEL_PNG],
  ] as const)
    await sql(
      `INSERT INTO giving_documents (id, verification_id, kind, content_type, size_bytes, bytes, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, org.verificationId, kind, type, bytes.length, bytes, org.ownerId],
    );
  return { ...org, pdfId, pngId };
}

/** As a browser with (or without) its own PDF viewer: read once the page has mounted. */
const pdfViewer = (page: Page, enabled: boolean) =>
  page.addInitScript((on) => {
    Object.defineProperty(navigator, 'pdfViewerEnabled', {
      configurable: true,
      get: () => on,
    });
  }, enabled);

/** The audit rows of one organisation's reveal and its document opens. */
const revealAudit = (organisationId: string, documentIds: string[]) =>
  sql<{ action: string; subject_id: string; reason: string }>(
    `SELECT action, subject_id, reason FROM audit_events
      WHERE (action = 'giving.reveal' AND subject_id = $1)
         OR (action = 'giving_document.open' AND subject_id = ANY($2::text[]))`,
    [organisationId, documentIds],
  );

/**
 * Takes a test's sent submission out of the shared queue when the test ends, so the queue (oldest
 * first) never fills with earlier runs' organisations ahead of a later run's.
 */
const leaveQueue = (organisationId: string) =>
  sql(
    `UPDATE giving_verifications SET state = 'more_needed', staff_note = 'Test cleanup', decided_at = now()
      WHERE organisation_id = $1 AND state = 'submitted'`,
    [organisationId],
  );

const NOTE = 'Please send the registration number as it is on the certificate.';

const shown = (page: Page, text: string) =>
  page
    .getByRole('main')
    .getByText(text, { exact: true })
    .filter({ visible: true });

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    // @alone: being the only staff makes the serious action run at once (spec 6.5), so nothing may
    // run beside it.
    test('@alone staff with giving.manage open the queue, verify with a lone admin and see "Verified"', async ({
      page,
    }, testInfo) => {
      await noOtherStaff();
      await enrolOwner(page, testInfo);
      const org = await sentOrganisation();

      await openOpsLink(page, 'Giving');
      const main = page.getByRole('main');
      await expect(
        main.getByRole('heading', { name: 'Giving', level: 1 }),
      ).toBeVisible();
      await expect(main.getByTestId('giving-overview')).toBeVisible();
      await expect(
        main.getByRole('link').filter({ hasText: org.name }),
      ).toContainText('Waiting to be verified');
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'ops-giving');

      await page
        .getByRole('navigation', { name: 'Giving' })
        .getByRole('link', { name: 'Verifications' })
        .click();
      await expect(
        main.getByRole('heading', { name: 'Verifications', level: 1 }),
      ).toBeVisible();
      // Neutral about how verification happens (O1), and never a regulatory word.
      await expect(main).toContainText('isn’t settled yet');
      const row = main
        .getByTestId('ops-giving-verifications')
        .getByRole('listitem')
        .filter({ hasText: org.name });
      await expect(row).toContainText('Sent, waiting for staff');
      await expect(row).toContainText('o•••@example.com');
      await expect(main.getByText('office@example.com')).toHaveCount(0);
      await expect(
        main.getByRole('button', { name: /open .*document/i }),
      ).toHaveCount(0);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'ops-giving-verifications');

      await row.getByRole('button', { name: `Verify ${org.name}…` }).click();
      await row.getByLabel('What did you check?').fill(REASON);
      await row
        .getByRole('button', { name: 'Verify this organisation' })
        .click();
      await expect(
        main
          .getByTestId('action-outcome')
          .getByText('Done, without a second person'),
      ).toBeVisible({ timeout: 15_000 });
      await expect(main.getByTestId('action-outcome')).toContainText(
        `${org.name} is verified.`,
      );
      await expect(row.getByText('Verified', { exact: true })).toBeVisible();
      await expect(
        main
          .getByText(/approved|licensed|regulated/i)
          .filter({ visible: true }),
      ).toHaveCount(0);
      await expectAccessible(page);

      await row.getByRole('link', { name: org.name }).click();
      await expect(page).toHaveURL(
        new RegExp(`/ops/giving/organisations/${org.organisationId}$`),
      );
      // The lists stay mounted, hidden, after a client navigation: read only what is shown.
      await expect(
        main.locator('.ops-giving-status--verified').filter({ visible: true }),
      ).toHaveText('Verified');
      await expect(
        main.getByRole('heading', { name: 'Pause', exact: true }),
      ).toBeVisible();
      await expect(
        main.getByRole('heading', { name: 'Verify', exact: true }),
      ).toHaveCount(0);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'ops-giving-organisation');
      const [audit] = await sql<{ n: number }>(
        `SELECT count(*)::int AS n FROM audit_events WHERE action = 'giving.verified' AND subject_id = $1`,
        [org.organisationId],
      );
      expect(audit?.n).toBe(1);
    });

    test('staff without giving.manage see no Verify or Ask for more button', async ({
      page,
    }, testInfo) => {
      const person = await enrolOwner(page, testInfo);
      const [role] = await sql<{ id: string }>(
        `INSERT INTO roles (id, name, description) VALUES ($1, $1, '') RETURNING id`,
        [`gv-${randomUUID().slice(0, 8)}`],
      );
      await sql(
        `INSERT INTO role_permissions (role_id, permission) VALUES ($1, 'search.view')`,
        [role!.id],
      );
      await sql(
        `UPDATE staff SET role_id = $1 WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($2))`,
        [role!.id, person.email],
      );
      const org = await sentOrganisation();

      await page.goto('/ops/giving/verifications');
      const main = page.getByRole('main');
      const row = main
        .getByTestId('ops-giving-verifications')
        .getByRole('listitem')
        .filter({ hasText: org.name });
      await expect(row).toContainText('Sent, waiting for staff');
      await expect(row.getByRole('button')).toHaveCount(0);
      // Only the tabs this role can read.
      const tabs = page.getByRole('navigation', { name: 'Giving' });
      await expect(tabs.getByRole('link', { name: 'Settings' })).toHaveCount(0);
      await expectAccessible(page);

      await page.goto(`/ops/giving/organisations/${org.organisationId}`);
      await expect(
        main.getByRole('heading', { name: org.name, level: 1 }),
      ).toBeVisible();
      await expect(shown(page, 'Waiting to be verified')).toBeVisible();
      await expect(main.getByRole('button', { name: /verify/i })).toHaveCount(
        0,
      );
      await expect(
        main.getByRole('button', { name: /ask for more/i }),
      ).toHaveCount(0);
      await expect(
        main.getByRole('heading', { name: 'Verify', exact: true }),
      ).toHaveCount(0);
      // Without private.view the contact stays masked and nothing offers to reveal it.
      await expect(
        main
          .getByRole('region', { name: 'Contact' })
          .getByText(
            'Hidden. Revealing it needs the private details permission.',
          ),
      ).toBeVisible();
      await expect(
        main.getByRole('button', { name: 'Reveal details' }),
      ).toHaveCount(0);
      await expectAccessible(page);
      await leaveQueue(org.organisationId);
    });

    test('staff reveal details once: contact, contact person, note and documents as previews, each opened document audited', async ({
      page,
      browserName,
    }, testInfo) => {
      const desktop = viewport === DESKTOP;
      // A phone browser without its own PDF viewer (Android Chrome), a desktop one with it. Safari
      // says it has one but refuses the frame, so it gets the card at every width.
      const framed = desktop && browserName !== 'webkit';
      await pdfViewer(page, desktop);
      const owner = await enrolOwner(page, testInfo);
      const org = await sentOrganisationWithDocuments();
      try {
        // An unattended laptop: the reveal asks for a code, and that one code covers the opens.
        await codeWentStale(owner);
        await page.goto(`/ops/giving/organisations/${org.organisationId}`);
        const main = page.getByRole('main');
        const contact = main.getByRole('region', { name: 'Contact' });
        const verification = main.getByRole('region', {
          name: 'Verification',
        });
        await expect(verification).toContainText(
          'The contact person, the note on authority and the documents show when you reveal details.',
        );
        await expect(verification).not.toContainText(CONTACT_PERSON);
        // The money panel needs a fresh code too, but opening the page never asks for one: it
        // offers the code itself, and nothing of the money is shown.
        const money = main.getByTestId('org-money');
        await expect(money).toContainText('Enter a code to see this');
        await expect(money).not.toContainText('Held for it');
        await expect(
          page.getByRole('dialog', { name: 'Enter a fresh code' }),
        ).toHaveCount(0);

        // A blob frame the page's policy refused would show only in the console.
        const refusals: string[] = [];
        page.on('console', (message) => {
          if (/Refused to frame|Content Security Policy/.test(message.text()))
            refusals.push(message.text());
        });
        await contact.getByRole('button', { name: 'Reveal details' }).click();
        await contact.getByLabel('Why do you need these details?').fill(REASON);
        await contact
          .getByRole('button', { name: 'Reveal', exact: true })
          .click();
        const prompt = page.getByRole('dialog', { name: 'Enter a fresh code' });
        await expect(prompt).toBeVisible();
        await prompt
          .getByLabel('Authenticator code')
          .fill(await codeFor(owner));
        await prompt.getByRole('button', { name: 'Continue' }).click();
        await expect(prompt).toHaveCount(0);

        await expect(contact).toContainText('office@example.com');
        await expect(contact).toContainText(
          'Shown because you gave a reason. Each is in the audit log.',
        );
        // The contact person moved to Verification, beside the note and the documents.
        await expect(contact).not.toContainText(CONTACT_PERSON);
        await expect(verification).toContainText(CONTACT_PERSON);
        await expect(verification).toContainText(AUTHORITY_NOTE);
        await expect(
          verification.getByRole('heading', { name: 'Documents', level: 3 }),
        ).toBeVisible();

        const image = verification.getByRole('img', {
          name: 'Proof of authority to receive funds, preview',
        });
        await expect(image).toBeVisible();
        await expect
          .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
          .toBeGreaterThan(0);
        const frame = verification.locator(
          'iframe[title="Registration certificate (CAC), preview"]',
        );
        if (framed) {
          await expect(frame).toHaveAttribute('src', /^blob:.*#toolbar=0/);
        } else {
          await expect(verification).toContainText(
            'This browser can’t show a PDF here. Open it full size to read it.',
          );
          await expect(frame).toHaveCount(0);
        }
        // Both previews are in, and no second prompt came for the opens.
        await expect(prompt).toHaveCount(0);

        const links = verification.getByRole('link', {
          name: /^Open full size: /,
        });
        await expect(links).toHaveCount(2);
        for (const link of await links.all()) {
          await expect(link).toHaveAttribute('href', /^blob:/);
          expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        }
        expect(refusals).toEqual([]);
        await screen(page, 'ops-giving-reveal-details');
        // From where Reveal was, Tab reaches the first Open full size.
        const first = links.first();
        for (let press = 0; press < 10; press += 1) {
          if (await first.evaluate((el) => el === document.activeElement))
            break;
          await page.keyboard.press(tabKey(page));
        }
        await expect(first).toBeFocused();
        expect(await fits(page)).toBe(true);
        await expectAccessible(page);

        const audit = await revealAudit(org.organisationId, [
          org.pdfId,
          org.pngId,
        ]);
        expect(audit.map((row) => row.action).sort()).toEqual([
          'giving.reveal',
          'giving_document.open',
          'giving_document.open',
        ]);
        expect(audit.every((row) => row.reason === REASON)).toBe(true);
        expect(
          audit
            .filter((row) => row.action === 'giving_document.open')
            .map((row) => row.subject_id)
            .sort(),
        ).toEqual([org.pdfId, org.pngId].sort());
      } finally {
        await leaveQueue(org.organisationId);
      }
    });

    // Phone only: a failed box and its retry don't depend on the width.
    if (viewport === PHONE) {
      test("one document that can't be opened says so; the rest still show", async ({
        page,
      }, testInfo) => {
        await pdfViewer(page, false);
        await page.route('**/v1/ops/events', (route) =>
          route.fulfill({ status: 204 }),
        );
        const documentOpens = `**/v1/ops/giving/organisations/*/documents/*/open`;
        const org = await sentOrganisationWithDocuments();
        // The open reaches the server (and is audited), and its answer is lost on the way back.
        const refuse = async (route: Route) => {
          if (!route.request().url().includes(org.pngId))
            return route.fallback();
          await route.fetch();
          return route.fulfill({
            status: 404,
            contentType: 'application/json',
            body: JSON.stringify({
              error: { code: 'GIVING_DOCUMENT_NOT_FOUND' },
            }),
          });
        };
        await page.route(documentOpens, refuse);
        await enrolOwner(page, testInfo);
        try {
          await page.goto(`/ops/giving/organisations/${org.organisationId}`);
          const main = page.getByRole('main');
          const contact = main.getByRole('region', { name: 'Contact' });
          const verification = main.getByRole('region', {
            name: 'Verification',
          });
          await contact.getByRole('button', { name: 'Reveal details' }).click();
          await contact
            .getByLabel('Why do you need these details?')
            .fill(REASON);
          await contact
            .getByRole('button', { name: 'Reveal', exact: true })
            .click();

          await expect(contact).toContainText('office@example.com');
          await expect(
            verification.getByRole('link', {
              name: 'Open full size: Registration certificate (CAC)',
            }),
          ).toHaveAttribute('href', /^blob:/);
          const failed = verification
            .getByRole('figure')
            .filter({ hasText: 'Proof of authority to receive funds' });
          await expect(failed).toContainText('Couldn’t show this document.');
          const again = failed.getByRole('button', { name: 'Try again' });
          await expect(again).toBeVisible();
          await expect(
            verification.getByRole('img', {
              name: 'Proof of authority to receive funds, preview',
            }),
          ).toHaveCount(0);
          await expectAccessible(page);

          await page.unroute(documentOpens, refuse);
          await again.click();
          const image = verification.getByRole('img', {
            name: 'Proof of authority to receive funds, preview',
          });
          await expect(image).toBeVisible();
          await expect
            .poll(() =>
              image.evaluate((el: HTMLImageElement) => el.naturalWidth),
            )
            .toBeGreaterThan(0);
          await expect(failed).not.toContainText(
            'Couldn’t show this document.',
          );
          // The retry is its own audited open, with the reason kept from the reveal.
          const opens = (
            await revealAudit(org.organisationId, [org.pngId])
          ).filter((row) => row.action === 'giving_document.open');
          expect(opens).toHaveLength(2);
          expect(opens.every((row) => row.reason === REASON)).toBe(true);
        } finally {
          await leaveQueue(org.organisationId);
        }
      });
    }

    test('staff with giving.manage ask an organisation for more from its page; it then waits on the organisation', async ({
      page,
    }, testInfo) => {
      await enrolOwner(page, testInfo);
      const org = await sentOrganisation();
      await page.goto(`/ops/giving/organisations/${org.organisationId}`);
      const main = page.getByRole('main');
      // Final review B minor 8: the page's address is this copy of TipMe's, never production's.
      const host = new URL(page.url()).host;
      await expect(
        main.getByText(`${host}/give/${org.slug}`, { exact: true }),
      ).toBeVisible();
      await expect(main).not.toContainText('usetipme.xyz');
      const verify = main
        .locator('.settings-section')
        .filter({ has: page.getByRole('heading', { name: 'Verify' }) });
      await verify.getByRole('button', { name: 'Ask for more…' }).click();
      await verify
        .getByLabel('What should the organisation send or change?')
        .fill(NOTE);
      await verify.getByLabel('Why are you asking?').fill(REASON);
      await expectAccessible(page);
      await verify.getByRole('button', { name: 'Send the request' }).click();
      await expect(main.getByTestId('action-outcome')).toContainText(
        `${org.name} was asked for more information.`,
      );
      const facts = main
        .locator('.settings-section')
        .filter({ has: page.getByRole('heading', { name: 'Verification' }) });
      await expect(facts).toContainText('Waiting on the organisation');
      await expect(facts).toContainText(NOTE);
      // Nothing left to verify until it sends again.
      await expect(main.getByRole('button', { name: 'Verify…' })).toHaveCount(
        0,
      );
      await expectAccessible(page);
      const [row] = await sql<{ state: string; staff_note: string }>(
        `SELECT state, staff_note FROM giving_verifications WHERE organisation_id = $1`,
        [org.organisationId],
      );
      expect(row).toEqual({ state: 'more_needed', staff_note: NOTE });
    });

    test('staff ask for more from the verifications queue; the row says it waits on the organisation', async ({
      page,
    }, testInfo) => {
      await enrolOwner(page, testInfo);
      const org = await sentOrganisation();
      await page.goto('/ops/giving/verifications');
      const main = page.getByRole('main');
      const row = main
        .getByTestId('ops-giving-verifications')
        .getByRole('listitem')
        .filter({ hasText: org.name });
      await row
        .getByRole('button', { name: `Ask ${org.name} for more…` })
        .click();
      await row
        .getByLabel('What should the organisation send or change?')
        .fill(NOTE);
      await row.getByLabel('Why are you asking?').fill(REASON);
      await row.getByRole('button', { name: 'Send the request' }).click();
      await expect(main.getByTestId('action-outcome')).toContainText(
        `${org.name} was asked for more information.`,
      );
      await expect(row).toContainText('Waiting on the organisation');
      await expect(row.getByRole('button')).toHaveCount(0);
      await expectAccessible(page);
      // The other list holds it now.
      await page.reload();
      await main
        .getByLabel('Show')
        .selectOption({ label: 'Waiting on the organisation' });
      await expect(
        main
          .getByTestId('ops-giving-verifications')
          .getByRole('listitem')
          .filter({ hasText: org.name }),
      ).toBeVisible();
    });

    // Phone only: the data is fully faked and nothing depends on the width.
    if (viewport === PHONE) {
      test('the queue is oldest sent first and pages through the rest', async ({
        page,
      }, testInfo) => {
        // The queue is shared, so this answers it in the server's shape: 100 rows (a full page),
        // then the rest after the last row's id. The integration test proves the real ordering.
        const row = (n: number, name = `Queued Chapel ${n}`) => ({
          organisationId: randomUUID(),
          verificationId: randomUUID(),
          slug: `queued-${n}`,
          name,
          type: 'church',
          state: 'submitted',
          submittedAt: new Date(Date.UTC(2026, 9, 1, 0, n)).toISOString(),
          contactEmailMasked: 'o•••@example.com',
          documents: 0,
        });
        const first = Array.from({ length: 100 }, (_, i) =>
          row(i, i === 0 ? 'Oldest Waiting Chapel' : undefined),
        );
        const rest = [row(100), row(101, 'Newest Waiting Chapel')];
        const asked: string[] = [];
        await page.route('**/v1/ops/giving/verifications**', (route: Route) => {
          const url = new URL(route.request().url());
          asked.push(url.search);
          const cursor = url.searchParams.get('cursor');
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              data:
                cursor === first[99]!.verificationId
                  ? rest
                  : cursor
                    ? []
                    : first,
            }),
          });
        });
        await enrolOwner(page, testInfo);
        await page.goto('/ops/giving/verifications');
        const list = page
          .getByRole('main')
          .getByTestId('ops-giving-verifications')
          .getByRole('listitem');
        await expect(list.first()).toContainText('Oldest Waiting Chapel');
        await expect(list).toHaveCount(100);
        await expect(
          page.getByRole('main').getByText('Newest Waiting Chapel'),
        ).toHaveCount(0);
        await page.getByRole('button', { name: 'Show more' }).click();
        await expect(list).toHaveCount(102);
        await expect(list.last()).toContainText('Newest Waiting Chapel');
        // A short page is the end.
        await expect(
          page.getByRole('button', { name: 'Show more' }),
        ).toHaveCount(0);
        expect(asked[0]).toContain('state=submitted');
        expect(asked.at(-1)).toContain(`cursor=${first[99]!.verificationId}`);
      });
    }

    test('staff look a gift up by its reference, masked, and read the settings', async ({
      page,
    }, testInfo) => {
      await enrolOwner(page, testInfo);
      const org = await seedOrganisation({
        owner: await seedOwner(),
        name: `Grace ${randomUUID().slice(0, 6)}`,
      });
      const { giftId } = await seedGift({
        organisationId: org.organisationId,
        categoryId: org.categories['offering']!,
        status: 'successful',
        method: 'card',
        amountMinor: 750_000,
      });
      const reference = giftReference();
      await sql(`UPDATE giving_gifts SET reference = $1 WHERE id = $2`, [
        reference,
        giftId,
      ]);

      await page.goto('/ops/giving/gifts');
      const main = page.getByRole('main');
      await main.getByLabel('Gift reference').fill('TMG-1234');
      await main.getByRole('button', { name: 'Find gift' }).click();
      await expect(main).toContainText('Write the whole reference');
      await main.getByLabel('Gift reference').fill(reference.toLowerCase());
      await main.getByRole('button', { name: 'Find gift' }).click();
      const gift = main.getByTestId('ops-gift');
      await expect(
        gift.getByRole('heading', { name: reference }),
      ).toBeVisible();
      await expect(gift).toContainText('₦7,500');
      await expect(gift).toContainText('Offering');
      await expect(gift).toContainText('e***@example.com');
      // The fixture's giver name and note never reach staff here.
      await expect(main).not.toContainText('Example Giver');
      await expect(main).not.toContainText('Example private note');
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'ops-giving-gifts');

      await page
        .getByRole('navigation', { name: 'Giving' })
        .getByRole('link', { name: 'Settings' })
        .click();
      await expect(
        main.getByRole('heading', { name: 'Giving settings', level: 1 }),
      ).toBeVisible();
      await expect(main.getByLabel('Giving Pro grace (days)')).toHaveValue(
        /^[0-9]+$/,
      );
      await expect(main).not.toContainText(/document/i);
      // Saving the values already in force writes nothing: the screen says so, and no row is added
      // to this shared database. tests/integration/giving-ops-api.test.mjs proves a real change.
      const count = async () =>
        (
          await sql<{ n: number }>(
            `SELECT count(*)::int AS n FROM giving_settings`,
          )
        )[0]!.n;
      const before = await count();
      // The settings form's own reason: the default route card on this screen has one too.
      await main
        .locator('form')
        .filter({ has: page.getByRole('button', { name: 'Save settings' }) })
        .getByLabel('Reason for this change')
        .fill('Confirming the settings in force');
      await main.getByRole('button', { name: 'Save settings' }).click();
      await expect(main).toContainText(
        'Nothing to save: these are the settings in force.',
      );
      expect(await count()).toBe(before);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'ops-giving-settings');
    });
  });
}
