import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAccessible, look } from './helpers';
import { seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';

// TipMe Giving, Task 9 (spec §6.1): a giver's pages at /give/<org>[/<branch>][/<category>], from
// the branch picker to the summary. The Give button starts the gift (Task 18, giving-gift.spec.ts).
// The e2e stack runs with the `giving` switch on (playwright.config.ts).

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/**
 * Review screenshots (VISUAL-QUALITY-GATE.md): only when GIVING_SCREENS names a folder. Never a
 * baseline, and never run in CI.
 */
async function screen(page: Page, name: string) {
  const dir = process.env.GIVING_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(() => document.fonts.ready);
  // No hover state left behind by the last click.
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: `${dir}/${name}-${width}.png`,
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
  });
}

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/** The site's header is the TipMe logo alone, and its footer steps aside (owner, 19 Nov 2026). */
async function expectLogoOnly(page: Page) {
  const header = page.locator('header.site-header');
  await expect(header).toBeVisible();
  await expect(header.getByRole('link')).toHaveCount(1);
  await expect(header.getByRole('link', { name: 'TipMe home' })).toBeVisible();
  await expect(header.getByRole('button')).toHaveCount(0);
  await expect(header.getByRole('navigation')).toHaveCount(0);
  await expect(header.locator('.site-nav')).toBeHidden();
  await expect(header.locator('.menu-toggle').first()).toBeHidden();
  await expect(page.locator('body > .site-footer')).toBeHidden();
}

/** A verified Pro organisation with branches on and one branch, Ikeja. */
const proWithBranch = () =>
  seedOrganisation({
    plan: 'pro',
    branchesOn: true,
    branches: [{ slug: 'ikeja', name: 'Ikeja', city: 'Lagos' }],
  });

const step = (page: Page, name: string | RegExp) =>
  page.getByRole('main').getByRole('heading', { level: 2, name });

/** Tab forward until `target` has focus: proves it is reachable by keyboard alone. */
async function tabTo(page: Page, target: Locator, most = 40) {
  for (let i = 0; i < most; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('never reached by Tab');
}

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('picker → not sure → category → ₦5,000 → details → summary, with Give ready', async ({
      page,
    }) => {
      const org = await proWithBranch();
      const response = await page.goto(`/give/${org.slug}`);
      expect(response?.status()).toBe(200);
      const main = page.getByRole('main');
      await expect(
        main.getByRole('heading', { level: 1, name: 'Grace Assembly' }),
      ).toBeVisible();
      await expect(main.getByText('Verified', { exact: true })).toBeVisible();
      await expectLogoOnly(page);
      await expect(page).toHaveTitle(/Grace Assembly/);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        'content',
        /noindex/,
      );

      // 1. The branch picker.
      await expect(step(page, 'Which branch are you giving to?')).toBeVisible();
      const branches = main.getByRole('navigation', { name: 'Branches' });
      await expect(branches.getByRole('link')).toHaveCount(1);
      await expect(branches.getByRole('link')).toHaveAttribute(
        'href',
        `/give/${org.slug}/ikeja`,
      );
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '1-picker');

      await main
        .getByRole('button', { name: 'Not sure? Give to Grace Assembly' })
        .click();

      // 2. The categories: the six defaults, as cards.
      const what = step(page, 'What would you like to give towards?');
      await expect(what).toBeVisible();
      await expect(what).toBeFocused();
      const grid = main.getByRole('list', { name: 'Categories' });
      await expect(grid.getByRole('button')).toHaveText([
        'Tithe',
        'Offering',
        'Thanksgiving',
        'Building Project',
        'Welfare',
        'Other',
      ]);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '2-category');
      await grid.getByRole('button', { name: 'Offering' }).click();

      // 3. The amount: the organisation's quick picks, the tip form's keys.
      await expect(
        step(page, 'How much would you like to give?'),
      ).toBeFocused();
      await expect(main.getByText('Offering').first()).toBeVisible();
      await main.getByRole('button', { name: 'Continue' }).click();
      await expect(main.getByRole('alert')).toHaveText(
        'Choose an amount, or type one.',
      );
      await main.getByText('₦5,000', { exact: true }).click();
      await expect(main.getByRole('radio', { name: '₦5,000' })).toBeChecked();
      await expect(main.getByRole('alert')).toHaveCount(0);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '3-amount');
      await main.getByRole('button', { name: 'Continue' }).click();

      // 4. Details: no name while "ask for name" is off; the email is for the receipt only.
      await expect(step(page, 'Anything to add?')).toBeFocused();
      await expect(main.getByLabel(/your name/i)).toHaveCount(0);
      await expect(
        main.getByLabel('Email for your receipt (optional)'),
      ).toBeVisible();
      await expect(main.getByLabel(/phone/i)).toHaveCount(0);
      const share = main.getByRole('checkbox', {
        name: 'Share my contact with Grace Assembly',
      });
      await expect(share).not.toBeChecked();
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '4-details');
      await main.getByRole('button', { name: 'Continue' }).click();

      // 5. The summary.
      await expect(step(page, 'Check your gift')).toBeFocused();
      const summary = main.getByTestId('give-summary');
      await expect(
        summary.getByText('Paying to Grace Assembly · Offering', {
          exact: true,
        }),
      ).toBeVisible();
      // A line never ends on "·": each "· part" keeps together (a no-break space after the dot).
      expect(await summary.locator('.give-summary__to').textContent()).toBe(
        'Paying to Grace Assembly ·\u00a0Offering',
      );
      await expect(summary.getByText('Fee')).toHaveCount(0);
      await expect(summary.locator('dd')).toHaveText(['₦5,000', '₦5,000']);
      await expect(
        summary.getByRole('button', { name: 'Give ₦5,000' }),
      ).toBeEnabled();
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '5-summary');

      // Back keeps what was chosen.
      await main.getByRole('button', { name: 'Back' }).click();
      await main.getByRole('button', { name: 'Back' }).click();
      await expect(main.getByRole('radio', { name: '₦5,000' })).toBeChecked();
    });

    test('a pending organisation’s link says it isn’t taking gifts yet, with no way to give', async ({
      page,
    }) => {
      const org = await seedOrganisation({ status: 'pending' });
      const response = await page.goto(`/give/${org.slug}/offering`);
      expect(response?.status()).toBe(200);
      const main = page.getByRole('main');
      await expect(
        main.getByText('Grace Assembly isn’t taking gifts yet.'),
      ).toBeVisible();
      await expect(main.getByText('Verified', { exact: true })).toHaveCount(0);
      await expect(main.getByRole('radio')).toHaveCount(0);
      await expect(main.getByRole('button', { name: /^Give/ })).toHaveCount(0);
      await expectLogoOnly(page);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '6-not-taking-gifts');
    });
  });
}

