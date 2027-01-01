import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { accountOf, seedBusiness, seedMember } from './business-fixtures';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';
import { photo } from './report-photos';
import { API_ORIGIN } from './stack';

// Business Pro's customers' page (board batch 49, approved 1 Jan 2027; ADR-0029), over the real API: an
// owner's pictures have to travel from the browser, and a customer's page has to draw them. The switches
// are every test's on the lane, so this runs alone and turns them off again.

test.describe.configure({ timeout: 180_000 });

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
const picture = async (name: string) => ({
  name: `${name}.webp`,
  mimeType: 'image/webp',
  buffer: await readFile(resolve('apps/web/public/covers', `${name}.webp`)),
});
const main = (page: Page) => page.locator('main.dr');
/** Every picture on the page that is not waiting to be scrolled to has been drawn. */
const drawn = (page: Page, selector: string) =>
  expect
    .poll(() =>
      page
        .locator(selector)
        .evaluateAll((all) =>
          all.map((img) => (img as HTMLImageElement).naturalWidth > 0),
        ),
    )
    .not.toContain(false);

test('@alone @mobile an owner makes the customers’ page their own, and a customer sees it', async ({
  page,
  browser,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  const { userId, profileId } = await accountOf(who.email);
  const business = await seedBusiness({
    owner: userId,
    name: 'Mama Put',
    locations: [
      { slug: 'yaba', name: 'Yaba' },
      { slug: 'ikeja', name: 'Ikeja' },
    ],
  });
  await seedMember({
    locationId: business.locations[0]!.id,
    profileId,
    shownName: 'Ime Udo',
    onShift: true,
  });
  await redesignOn(page);
  await setSwitches(true);
  const shots = (name: string) => photo(page, name, testInfo.project.name);
  const part = `/dashboard/business?business=${business.businessId}#look`;
  const at = main(page);
  const toast = (words: string) => page.getByText(words, { exact: true });
  try {
    // The API reads its switches again within 15 seconds.
    await expect
      .poll(
        async () =>
          (
            await page.request.get(
              `${API_ORIGIN}/v1/me/businesses/${business.businessId}/look`,
            )
          ).status(),
        { timeout: 30_000 },
      )
      .toBe(200);

    // On Free: what it is, and the way to it.
    await page.goto(part);
    await expect(
      at.getByText('Make this page look like your place'),
    ).toBeVisible();
    await expect(
      at.getByRole('link', { name: 'See Business Pro' }),
    ).toHaveAttribute('href', '#plan');
    await expect(at.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await expectAccessible(page);
    await shots('look-free');

    await setPlan(business.businessId, 'pro');
    await page.reload();
    await at.getByRole('radio', { name: 'Leaf' }).check({ force: true });
    const welcome = at.getByLabel('Welcome');
    await welcome.fill('Call 08031234567 to book');
    await at.getByRole('button', { name: 'Save' }).click();
    await expect(
      at.getByText('Links, emails and phone numbers can’t go here.'),
    ).toBeVisible();
    await welcome.fill(
      'Welcome. Eat well, and thank the person who served you.',
    );
    await expect(at.getByText('55 of 120')).toBeVisible();
    const preview = page.getByTestId('look-preview');
    await expect(preview).toContainText('Mama Put, Yaba');
    await expect(preview).toContainText('Welcome. Eat well');
    await shots('look-plain');
    await at.getByRole('button', { name: 'Save' }).click();
    await expect(toast('Saved. Customers see it now')).toBeVisible();

    // The cover is framed, then sent; what was typed meanwhile stays.
    await welcome.fill('Welcome back.');
    await at
      .locator('.dr-bandpick input[type="file"]')
      .setInputFiles(await picture('danfo'));
    await expect(at.getByText('Position your cover')).toBeVisible();
    await expectAccessible(page);
    await shots('look-frame');
    await at
      .locator('.dr-bandpick')
      .getByRole('button', { name: 'Save' })
      .click();
    await expect(
      at.getByRole('button', { name: 'Change cover' }),
    ).toBeVisible();
    await drawn(page, 'main.dr .plc-band img');
    await expect(welcome).toHaveValue('Welcome back.');
    await welcome.fill(
      'Welcome. Eat well, and thank the person who served you.',
    );
    await expectAccessible(page);
    await shots('look-open');

    // A place's own photo and hours.
    await at.getByRole('button', { name: /^Yaba/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Yaba' });
    await sheet
      .locator('input[type="file"]')
      .setInputFiles(await picture('lagoon'));
    await expect(sheet.getByText('Position your photo')).toBeVisible();
    // Escape leaves the framing, not the sheet.
    await page.keyboard.press('Escape');
    await expect(sheet.getByText('Position your photo')).toBeHidden();
    await expect(sheet).toBeVisible();
    await sheet
      .locator('input[type="file"]')
      .setInputFiles(await picture('lagoon'));
    await sheet
      .locator('.dr-bandpick')
      .getByRole('button', { name: 'Save' })
      .click();
    await expect(sheet.getByText('Photo saved.')).toBeVisible();
    const weekdays = sheet.getByRole('group', { name: 'Monday to Thursday' });
    await weekdays.getByRole('button', { name: 'Add hours' }).click();
    const opens = weekdays.getByLabel('Monday to Thursday, opens');
    await opens.fill('');
    await sheet.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(
      sheet.getByText('Set both times, or mark the day closed.'),
    ).toBeVisible();
    await opens.fill('00:00');
    await weekdays.getByLabel('Monday to Thursday, closes').fill('00:00');
    await sheet
      .getByRole('group', { name: 'Friday and Saturday' })
      .getByRole('button', { name: 'Add hours' })
      .click();
    await expectAccessible(page);
    await shots('look-hours');
    await sheet.getByRole('button', { name: 'Set each day' }).click();
    const monday = sheet.getByRole('group', { name: 'Monday' });
    await expect(
      monday.getByRole('button', { name: 'Mark closed' }),
    ).toBeFocused();
    const sunday = sheet.getByRole('group', { name: 'Sunday' });
    await sunday.getByRole('button', { name: 'Add hours' }).click();
    await expect(sunday.getByLabel('Sunday, opens')).toHaveValue('00:00');
    await sheet.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(toast('Saved')).toBeVisible();
    await expect(at.getByRole('button', { name: /^Yaba/ })).toContainText(
      'Open 24 hours',
    );
    await expect(at.getByRole('button', { name: /^Ikeja/ })).toContainText(
      'Add a photo and hours',
    );

    // Signed out, from the code.
    const context = await browser.newContext();
    await redesignOn(context);
    const guest = await context.newPage();
    const seen = (name: string) => photo(guest, name, testInfo.project.name);
    await guest.goto(`/b/${business.slug}`);
    await expect(
      guest.getByRole('heading', { level: 1, name: 'Where are you?' }),
    ).toBeVisible();
    await drawn(guest, 'main.plc .plc-band img');
    await expect(guest.locator('main.plc .plc-band img')).toHaveCount(3);
    await expectAccessible(guest);
    expect(await fitsViewport(guest)).toBe(true);
    await seen('seen-list');
    await guest.getByRole('link', { name: /^Yaba/ }).click();
    await expect(
      guest.getByRole('heading', { level: 1, name: 'Who served you?' }),
    ).toBeVisible();
    const top = guest.getByTestId('business-header').filter({ visible: true });
    await expect(top).toContainText('Mama Put, Yaba');
    await expect(top).toContainText('Open 24 hours');
    await expect(top).toContainText(
      'Welcome. Eat well, and thank the person who served you.',
    );
    await expect(top.locator('.plc-band img')).toHaveAttribute(
      'src',
      new RegExp(`/v1/place-photos/${business.locations[0]!.id}/`),
    );
    await drawn(guest, 'main.plc .plc-band img');
    await expect(guest.locator('.plc-face:visible').first()).toHaveCSS(
      'background-color',
      'rgb(23, 96, 58)',
    );
    await expectAccessible(guest);
    await seen('seen-place');
    await guest.emulateMedia({ colorScheme: 'dark' });
    await expectAccessible(guest);
    await seen('seen-dark');
    await context.close();

    // Business Pro ends: it is kept, and the owner is told what customers see.
    await setPlan(business.businessId, 'free');
    await page.goto(part);
    await page.reload();
    await expect(
      at.getByText('Customers see the plain page for now.'),
    ).toBeVisible();
    await expect(preview).toContainText('Welcome. Eat well');
    await drawn(page, 'main.dr .plc-band img');
    await expect(at.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await expectAccessible(page);
    await shots('look-ended');
  } finally {
    await setSwitches(false);
  }
});
