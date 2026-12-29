import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import { allowClipboard, expectAccessible, readClipboard } from './helpers';
import {
  DEFAULT_CATEGORIES,
  giftsOf,
  seedGift,
  seedOrganisation,
} from './giving-fixtures';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// The redesigned giving page and the giver's receipt (batch 11, approved 27 Dec 2026), behind the
// public_redesign switch. One gift goes through the pretend checkout (PAYMENT_PROVIDER=mock); a
// refusal is answered here. The rules, and when a gift counts as given, are today's (giving-gift.spec,
// gift-receipt.spec). The hold and an unreachable API are in apps/web/test/give-page-render.test.mjs.

test.describe.configure({ timeout: 150_000 });

const LONG =
  'The Redeemed Fellowship of Saint Bartholomew and All Angels, Ogudu-Ojota Parish';
const PURPOSE = 'What would you like to give towards?';
const AMOUNT = 'How much would you like to give?';

const h1 = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { level: 1, name });
const link = (page: Page, name: string) => page.getByRole('link', { name });
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name });
const purpose = (page: Page, name: string) =>
  page.getByRole('group', { name: PURPOSE }).getByRole('radio', { name });
const amount = (page: Page, name: string) =>
  page.getByRole('group', { name: AMOUNT }).getByRole('radio', { name });
const face = (page: Page) => page.locator('.pub .dr-heart');

const settled = async (page: Page) => {
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
};

/** Photos for the review only when GIVE_SCREENS names a folder; never a baseline, never in CI. */
async function photo(page: Page, name: string) {
  const dir = process.env.GIVE_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await settled(page);
    await page.screenshot({
      path: `${dir}/${name}-${width}.png`,
      animations: 'disabled',
      caret: 'hide',
    });
  }
}

/** No partner's name, no sideways scroll at any width, every target 44px, and readable. */
async function sound(page: Page, name: string) {
  const words = (await page.locator('body').innerText()).toLowerCase();
  for (const partner of ['bachs', 'paystack', 'flutterwave', 'monnify'])
    expect(words, name).not.toContain(partner);
  await photo(page, name);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
        `${name} ${width}`,
      )
      .toBe(true);
    const small = await page
      .locator('.pub :is(a, button, label:has(input), .pub-line input):visible')
      .evaluateAll((all) =>
        all
          .filter((one) => one.getBoundingClientRect().height < 43.5)
          .map((one) => one.textContent || one.outerHTML),
      );
    expect(small, `${name} ${width}`).toEqual([]);
  }
  await expectAccessible(page);
}

/** Gives an organisation a made-up logo and cover, drawn in the browser. */
async function pictures(page: Page, organisationId: string) {
  const [logo, cover] = await page.evaluate(() => {
    const draw = (
      width: number,
      height: number,
      paint: (ink: CanvasRenderingContext2D) => void,
    ) => {
      const canvas = Object.assign(document.createElement('canvas'), {
        width,
        height,
      });
      const ink = canvas.getContext('2d')!;
      ink.fillStyle = '#17120a';
      ink.fillRect(0, 0, width, height);
      paint(ink);
      return canvas.toDataURL('image/webp').split(',')[1]!;
    };
    return [
      draw(400, 400, (ink) => {
        ink.fillStyle = '#ffffff';
        ink.fillRect(100, 230, 65, 70);
        ink.fillRect(165, 165, 65, 135);
        ink.fillRect(230, 100, 70, 200);
      }),
      draw(1200, 400, (ink) => {
        ink.fillStyle = '#e0b04a';
        for (let ray = 0; ray < 24; ray += 1) {
          ink.beginPath();
          ink.moveTo(600, 400);
          ink.arc(
            600,
            400,
            900,
            (ray * Math.PI) / 12,
            (ray + 0.5) * (Math.PI / 12),
          );
          ink.fill();
        }
      }),
    ];
  });
  for (const [kind, bytes] of [
    ['logo', logo],
    ['cover', cover],
  ] as const) {
    await sql(
      `INSERT INTO giving_images (organisation_id, kind, version, bytes) VALUES ($1, $2, 1, $3)`,
      [organisationId, kind, Buffer.from(bytes!, 'base64')],
    );
    await sql(
      `UPDATE giving_organisations SET ${kind}_version = 1, ${kind}_path = $2 WHERE id = $1`,
      [organisationId, `/v1/giving-images/${organisationId}/${kind}/1.webp`],
    );
  }
}