test('keyboard alone: picker, category, amount, details and the summary', async ({
  page,
}) => {
  const org = await proWithBranch();
  await page.goto(`/give/${org.slug}`);
  const main = page.getByRole('main');
  await page.locator('body').focus();
  const notSure = main.getByRole('button', {
    name: 'Not sure? Give to Grace Assembly',
  });
  await tabTo(page, notSure);
  await page.keyboard.press('Enter');
  const thanksgiving = main.getByRole('button', { name: 'Thanksgiving' });
  await tabTo(page, thanksgiving);
  await page.keyboard.press('Enter');
  // The keys are one radio group: Tab lands in it, the arrows move along it.
  const first = main.getByRole('radio', { name: '₦2,000' });
  await tabTo(page, first);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(main.getByRole('radio', { name: '₦10,000' })).toBeChecked();
  await tabTo(page, main.getByRole('button', { name: 'Continue' }));
  await page.keyboard.press('Enter');
  const email = main.getByLabel('Email for your receipt (optional)');
  await tabTo(page, email);
  await page.keyboard.type('giver@example.com');
  const share = main.getByRole('checkbox', {
    name: 'Share my contact with Grace Assembly',
  });
  await tabTo(page, share);
  await page.keyboard.press('Space');
  await expect(share).toBeChecked();
  await tabTo(page, main.getByRole('button', { name: 'Continue' }));
  await page.keyboard.press('Enter');
  await expect(
    main
      .getByTestId('give-summary')
      .getByText('Paying to Grace Assembly · Thanksgiving', { exact: true }),
  ).toBeVisible();
  await expect(
    main.getByRole('button', { name: 'Give ₦10,000' }),
  ).toBeEnabled();
});

