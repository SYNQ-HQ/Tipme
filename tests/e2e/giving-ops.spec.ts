import { randomInt, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';
import { expectAccessible } from './helpers';
import { seedGift, seedOrganisation, seedOwner } from './giving-fixtures';
import { enrolOwner, noOtherStaff, openOpsLink, sql } from './ops-helpers';

// TipMe Giving, Task 16 (spec §6.7, ruling G-R41): the staff Giving screens. Staff open the
// verifications, verify an organisation (a lone admin acts alone), look a gift up by its reference
// (masked: never the giver's name, email or note) and read the settings. No document review until
// O1 is answered. The e2e stack runs with the `giving` switch on.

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
  await sql(
    `INSERT INTO giving_verifications (id, organisation_id, state, registered_name, registration_number,
       submitted_by, submitted_at)
     VALUES ($1, $2, 'submitted', 'Example Giving Trust Ltd', 'IT-000000', $3, now())`,
    [randomUUID(), org.organisationId, org.ownerId],
  );
  return { ...org, name };
}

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
      await expectAccessible(page);
      await leaveQueue(org.organisationId);
    });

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
      await main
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
