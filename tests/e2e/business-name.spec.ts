import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { accountOf, seedBusiness } from './business-fixtures';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { codeFor, enrolOwner, secondOwner, sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';
import { photo } from './report-photos';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// Business Pro's new names (board batch 49, approved 1 Jan 2027; ADR-0030), over the real API: an owner
// asks, staff refuse one and approve the next with a second person, and customers see it. The switches
// are every test's on the lane, so this runs alone and turns them off again.

test.describe.configure({ timeout: 240_000 });

const REASON = 'Checked its CAC name and the sign outside';
const setSwitches = (on: boolean) =>
  sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     SELECT key, $1, 'staff', now(), 'Set by the e2e test'
       FROM unnest(ARRAY['business_pro', 'business_pro_extras']) AS key
     ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff', changed_at = now()`,
    [on],
  );
const setPlan = (businessId: string, plan: 'free' | 'pro') =>
  sql('UPDATE businesses SET plan = $2 WHERE id = $1', [businessId, plan]);
const newName = (page: Page) =>
  page.locator('.settings-section').filter({
    has: page.getByRole('heading', { name: 'New name', exact: true }),
  });

test('@alone @mobile an owner asks for a new name, TipMe decides it, and customers see it', async ({
  page,
  browser,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  const first = `Mama Put ${randomUUID().slice(0, 4)}`;
  const taken = `Bukka ${randomUUID().slice(0, 4)}`;
  const wanted = `${first} Kitchen`;
  const business = await seedBusiness({
    owner: userId,
    name: first,
    locations: [{ slug: 'yaba', name: 'Yaba' }],
  });
  await redesignOn(page);
  await setSwitches(true);
  const shots = (name: string) => photo(page, name, testInfo.project.name);
  const part = `/dashboard/business?business=${business.businessId}#details`;
  const at = page.locator('main.dr');
  const sheet = page.getByRole('dialog', { name: 'Change name' });
  const change = at.getByRole('button', { name: 'Change name' });
  const toast = (words: string) => page.getByText(words, { exact: true });
  const staffContext = await browser.newContext();
  try {
    // The API reads its switches again within 15 seconds.
    await expect
      .poll(
        async () =>
          (
            await (
              await page.request.get(
                `${API_ORIGIN}/v1/me/businesses/${business.businessId}`,
              )
            ).json()
          ).data?.nameChange?.left,
        { timeout: 30_000 },
      )
      .toBe(3);

    // On Free: what it comes with.
    await page.goto(part);
    await expect(
      at.getByText('New names come with Business Pro.'),
    ).toBeVisible();
    await expect(at.getByText('to change your address.')).toBeVisible();
    await expect(change).toHaveCount(0);
    await expectAccessible(page);
    await shots('name-free');

    await setPlan(business.businessId, 'pro');
    await page.reload();
    // What is typed in the details stays while the name is sent.
    await at.getByLabel('Name', { exact: true }).fill('Adaeze Okon');
    await change.click();
    await expect(sheet).toContainText('3 of 3');
    await sheet.getByRole('button', { name: 'Send for checking' }).click();
    await expect(sheet.getByText('Enter the new name.')).toBeVisible();
    await sheet.getByLabel('New name').fill(first);
    await sheet.getByRole('button', { name: 'Send for checking' }).click();
    await expect(sheet.getByText('That’s its name now.')).toBeVisible();
    await sheet.getByLabel('New name').fill(taken);
    await expectAccessible(page);
    await shots('name-sheet');
    await sheet.getByRole('button', { name: 'Send for checking' }).click();
    await expect(toast('Sent. We’ll email you')).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(at.getByText(`We’re checking “${taken}”`)).toBeVisible();
    await expect(
      at.getByText(`Customers see ${first} until then.`),
    ).toBeVisible();
    await expect(change).toHaveCount(0);
    await expect(at.getByLabel('Name', { exact: true })).toHaveValue(
      'Adaeze Okon',
    );
    await expectAccessible(page);
    await shots('name-wait');

    // Taken back, and the keyboard carries on from where it starts.
    await at.getByRole('button', { name: 'Cancel' }).click();
    await expect(toast('Cancelled')).toBeVisible();
    await expect(change).toBeFocused();
    await change.click();
    await sheet.getByLabel('New name').fill(taken);
    await sheet.getByRole('button', { name: 'Send for checking' }).click();
    await expect(at.getByText(`We’re checking “${taken}”`)).toBeVisible();

    // Staff refuse it: one person, with a reason of ours.
    const staff = await staffContext.newPage();
    await enrolOwner(staff, testInfo);
    await staff.goto(`/ops/businesses/${business.businessId}`);
    const section = newName(staff);
    await expect(section).toContainText(`An owner asked to call it ${taken}`);
    await section.getByRole('button', { name: 'Refuse the name…' }).click();
    await section.getByLabel('Your note').fill(REASON);
    await section.getByRole('button', { name: 'Refuse the name' }).click();
    await expect(
      section.getByText('Choose what the owners read.'),
    ).toBeVisible();
    await section
      .getByLabel('What the owners read')
      .selectOption('It looks like another business’s name.');
    await expectAccessible(staff);
    expect(await fitsViewport(staff)).toBe(true);
    if (process.env.REPORT_SHOTS) {
      const dir = process.env.REPORT_SHOTS;
      await staff.screenshot({
        path: `${dir}/ops-name-${testInfo.project.name}.png`,
        fullPage: true,
      });
      // The same page in the redesigned look, for this browser only.
      const look = await staffContext.newPage();
      await staffContext.addCookies([
        { name: 'tm-redesign-ops', value: '1', url: WEB_ORIGIN },
      ]);
      await look.goto(`/ops/businesses/${business.businessId}`);
      await expect(newName(look)).toBeVisible();
      await look.screenshot({
        path: `${dir}/ops-name-new-${testInfo.project.name}.png`,
        fullPage: true,
      });
      await staffContext.clearCookies({ name: 'tm-redesign-ops' });
      await look.close();
    }
    await section.getByRole('button', { name: 'Refuse the name' }).click();
    await expect(
      staff.getByText(`It is still called ${first}. Its owners were told why.`),
    ).toBeVisible();
    await expect(section).toHaveCount(0);

    await page.reload();
    await expect(at.getByText(`“${taken}” wasn’t approved`)).toBeVisible();
    await expect(
      at.getByText(
        'It looks like another business’s name. This didn’t use one of your 3 changes.',
      ),
    ).toBeVisible();
    await expectAccessible(page);
    await shots('name-refused');
    // The words beside the logo are read on every look, black too.
    for (const look of ['dark', 'light', 'purple']) {
      await page.evaluate(
        (next) => localStorage.setItem('tm-dash-look', next),
        look,
      );
      await page.reload();
      await expect(at.getByText('or drag one here')).toBeVisible();
      await expectAccessible(page);
    }
    await at.getByRole('button', { name: 'Try another name' }).click();
    await expect(sheet).toContainText('3 of 3');
    await sheet.getByLabel('New name').fill(wanted);
    await sheet.getByRole('button', { name: 'Send for checking' }).click();
    await expect(at.getByText(`We’re checking “${wanted}”`)).toBeVisible();

    // And approve the next with a second person.
    const other = await secondOwner(browser, testInfo);
    await staff.reload();
    await section.getByRole('button', { name: 'Approve the name…' }).click();
    await section.getByLabel('What did you check?').fill(REASON);
    await section.getByRole('button', { name: 'Approve the name' }).click();
    await expect(
      staff.getByText('Waiting for a second person', { exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      staff.getByText(`Customers see ${first} until then.`).first(),
    ).toBeVisible();
    await other.page.goto('/ops/approvals');
    const card = other.page.getByRole('article').filter({ hasText: wanted });
    await expect(card.getByText('Give a business a new name')).toBeVisible();
    await card.getByRole('button', { name: 'Approve…' }).click();
    await card.getByLabel('Authenticator code').fill(await codeFor(other));
    await card.getByRole('button', { name: 'Approve and run' }).click();
    await expect(card).toHaveCount(0);
    await other.context.close();

    await page.reload();
    await expect(at.getByLabel('Business name')).toHaveValue(wanted);
    await expect(change).toBeVisible();
    await page.getByRole('button', { name: /^Notifications,/ }).click();
    const bell = page.getByRole('dialog', { name: 'Notifications' });
    await expect(
      bell.getByRole('link', {
        name: new RegExp(`Your business is now called ${wanted}`),
      }),
    ).toHaveAttribute('href', part);
    await staff.goto(`/b/${business.slug}`);
    await expect(staff.getByText(wanted).first()).toBeVisible();

    // All three used: when the next one opens.
    for (const at of ['2 months', '1 month'])
      await sql(
        `INSERT INTO business_name_changes (id, business_id, from_name, to_name, asked_by, status, created_at, decided_at)
         VALUES ($1, $2, 'Before', 'After', $3, 'approved', now() - $4::interval, now() - $4::interval)`,
        [randomUUID(), business.businessId, userId, at],
      );
    await page.reload();
    await change.click();
    const used = page.getByRole('dialog', {
      name: 'You’ve used all 3 changes',
    });
    await expect(used).toContainText(
      /You can change it again from \d+ \w+ 20\d\d\./,
    );
    await expectAccessible(page);
    await shots('name-used');
    await used.getByRole('button', { name: 'Done' }).click();
    await expect(used).toBeHidden();
  } finally {
    await staffContext.close();
    await setSwitches(false);
  }
});