test('a branch link starts at its categories, and the summary names the branch; a QR visit keeps src=qr only on its links', async ({
  page,
}) => {
  const org = await seedOrganisation({
    plan: 'pro',
    branchesOn: true,
    branches: [{ slug: 'ikeja', name: 'Ikeja', city: 'Lagos' }],
    categories: [
      { slug: 'offering', name: 'Offering', icon: 'gift' },
      { slug: 'youth', name: 'Youth Fund', icon: 'users', branch: 'ikeja' },
    ],
  });
  await page.goto(`/give/${org.slug}?src=qr`);
  const main = page.getByRole('main');
  const ikeja = main
    .getByRole('navigation', { name: 'Branches' })
    .getByRole('link');
  await expect(ikeja).toHaveAttribute('href', `/give/${org.slug}/ikeja?src=qr`);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    new RegExp(`/give/${org.slug}$`),
  );
  await ikeja.click();
  await page.waitForURL(new RegExp(`/give/${org.slug}/ikeja\\?src=qr$`));
  await expect(main.getByText('Ikeja · Lagos')).toBeVisible();
  // Choosing a branch moves focus to the next step's question, as every other step does.
  await expect(
    step(page, 'What would you like to give towards?'),
  ).toBeFocused();
  const grid = main.getByRole('list', { name: 'Categories' });
  // The branch's own category shows at the branch only.
  await expect(grid.getByRole('button')).toHaveText(['Offering', 'Youth Fund']);
  await grid.getByRole('button', { name: 'Offering' }).click();
  await main.getByRole('textbox', { name: /other amount/i }).fill('1,999');
  await main.getByRole('button', { name: 'Continue' }).click();
  await expect(main.getByRole('alert')).toHaveText(
    'The smallest gift is ₦2,000.',
  );
  await main.getByRole('textbox', { name: /other amount/i }).fill('2,500');
  await main.getByRole('button', { name: 'Continue' }).click();
  await main.getByRole('button', { name: 'Continue' }).click();
  await expect(
    main
      .getByTestId('give-summary')
      .getByText('Paying to Grace Assembly · Ikeja · Offering', {
        exact: true,
      }),
  ).toBeVisible();
  await expect(main.getByRole('button', { name: 'Give ₦2,500' })).toBeEnabled();
});

test('a category link starts at the amount; with "ask for name" on there is a name field', async ({
  page,
}) => {
  const org = await seedOrganisation({ askName: true, asksPurpose: true });
  await page.goto(`/give/${org.slug}/other`);
  const main = page.getByRole('main');
  await expect(step(page, 'How much would you like to give?')).toBeVisible();
  await main.getByText('₦2,000', { exact: true }).click();
  await main.getByRole('button', { name: 'Continue' }).click();
  await expect(main.getByLabel('Your name (optional)')).toBeVisible();
  // "Other" asks for a short purpose when the organisation turned it on (§6.3).
  await expect(
    main.getByLabel('What is this gift for? (optional)'),
  ).toBeVisible();
  await main
    .getByLabel('Email for your receipt (optional)')
    .fill('not-an-email');
  await main.getByRole('button', { name: 'Continue' }).click();
  await expect(main.getByRole('alert')).toHaveText(
    'Check the email address, or leave it empty.',
  );
  // Sharing needs an email: ticking the box without one is refused, never silently dropped.
  const email = main.getByLabel('Email for your receipt (optional)');
  await email.fill('');
  const share = main.getByRole('checkbox', {
    name: 'Share my contact with Grace Assembly',
  });
  await share.check();
  await main.getByRole('button', { name: 'Continue' }).click();
  await expect(main.getByRole('alert')).toHaveText(
    'Add your email to share it, or untick the box.',
  );
  await expect(email).toBeFocused();
  await share.uncheck();
  await main.getByRole('button', { name: 'Continue' }).click();
  await expect(step(page, 'Check your gift')).toBeVisible();
});

test('printed codes never break: a deleted category or a closed branch lands on the organisation’s page (G-R33)', async ({
  page,
}) => {
  const org = await seedOrganisation({
    plan: 'pro',
    branchesOn: true,
    branches: [
      { slug: 'ikeja', name: 'Ikeja' },
      { slug: 'yaba', name: 'Yaba', closed: true },
    ],
    categories: [
      { slug: 'offering', name: 'Offering', icon: 'gift' },
      { slug: 'old-fund', name: 'Old Fund', icon: 'star' },
    ],
  });
  // Deleted after verification: its slug row stays taken (ruling G-R31), pointing at nothing.
  await sql(`DELETE FROM giving_categories WHERE id = $1`, [
    org.categories['old-fund'],
  ]);
  const gone = await page.goto(`/give/${org.slug}/old-fund`);
  expect(gone?.status()).toBe(200);
  await expect(step(page, 'Which branch are you giving to?')).toBeVisible();
  // A closed branch keeps an organisation-wide category after it.
  const closed = await page.goto(`/give/${org.slug}/yaba/offering`);
  expect(closed?.status()).toBe(200);
  await expect(step(page, 'How much would you like to give?')).toBeVisible();
  await expect(
    page.getByRole('main').getByText('Offering').first(),
  ).toBeVisible();
});

test('an unknown organisation renders a not-found screen in the page itself, never indexed', async ({
  page,
}) => {
  // The page streams, so the status is already sent (as /@handle); the screen is rendered, not
  // thrown, so it shows without scripts too.
  await page.goto('/give/nobody-here-at-all');
  await expect(
    page.getByRole('main').getByRole('heading', {
      level: 1,
      name: 'We can’t find that organisation.',
    }),
  ).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    /noindex/,
  );
  await expectAccessible(page);
});

