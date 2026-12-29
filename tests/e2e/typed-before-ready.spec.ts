import { expect, test, type Page } from '@playwright/test';
import { seedOrganisation } from './giving-fixtures';
import { redesignOn } from './redesign-preview';

// On a slow phone the page is on screen before its scripts arrive. What a person types or taps in
// that time must be what they send. It was not: the page went on showing their amount, but the Tip
// button and the payment page said the preselected ₦2,000, and a note was left out. The scripts are
// held back here, so every browser meets the same wait.

/** Opens the page with its scripts held back; the answer lets them through. */
async function openEarly(page: Page, path: string) {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await held;
    await route.continue();
  });
  // Not `load`: it waits for the scripts.
  await page.goto(path, { waitUntil: 'commit' });
  return release;
}

const tipButton = (page: Page) => page.getByRole('button', { name: /^Tip\b/ });

/** A press on the amount itself, as a finger lands on it (its radio is not drawn). */
const tapAmount = (page: Page, name: string) =>
  page
    .locator('label', { has: page.getByRole('radio', { name, exact: true }) })
    .click();

/** Leaves the field: a phone's Tip bar steps aside while one has focus. */
const leaveField = (page: Page) =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

/** Presses Tip and reads what left. No tip is made. */
async function sentOnTip(page: Page) {
  await page.route('**/v1/tip-intents', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json' }),
  );
  const quote = page.waitForRequest('**/v1/tip-quotes');
  const intent = page.waitForRequest('**/v1/tip-intents');
  await tipButton(page).click();
  return {
    amountMinor: (await quote).postDataJSON().amountMinor as string,
    intent: (await intent).postDataJSON() as {
      message?: string;
      measure?: { amountChoice: string };
    },
  };
}

for (const look of ['today', 'redesign'] as const)
  test.describe(`${look}’s tip page, before its scripts arrive`, () => {
    test.beforeEach(async ({ context }) => {
      if (look === 'redesign') await redesignOn(context);
    });

    test('an amount tapped is the amount tipped @mobile', async ({ page }) => {
      const release = await openEarly(page, '/@ada');
      await tapAmount(page, '5,000 NGN');
      release();
      await expect(tipButton(page)).toHaveText(/₦5,000/);
      await expect(
        page.getByRole('radio', { name: '5,000 NGN' }),
      ).toBeChecked();
      const sent = await sentOnTip(page);
      expect(sent.amountMinor).toBe('500000');
      expect(sent.intent.measure?.amountChoice).toBe('tapped');
    });

    test('a note written is sent with the tip', async ({ page }) => {
      const release = await openEarly(page, '/@ada');
      if (look === 'today')
        await page.locator('.composer-extras summary').click();
      await page
        .getByLabel(/^(Personal message|Your message)/)
        .fill('Thank you so much');
      await leaveField(page);
      release();
      // The count beside the note shows once the form holds it.
      await expect(page.getByText(/^17 ?(of|\/) ?280/)).toBeVisible();
      expect((await sentOnTip(page)).intent.message).toBe('Thank you so much');
    });
  });

test('today’s tip page: an amount typed before its scripts arrive is the amount tipped @mobile', async ({
  page,
}) => {
  const release = await openEarly(page, '/@ada');
  const field = page.getByLabel(/^Other amount/);
  await field.fill('7500');
  await leaveField(page);
  release();
  await expect(tipButton(page)).toHaveText(/₦7,500/);
  await expect(field).toHaveValue('7500');
  const sent = await sentOnTip(page);
  expect(sent.amountMinor).toBe('750000');
  expect(sent.intent.measure?.amountChoice).toBe('typed');
});

test('today’s tip page: an amount typed early wins over the link’s amount', async ({
  page,
}) => {
  const release = await openEarly(page, '/@ada?amount=5000');
  await page.getByLabel(/^Other amount/).fill('7500');
  await leaveField(page);
  release();
  await expect(tipButton(page)).toHaveText(/₦7,500/);
});

test('the redesigned tip page: Other tapped before its scripts arrive opens its field', async ({
  page,
  context,
}) => {
  await redesignOn(context);
  const release = await openEarly(page, '/@ada');
  await tapAmount(page, 'Other');
  release();
  await expect(page.getByLabel('Your amount')).toBeVisible();
  await expect(tipButton(page)).not.toHaveText(/₦2,000/);
});

for (const [how, choose] of [
  [
    'typed',
    (page: Page) =>
      page.getByRole('textbox', { name: /other amount/i }).fill('5,000'),
  ],
  ['tapped', (page: Page) => tapAmount(page, '₦5,000')],
] as const)
  test(`a gift ${how} before the page’s scripts arrive is the gift given`, async ({
    page,
  }) => {
    const org = await seedOrganisation({});
    const release = await openEarly(page, `/give/${org.slug}/offering`);
    await choose(page);
    release();
    const main = page.getByRole('main');
    // Nothing on screen says the form has come alive, and Continue pressed before then reloads the
    // page (nothing is sent), so wait for React to have the button.
    await expect
      .poll(() =>
        main
          .getByRole('button', { name: 'Continue' })
          .evaluate((el) =>
            Object.keys(el).some((key) => key.startsWith('__reactProps')),
          ),
      )
      .toBe(true);
    await main.getByRole('button', { name: 'Continue' }).click();
    await main.getByRole('button', { name: 'Continue' }).click();
    await expect(
      main.getByRole('button', { name: 'Give ₦5,000' }),
    ).toBeVisible();
  });

for (const look of ['today', 'redesign'] as const)
  for (const { path, label, send, request } of [
    {
      path: '/sign-in',
      label: /^Email( address)?$/,
      send: /^Send (my )?code$/,
      request: '**/v1/auth/code',
    },
    {
      path: '/recover',
      label: 'Your sign-in email',
      send: /^Send recovery code$/,
      request: '**/v1/auth/email-recovery/start',
    },
  ])
    test(`${look}’s ${path}: an email typed before the page’s scripts arrive is the one asked for @mobile`, async ({
      page,
      context,
    }) => {
      if (look === 'redesign') await redesignOn(context);
      await page.route(request, (route) =>
        route.fulfill({ status: 503, contentType: 'application/json' }),
      );
      const release = await openEarly(page, path);
      const main = page.getByRole('main');
      const field = main.getByLabel(label).first();
      await field.fill('ada@example.com');
      release();
      const sent = page.waitForRequest(request);
      await main.locator('form').getByRole('button', { name: send }).click();
      expect((await sent).postDataJSON()).toMatchObject({
        email: 'ada@example.com',
      });
      await expect(field).toHaveValue('ada@example.com');
    });