const refuse = (page: Page, code: string, status = 409) =>
  page.route('**/v1/gifts', (route) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { code, message: 'Refused', reference: 'r' },
      }),
    }),
  );

test("with the switch off, both are today's pages", async ({ page }) => {
  const org = await seedOrganisation();
  await page.goto(`/give/${org.slug}`);
  await expect(page.locator('main.giving-public')).toBeVisible();
  const { link: receipt } = await seedGift({
    organisationId: org.organisationId,
    categoryId: org.categories['offering']!,
    status: 'successful',
  });
  await page.goto(receipt);
  await expect(page.locator('main.gift-receipt')).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeEach(async ({ context }) => redesignOn(context));
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a gift from a code: one form, the pretend checkout, and a receipt that opens again @mobile', async ({
    page,
  }) => {
    await allowClipboard(page);
    const org = await seedOrganisation({ askName: true });
    await page.goto(`/give/${org.slug}?src=qr`);
    await expect(page.locator('.pub[data-pub="give"]')).toBeVisible();
    await expect(page.locator('header.site-header')).toBeHidden();
    await expect(h1(page, 'Grace Assembly')).toBeVisible();
    await expect(page.getByText('Verified', { exact: true })).toBeVisible();
    await sound(page, 'give');
    // The default purposes sit two to a row on a phone, and the longest word is whole with room to
    // spare: other systems draw the same letters a few pixels wider.
    for (const width of [360, 375, 390, 412]) {
      await page.setViewportSize({ width, height: 844 });
      const spare = await page
        .locator('.pub-purposes label')
        .filter({ hasText: 'Thanksgiving' })
        .evaluate((tile) => {
          const word = document.createRange();
          word.selectNodeContents(tile.querySelector('span')!);
          const { right, height } = word.getBoundingClientRect();
          if (height > 25) return -1;
          const edge = parseFloat(getComputedStyle(tile).paddingRight);
          return tile.getBoundingClientRect().right - edge - right;
        });
      expect(spare, `${width}`).toBeGreaterThanOrEqual(8);
    }
    await purpose(page, 'Offering').check();
    await amount(page, '₦5,000').check();
    await page.getByLabel('Note').fill('For the choir. God bless.');
    await page.getByLabel('From').fill('Example Giver');
    // Sharing is offered once there is an email to share.
    const share = page.getByRole('checkbox', {
      name: /^Grace Assembly can see my email/,
    });
    await expect(share).toHaveCount(0);
    await page.getByLabel('Receipt to').fill('giver.example@example.com');
    await share.check();
    await expect(page.locator('.pub-bar__who')).toHaveText(
      /To Grace Assembly,\s*for Offering/,
    );
    await expect(page.locator('.pub-bar')).not.toContainText(
      'No account needed',
    );
    await sound(page, 'filled');
    await button(page, 'Give ₦5,000').click();
    await page.waitForURL(/\/mock-checkout\/mock_gift_[0-9a-f-]{36}$/);
    const [gift] = await giftsOf(org.organisationId);
    expect(gift).toMatchObject({ status: 'pending', source: 'qr' });
    const [saved] = await sql<{ note: string; giver_name: string }>(
      `SELECT note, giver_name FROM giving_gifts WHERE id = $1`,
      [gift!.giftId],
    );
    expect(saved).toEqual({
      note: 'For the choir. God bless.',
      giver_name: 'Example Giver',
    });
    await button(page, /^Pay by bank transfer/).click();
    await page.waitForURL(new RegExp(`/gift/${gift!.giftId}$`));
    await expect(
      h1(page, 'Thank you for giving to Grace Assembly'),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.pub[data-pub="gift"]')).toBeVisible();
    const slip = page.getByRole('region', { name: 'Your receipt' });
    await expect(slip).toContainText(gift!.reference);
    await expect(slip).toContainText('Paid via TipMe for Grace Assembly.');
    // Nothing the giver wrote is on it.
    await expect(slip).not.toContainText('choir');
    await expect(slip).not.toContainText('giver.example');
    await expect(face(page)).toHaveCount(1);
    await expect(link(page, 'Back to Grace Assembly’s page')).toHaveAttribute(
      'href',
      `/give/${org.slug}`,
    );
    expect(new URL(page.url()).hash).toBe('');
    await button(page, 'Copy receipt link').click();
    await expect(button(page, 'Receipt link copied')).toBeVisible();
    const again = await readClipboard(page);
    const other = await page.context().newPage();
    await other.goto(again);
    await expect(
      h1(other, 'Thank you for giving to Grace Assembly'),
    ).toBeVisible({ timeout: 15_000 });
  });

  test('the organisation’s cover and logo, there and on the receipt @mobile', async ({
    page,
  }) => {
    const org = await seedOrganisation({ name: 'Bright Steps', askName: true });
    await pictures(page, org.organisationId);
    await page.goto(`/give/${org.slug}`);
    const drawn = (of: string) =>
      page
        .locator(`${of} img`)
        .evaluate((img) => (img as HTMLImageElement).naturalWidth);
    await expect.poll(() => drawn('.pub-gcover')).toBe(1200);
    await expect.poll(() => drawn('.pub-who .pub-org')).toBe(400);
    await sound(page, 'cover');
    const { link: receipt } = await seedGift({
      organisationId: org.organisationId,
      categoryId: org.categories['offering']!,
      status: 'successful',
      amountMinor: 500_000,
    });
    await page.goto(receipt);
    await expect.poll(() => drawn('.pub-land .pub-org')).toBe(400);
    await sound(page, 'gift-logo');
  });

  test('what is missing is said all at once, and nothing starts', async ({
    page,
  }) => {
    const org = await seedOrganisation({ asksPurpose: true });
    await page.goto(`/give/${org.slug}`);
    await page.getByLabel('Receipt to').fill('not an email');
    await button(page, 'Give').click();
    // Wherever Enter or the press came from, the first thing to fix takes the focus.
    await expect(purpose(page, 'Tithe')).toBeFocused();
    await expect(page.locator('.pub').getByRole('alert')).toHaveText([
      'Choose what your gift is for.',
      'Choose an amount, or type one.',
      'Check the email address, or leave it empty.',
    ]);
    await sound(page, 'nothing');
    await purpose(page, 'Other').check();
    await page
      .getByLabel('What for', { exact: true })
      .fill('The children’s party');
    await amount(page, 'Other').click();
    const typed = page.getByLabel('Your amount');
    await expect(typed).toBeFocused();
    await typed.fill('5');
    await page.getByLabel('Receipt to').fill('');
    await button(page, 'Give').click();
    await expect(typed).toBeFocused();
    await expect(page.locator('.pub').getByRole('alert')).toHaveText([
      /^The smallest gift is ₦[\d,]+\.$/,
    ]);
    await sound(page, 'small');
    await typed.fill('7,500');
    await expect(button(page, 'Give ₦7,500')).toBeVisible();
    // "Other" says nothing about what it's for, so only who it goes to is said.
    await expect(page.locator('.pub-bar__who')).toHaveText('To Grace Assembly');
    expect(await giftsOf(org.organisationId)).toHaveLength(0);
  });

  test('arrow keys move through the amounts without leaving them', async ({
    page,
  }) => {
    const org = await seedOrganisation();
    await page.goto(`/give/${org.slug}`);
    await amount(page, '₦10,000').focus();
    await page.keyboard.press('ArrowRight');
    await expect(amount(page, 'Other')).toBeChecked();
    await expect(amount(page, 'Other')).toBeFocused();
    await expect(page.getByLabel('Your amount')).toBeVisible();
  });

  test('which branch first, then its own page, and the way back @mobile', async ({
    page,
  }) => {
    const org = await seedOrganisation({
      plan: 'pro',
      branchesOn: true,
      branches: [
        { slug: 'ikeja', name: 'Ikeja', city: 'Lagos' },
        { slug: 'wuse', name: 'Wuse', city: 'Abuja' },
      ],
    });
    await page.goto(`/give/${org.slug}?src=qr`);
    const question = page.getByRole('heading', {
      name: 'Which branch are you giving to?',
    });
    await expect(question).toBeVisible();
    await expect(purpose(page, 'Offering')).toHaveCount(0);
    await sound(page, 'branches');
    await button(page, 'Not sure? Give to Grace Assembly').click();
    await expect(
      page.getByRole('heading', { level: 2, name: 'Give to Grace Assembly' }),
    ).toBeFocused();
    // A look at the branches keeps what was already filled in.
    await purpose(page, 'Offering').check();
    await amount(page, '₦5,000').check();
    await page.getByLabel('Note').fill('For the choir');
    await sound(page, 'not-sure');
    await button(page, 'Choose a branch').click();
    await expect(question).toBeFocused();
    await button(page, 'Not sure? Give to Grace Assembly').click();
    await expect(purpose(page, 'Offering')).toBeChecked();
    await expect(page.getByLabel('Note')).toHaveValue('For the choir');
    await expect(button(page, 'Give ₦5,000')).toBeVisible();
    await button(page, 'Choose a branch').click();
    await page.getByRole('link', { name: /^Ikeja/ }).click();
    await page.waitForURL(`**/give/${org.slug}/ikeja?src=qr`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Give to Grace Assembly' }),
    ).toBeFocused();
    // Next keeps the page just left in the document, hidden.
    await expect(page.locator('.pub-gwhere:visible')).toContainText(
      'Ikeja, Lagos',
    );
    await expect(link(page, 'Another branch')).toHaveAttribute(
      'href',
      `/give/${org.slug}?src=qr`,
    );
    await purpose(page, 'Welfare').check();
    await amount(page, '₦2,000').check();
    await expect(page.locator('.pub-bar__who')).toHaveText(
      /To Grace Assembly, Ikeja,\s*for Welfare/,
    );
    await sound(page, 'branch');
  });

  test('a purpose’s own link says it, and it can be changed', async ({
    page,
  }) => {
    const org = await seedOrganisation();
    await page.goto(`/give/${org.slug}/building-project`);
    await expect(page.locator('.pub-for')).toContainText('Building Project');
    await expect(page.getByRole('group', { name: PURPOSE })).toHaveCount(0);
    await sound(page, 'purpose');
    await button(page, 'Change').click();
    await expect(purpose(page, 'Building Project')).toBeFocused();
    await expect(purpose(page, 'Building Project')).toBeChecked();
  });

  test('a lone purpose is no question; many show six, then the rest', async ({
    page,
  }) => {
    const one = await seedOrganisation({
      categories: [{ slug: 'other', name: 'Other', icon: 'dots' }],
    });
    await page.goto(`/give/${one.slug}`);
    await expect(page.getByRole('group', { name: AMOUNT })).toBeVisible();
    await expect(page.getByRole('group', { name: PURPOSE })).toHaveCount(0);
    await expect(page.locator('.pub-for')).toHaveCount(0);

    const many = await seedOrganisation({
      plan: 'pro',
      categories: [
        ...DEFAULT_CATEGORIES,
        { slug: 'missions', name: 'Missions', icon: 'heart' },
        { slug: 'youth', name: 'Youth', icon: 'gift' },
        { slug: 'media', name: 'Media', icon: 'building' },
      ],
    });
    await page.goto(`/give/${many.slug}`);
    await expect(page.locator('.pub-purposes label')).toHaveCount(6);
    await sound(page, 'lots');
    await button(page, 'Show 3 more').click();
    await expect(page.locator('.pub-purposes label')).toHaveCount(9);
    await expect(purpose(page, 'Missions')).toBeFocused();
  });

  test('a gift that didn’t start: what happened, and what can be done', async ({
    page,
  }) => {
    const org = await seedOrganisation();
    await page.goto(`/give/${org.slug}`);
    await purpose(page, 'Offering').check();
    await amount(page, '₦5,000').check();
    const said = page.locator('.pub-bar .pub-note');

    // Out of reach, then again: the same gift, never a second one.
    const keys: string[] = [];
    const take = async (route: Route) => {
      keys.push(route.request().postDataJSON().idempotencyKey);
      await route.abort();
    };
    await page.route('**/v1/gifts', take);
    await button(page, 'Give ₦5,000').click();
    await expect(said).toContainText('Your gift hasn’t started');
    await sound(page, 'net');
    await button(page, 'Try again · ₦5,000').click();
    await expect.poll(() => keys.length).toBe(2);
    expect(keys[0]).toBe(keys[1]);
    await expect(button(page, 'Try again · ₦5,000')).toBeEnabled();
    await page.unroute('**/v1/gifts', take);

    // It closed while the page was open: gone from the choices, and another is asked for.
    await refuse(page, 'GIVING_CATEGORY_NOT_FOUND', 404);
    await button(page, 'Try again · ₦5,000').click();
    await expect(
      page.getByRole('group', { name: PURPOSE }).getByRole('status'),
    ).toContainText('Offering has closed');
    await expect(purpose(page, 'Offering')).toHaveCount(0);
    await expect(purpose(page, 'Tithe')).toBeFocused();
    await sound(page, 'gone');
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    // Nothing more can be done on this page: a fresh one says how it stands now, and is where the
    // focus goes, with what happened.
    await refuse(page, 'GIVING_NOT_TAKING_GIFTS');
    await purpose(page, 'Tithe').check();
    await button(page, 'Give ₦5,000').press('Enter');
    await expect(said).toContainText('Grace Assembly isn’t taking gifts now');
    const fresh = button(page, 'Refresh the page');
    await expect(fresh).toBeFocused();
    await expect(fresh).toHaveAccessibleDescription(/No money was taken/);
    await expect(button(page, /^Give/)).toHaveCount(0);
    await sound(page, 'stopped');
    expect(await giftsOf(org.organisationId)).toHaveLength(0);
  });

  test('the only purpose closes: said, with nothing taken', async ({
    page,
  }) => {
    const org = await seedOrganisation({
      categories: [{ slug: 'roof', name: 'New roof', icon: 'building' }],
    });
    await page.goto(`/give/${org.slug}`);
    await amount(page, '₦5,000').check();
    await refuse(page, 'GIVING_CATEGORY_NOT_FOUND', 404);
    await button(page, 'Give ₦5,000').click();
    const closed = page.getByRole('heading', { name: 'New roof has closed' });
    await expect(closed).toBeFocused();
    await expect(page.locator('.pub-card')).toContainText('No money was taken');
    await sound(page, 'only-gone');
  });

  test('pressed before the page is ready, Give loses nothing', async ({
    browser,
  }) => {
    const org = await seedOrganisation();
    // As a slow phone has it until its scripts arrive.
    const context = await browser.newContext({ javaScriptEnabled: false });
    await redesignOn(context);
    const page = await context.newPage();
    const address = `/give/${org.slug}/offering?src=qr`;
    await page.goto(address);
    await amount(page, '₦5,000').check();
    await page.getByLabel('Note').fill('For the choir');
    await button(page, 'Give').click();
    await page.getByLabel('Receipt to').press('Enter');
    await expect(page).toHaveURL(new RegExp(`${address.replace('?', '\\?')}$`));
    await expect(page.getByLabel('Note')).toHaveValue('For the choir');
    await context.close();
  });

  test('back from the payment page: ready again, and still the same gift', async ({
    page,
  }) => {
    const org = await seedOrganisation();
    await page.goto(`/give/${org.slug}`);
    await purpose(page, 'Offering').check();
    await amount(page, '₦5,000').check();
    await page.route('**/v1/gifts', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.data.checkoutUrl = 'javascript:void 0';
      await route.fulfill({ response, json: body });
    });
    await button(page, 'Give ₦5,000').click();
    const busy = button(page, 'Opening our payment partner');
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await expect
      .poll(async () => (await giftsOf(org.organisationId)).length)
      .toBe(1);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() =>
      window.dispatchEvent(
        new PageTransitionEvent('pageshow', { persisted: true }),
      ),
    );
    await page.unroute('**/v1/gifts');
    await button(page, 'Give ₦5,000').click();
    await page.waitForURL(/\/mock-checkout\/mock_gift_[0-9a-f-]{36}$/);
    expect(await giftsOf(org.organisationId)).toHaveLength(1);
  });

  test('not taking gifts, and no such organisation', async ({ page }) => {
    const closed = await seedOrganisation({ status: 'pending' });
    await page.goto(`/give/${closed.slug}`);
    await expect(
      h1(page, 'Grace Assembly isn’t taking gifts yet'),
    ).toBeVisible();
    await expect(page.locator('.pub form')).toHaveCount(0);
    await sound(page, 'closed');
    await page.goto('/give/no-such-organisation-here');
    await expect(h1(page, 'We can’t find that organisation')).toBeVisible();
    await expect(link(page, 'Go to TipMe')).toHaveAttribute('href', '/');
    await sound(page, 'lost');
  });

  test('long names, dark, and the organisation’s own style on both pages', async ({
    page,
  }) => {
    const big = await seedOrganisation({
      name: LONG,
      quickPicksMinor: ['5000000', '50000000', '123456700'],
      categories: [
        {
          slug: 'building',
          name: 'New auditorium and children’s wing',
          icon: 'building',
        },
        { slug: 'other', name: 'Other', icon: 'dots' },
      ],
    });
    await page.goto(`/give/${big.slug}`);
    await purpose(page, 'New auditorium and children’s wing').check();
    await amount(page, '₦1,234,567').check();
    await sound(page, 'big');
    await page.emulateMedia({ colorScheme: 'dark' });
    await sound(page, 'big-dark');
    const { link: bigReceipt } = await seedGift({
      organisationId: big.organisationId,
      categoryId: big.categories['building']!,
      status: 'successful',
      amountMinor: 123_456_700,
    });
    await page.goto(bigReceipt);
    await expect(link(page, 'Back to their page')).toBeVisible();
    await sound(page, 'gift-big-dark');
    await page.emulateMedia({ colorScheme: 'light' });

    for (const [style, scheme] of [
      ['linen', 'light'],
      ['stage', 'dark'],
    ] as const) {
      const org = await seedOrganisation({ plan: 'pro', studioStyle: style });
      await page.goto(`/give/${org.slug}`);
      await expect(h1(page, 'Grace Assembly')).toBeVisible();
      await expect(page.locator('.pub')).toHaveCSS('color-scheme', scheme);
      await purpose(page, 'Offering').check();
      await amount(page, '₦5,000').check();
      await sound(page, `give-${style}`);
      const ground = await page
        .locator('.pub')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      const { link: receipt } = await seedGift({
        organisationId: org.organisationId,
        categoryId: org.categories['offering']!,
        status: 'successful',
      });
      await page.goto(receipt);
      await expect(page.locator(`[data-look="${style}"]`)).toBeVisible();
      await expect(page.locator('.pub')).toHaveCSS('background-color', ground);
      await sound(page, `gift-${style}`);
    }
  });

  test('a receipt never says given before it is; failed and refunded say the truth @mobile', async ({
    page,
  }) => {
    const org = await seedOrganisation({
      plan: 'pro',
      branchesOn: true,
      branches: [{ slug: 'ikeja', name: 'Ikeja', city: 'Lagos' }],
    });
    const seed = (status: 'pending' | 'failed' | 'refunded') =>
      seedGift({
        organisationId: org.organisationId,
        categoryId: org.categories['offering']!,
        branchId: org.branches['ikeja']!,
        status,
      });
    const waiting = await seed('pending');
    await page.goto(waiting.link);
    await expect(h1(page, 'Checking your gift')).toBeVisible();
    const slip = page.getByRole('region', { name: 'This gift' });
    await expect(slip).toContainText('Ikeja');
    await expect(slip).not.toContainText('Paid via');
    await sound(page, 'gift-waiting');
    // One region says every change.
    const region = page.locator('[data-status-live]');
    const same = await region.elementHandle();
    await sql(
      `UPDATE giving_gifts SET status = 'successful', verified_at = now() WHERE id = $1`,
      [waiting.giftId],
    );
    await expect(
      h1(page, 'Thank you for giving to Grace Assembly'),
    ).toBeVisible({ timeout: 30_000 });
    expect(await region.evaluate((el, old) => el === old, same)).toBe(true);
    await sound(page, 'gift-paid');
    // Two halves with room between them, in the middle of a computer's screen.
    await expect(page.locator('.pub-two')).toHaveCSS('column-gap', '48px');

    await page.goto((await seed('failed')).link);
    await expect(h1(page, 'This gift didn’t go through')).toBeVisible();
    await expect(link(page, 'Give again')).toHaveAttribute(
      'href',
      `/give/${org.slug}`,
    );
    await expect(
      page.getByText(
        'If money left your account anyway, keep this receipt link and contact TipMe.',
      ),
    ).toBeVisible();
    await expect(face(page)).toHaveCount(0);
    await sound(page, 'gift-failed');

    await page.goto((await seed('refunded')).link);
    await expect(h1(page, 'This gift was refunded')).toBeVisible();
    await expect(page.getByText(/Paid via TipMe/)).toHaveCount(0);
    await expect(face(page)).toHaveCount(0);
    await sound(page, 'gift-refunded');
  });

  test('offline, no answer, too long, half a link and no such gift: nothing is claimed', async ({
    page,
    context,
  }) => {
    const org = await seedOrganisation();
    const { link: receipt } = await seedGift({
      organisationId: org.organisationId,
      categoryId: org.categories['offering']!,
    });
    const carry = page.locator('.pub-carry');
    const alert = page.locator('.pub').getByRole('alert');
    await page.goto(receipt);
    await expect(h1(page, 'Checking your gift')).toBeVisible();
    await context.setOffline(true);
    await expect(alert).toContainText('You’re offline');
    await expect(carry).toHaveAttribute('data-still');
    await sound(page, 'gift-offline');
    await context.setOffline(false);
    await expect(alert).toHaveCount(0);

    const down = (route: Route) =>
      route.fulfill({ status: 503, json: { error: { code: 'INTERNAL' } } });
    await page.route('**/v1/gifts/*/receipt', down);
    await expect(alert).toContainText('Connection lost', { timeout: 30_000 });
    await sound(page, 'gift-drop');
    await page.reload();
    await expect(h1(page, 'We can’t reach TipMe right now')).toBeVisible({
      timeout: 15_000,
    });
    await sound(page, 'gift-noreach');
    await page.unroute('**/v1/gifts/*/receipt', down);
    await button(page, 'Check again').click();
    await expect(h1(page, 'Checking your gift')).toBeVisible();

    await page.clock.install();
    await page.reload();
    await expect(h1(page, 'Checking your gift')).toBeVisible();
    await page.clock.runFor(30 * 60_000);
    await expect(h1(page, 'Still checking')).toBeVisible();
    await sound(page, 'gift-long');
    await button(page, 'Check again').click();
    await expect(h1(page, 'Checking your gift')).toBeVisible();

    const other = await context.newPage();
    await other.goto(`/gift/${randomUUID()}`);
    await expect(h1(other, 'This receipt link is incomplete')).toBeVisible();
    await sound(other, 'gift-cut');
    await other.goto('about:blank');
    await other.goto(`/gift/${randomUUID()}#t=not-a-real-token`);
    await expect(h1(other, 'We couldn’t find this gift')).toBeVisible();
    await sound(other, 'gift-lost');
  });

  test('without JavaScript the receipt says what it needs, and shows nothing half made', async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await redesignOn(context);
    const page = await context.newPage();
    await page.goto(`/gift/${randomUUID()}`);
    await expect(
      h1(page, 'Turn on JavaScript to see your receipt'),
    ).toBeVisible();
    await expect(page.locator('.pub-bone').first()).toBeHidden();
    await context.close();
  });
});