test('without scripts, an unknown organisation still shows its not-found screen', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/give/nobody-here-either');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'We can’t find that organisation.',
    }),
  ).toBeVisible();
  await context.close();
});

for (const viewport of [PHONE, DESKTOP]) {
  test(`the look at ${viewport.width}px: Pro shows its whole Studio style (mode and font), Free shows Classic`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const main = page.locator('main.giving-public');
    const background = () =>
      main.evaluate((el) => getComputedStyle(el).backgroundColor);
    const titleFont = () =>
      main
        .getByRole('heading', { level: 1 })
        .evaluate((el) => getComputedStyle(el).fontFamily);

    // Clear: its light bg (#f5f5f7), and Studio Inter everywhere (no display face).
    const clear = await seedOrganisation({ plan: 'pro', studioStyle: 'clear' });
    await page.goto(`/give/${clear.slug}`);
    await look(async () => {
      expect(await background()).toBe('rgb(245, 245, 247)');
      expect(await titleFont()).toMatch(/^"?Studio Inter"?,/);
    });
    await expectAccessible(page);
    await screen(page, '7-pro-clear');

    // Stage is dark by nature: its dark bg (#0f0f12), the site's header on it, and every step
    // still passes contrast, the shared fields included.
    const stage = await seedOrganisation({
      plan: 'pro',
      studioStyle: 'stage',
      branchesOn: true,
      branches: [{ slug: 'ikeja', name: 'Ikeja' }],
    });
    await page.goto(`/give/${stage.slug}`);
    await look(async () => {
      expect(await background()).toBe('rgb(15, 15, 18)');
      expect(
        await page
          .locator('header.site-header')
          .evaluate((el) => getComputedStyle(el).backgroundColor),
      ).toBe('rgb(15, 15, 18)');
    });
    await expect(main).toHaveAttribute('data-mode', 'dark');
    await expectAccessible(page);
    await screen(page, '8-pro-stage-picker');
    await main
      .getByRole('button', { name: 'Not sure? Give to Grace Assembly' })
      .click();
    await expectAccessible(page);
    await main.getByRole('button', { name: 'Offering' }).click();
    await main.getByText('₦5,000', { exact: true }).click();
    await expectAccessible(page);
    await screen(page, '8-pro-stage-amount');
    await main.getByRole('button', { name: 'Continue' }).click();
    await main
      .getByLabel('Email for your receipt (optional)')
      .fill('not-an-email');
    await main.getByRole('button', { name: 'Continue' }).click();
    await expect(main.getByRole('alert')).toBeVisible();
    await expectAccessible(page);
    await main.getByLabel('Email for your receipt (optional)').fill('');
    await main.getByRole('button', { name: 'Continue' }).click();
    await expect(
      main.getByRole('button', { name: 'Give ₦5,000' }),
    ).toBeEnabled();
    await expectAccessible(page);
    await screen(page, '8-pro-stage-summary');

    // Journal: its display face (Source Serif 4) sets the headings.
    const journal = await seedOrganisation({
      plan: 'pro',
      studioStyle: 'journal',
    });
    await page.goto(`/give/${journal.slug}`);
    await look(async () =>
      expect(await titleFont()).toMatch(/^"?Studio Source Serif 4"?,/),
    );
    await expectAccessible(page);

    // Free with a Pro style stored: Classic, the site's paper and DM Serif.
    const free = await seedOrganisation({ plan: 'free', studioStyle: 'stage' });
    await page.goto(`/give/${free.slug}`);
    await expect(main).toHaveAttribute('data-mode', 'light');
    await look(async () => {
      expect(await background()).toBe('rgb(243, 242, 238)');
      expect(await titleFont()).not.toMatch(/Studio/);
    });
  });
}

test('reflows at 320px with no sideways scroll, step by step', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const org = await seedOrganisation({
    plan: 'pro',
    branchesOn: true,
    branches: [{ slug: 'ikeja', name: 'Ikeja' }],
    name: 'The Redeemed Christian Church of God, Covenant Parish',
    quickPicksMinor: ['500000', '2500000', '10000000'],
  });
  await page.goto(`/give/${org.slug}`);
  const main = page.getByRole('main');
  expect(await fits(page)).toBe(true);
  await main.getByRole('button', { name: /^Not sure\? Give to/ }).click();
  expect(await fits(page)).toBe(true);
  await main.getByRole('button', { name: 'Building Project' }).click();
  expect(await fits(page)).toBe(true);
  await main.getByText('₦100,000', { exact: true }).click();
  await main.getByRole('button', { name: 'Continue' }).click();
  expect(await fits(page)).toBe(true);
  await main.getByRole('button', { name: 'Continue' }).click();
  await expect(
    main.getByRole('button', { name: 'Give ₦100,000' }),
  ).toBeVisible();
  expect(await fits(page)).toBe(true);
});
