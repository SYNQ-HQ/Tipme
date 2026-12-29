import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  accountOf,
  seedAgreement,
  seedBusiness,
  seedMember,
} from './business-fixtures';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import {
  LONG_NAME,
  startStack,
  type Mode,
  type Stack,
} from './profile-fixtures';
import { redesignOn } from './redesign-preview';

// The redesigned tip page (batch 5, approved 25 Dec 2026): a person's, a campaign's and a staff
// member's. Only the drawing is new: amounts, the quote and checkout are the tip form's own, and
// every payment here is the pretend provider's.

test.slow();

type TestInfo = Parameters<typeof signUpRecipient>[1];

/** Someone who only opened the link: signed out, in their own browser. */
async function supporter(browser: Browser) {
  const context = await browser.newContext();
  await redesignOn(context);
  return context.newPage();
}
const pub = (page: Page) => page.locator('.pub');
const tip = (page: Page) =>
  page.locator('.pub-bar').getByRole('button', { name: /^Tip/ });
const refuse = (page: Page, path: string, code: string, status = 409) =>
  page.route(`**/v1/${path}`, (route) =>
    route.fulfill({
      status,
      json: { error: { code, message: 'x', requestId: 'x' } },
    }),
  );
const open = async (page: Page, path: string) => {
  await expect(async () => {
    await page.goto(path);
    await expect(pub(page).getByRole('heading', { level: 1 })).toBeVisible({
      timeout: 2000,
    });
  }).toPass({ timeout: 20_000 });
  // Pressed only once the form is alive: a radio answers a click before that too.
  await page.waitForLoadState('networkidle');
};

test('someone says why, chooses their own amount and goes to pay exactly that @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  await sql(
    `UPDATE profiles SET display_name = 'Adaeze Okon' WHERE handle_lower = $1`,
    [handle],
  );
  const guest = await supporter(browser);
  await open(guest, `/@${handle}`);
  await expect(
    guest.getByRole('heading', { level: 1, name: 'Adaeze Okon' }),
  ).toBeVisible();
  // TipMe's logo alone at the top (19 Nov 2026).
  await expect(guest.locator('header.site-header')).toBeHidden();
  await expect(guest.locator('body > .site-footer')).toBeHidden();
  await expect(tip(guest)).toHaveText('Tip ₦2,000');
  // Paid on the partner's page here, where TipMe can't say it (approved 27 Dec 2026).
  await expect(
    guest
      .locator('.pub-bar')
      .getByText('If it’s refunded, TipMe keeps its 5% fee.'),
  ).toBeVisible();
  await expect(guest.locator('.pub-bar')).not.toContainText(
    'No account needed',
  );
  await expectAccessible(guest);

  // The message comes before the amounts; asking to show it appears only with one.
  const message = guest.getByLabel('Your message, if you like');
  const say = await message.boundingBox();
  const amounts = await guest
    .getByRole('group', { name: 'Choose an amount' })
    .boundingBox();
  expect(say!.y).toBeLessThan(amounts!.y);
  const mayShow = guest.getByLabel(/^Adaeze may show this on their page/);
  await expect(mayShow).toHaveCount(0);
  await message.fill('You fixed my hair an hour before my wedding.');
  await expect(guest.getByText('44 of 280')).toBeVisible();
  await mayShow.check();
  await guest.getByLabel('For', { exact: true }).selectOption('great_service');
  await guest.getByLabel('From', { exact: true }).fill('Ngozi');

  // Below the page's own minimum nothing is asked of our API.
  let quotes = 0;
  guest.on('request', (r) => {
    if (r.url().endsWith('/v1/tip-quotes') && r.method() === 'POST') quotes++;
  });
  await guest.getByRole('radio', { name: 'Other' }).click();
  const own = guest.getByLabel('Your amount');
  await expect(own).toBeFocused();
  await expect(
    guest.getByText('₦2,000 or more.', { exact: true }),
  ).toBeVisible();
  await own.fill('1500');
  await own.blur();
  await tip(guest).click();
  await expect(
    guest.getByRole('alert').filter({ hasText: '₦2,000' }),
  ).toBeVisible();
  await expect(own).toBeFocused();
  expect(quotes).toBe(0);

  await own.fill('7500');
  await own.blur();
  await expect(tip(guest)).toHaveText('Tip ₦7,500');
  const sent = guest.waitForRequest(
    (r) => r.url().endsWith('/v1/tip-intents') && r.method() === 'POST',
  );
  await tip(guest).click();
  expect((await sent).postDataJSON()).toMatchObject({
    message: 'You fixed my hair an hour before my wedding.',
    noteMayShow: true,
    purpose: 'great_service',
    payerDisplayLabel: 'Ngozi',
  });
  await guest.waitForURL(/\/mock-checkout\/mock_pay_/);
  await expect(guest.getByText('NGN 7,500.00').first()).toBeVisible();
  await guest.context().close();
});

test('every answer that isn’t a payment offers the right way on @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  await open(page, '/@ada');
  await refuse(page, 'tip-intents', 'DEPENDENCY_UNAVAILABLE', 503);
  await tip(page).click();
  const said = pub(page).getByRole('alert');
  await expect(said).toContainText('Not sent yet');
  await expect(said).toContainText('Our payment partner is unavailable');
  // Trying again says what will be sent, the amount chosen since included.
  const again = page.getByRole('button', { name: /^Try again/ });
  await expect(again).toHaveText('Try again · ₦2,000');
  await expect(again).toBeEnabled();
  await page.getByRole('radio', { name: '5,000 NGN' }).check({ force: true });
  await expect(again).toHaveText('Try again · ₦5,000');
  await expectAccessible(page);

  // Paused at the place this page is for: refused before paying, with no reason.
  await page.unroute('**/v1/tip-intents');
  await refuse(page, 'tip-intents', 'TIPS_PAUSED_HERE');
  await again.click();
  await expect(said).toContainText(
    'This person isn’t taking tips here right now. Nothing was charged.',
  );

  await page.unroute('**/v1/tip-intents');
  await open(page, '/@ada');
  await refuse(page, 'tip-quotes', 'VALIDATION_FAILED', 400);
  await tip(page).click();
  await expect(pub(page).getByText('Ada’s amounts have changed')).toBeVisible();
  await page.unroute('**/v1/tip-quotes');
  await page.getByRole('button', { name: 'Refresh the page' }).click();
  await expect(tip(page)).toHaveText('Tip ₦2,000');
});

test('a payment nobody can confirm: the tip can’t be changed, and after a few minutes the same one is asked about @mobile', async ({
  page,
}) => {
  await page.clock.install();
  await redesignOn(page);
  await open(page, '/@ada');
  const keys: (string | undefined)[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/v1/tip-intents') && r.method() === 'POST')
      keys.push(r.headers()['idempotency-key']);
  });
  await refuse(page, 'tip-intents', 'PROVIDER_OUTCOME_UNKNOWN', 503);
  await tip(page).click();
  await expect(pub(page).getByText('Don’t tip again yet')).toBeVisible();
  await expect(tip(page)).toBeDisabled();
  // Another amount, message or name would be a second payment.
  await expect(page.getByRole('radio', { name: '5,000 NGN' })).toBeDisabled();
  await expect(page.getByRole('radio', { name: 'Other' })).toBeDisabled();
  await expect(page.getByLabel('Your message, if you like')).toBeDisabled();
  await expect(page.getByLabel('From', { exact: true })).toBeDisabled();
  await expectAccessible(page);
  await expect(page.locator('.dr-heart')).toHaveCount(0);

  const check = page.getByRole('button', { name: 'Check again' });
  await page.clock.fastForward('02:50');
  await expect(check).toHaveCount(0);
  await page.clock.fastForward('00:15');
  await expect(check).toBeEnabled();
  await expect(pub(page)).toContainText('it’s the same tip');
  await expectAccessible(page);
  // Still not known: another wait.
  await check.click();
  await expect(tip(page)).toBeDisabled();
  await page.clock.fastForward('03:05');

  // No answer to the question is not "you haven't paid": it is asked again, whenever they like.
  await page.unroute('**/v1/tip-intents');
  await page.route('**/v1/tip-intents', (route) => route.abort());
  await check.click();
  await expect(pub(page)).toContainText('We couldn’t reach TipMe to check');
  await expect(pub(page)).not.toContainText('You haven’t paid anything');
  await expect(page.getByRole('radio', { name: '5,000 NGN' })).toBeDisabled();
  await page.unroute('**/v1/tip-intents');
  await check.click();
  await page.waitForURL(/\/mock-checkout\/mock_pay_/);
  await expect(page.getByText('NGN 2,000.00').first()).toBeVisible();
  expect(keys.length).toBeGreaterThanOrEqual(4);
  expect(new Set(keys).size).toBe(1);
});

test('a payment found to be over frees the form for a new tip', async ({
  page,
}) => {
  await page.clock.install();
  await redesignOn(page);
  await open(page, '/@ada');
  await refuse(page, 'tip-intents', 'PROVIDER_OUTCOME_UNKNOWN', 503);
  const first = page.waitForRequest('**/v1/tip-intents');
  await tip(page).click();
  const key = (await first).headers()['idempotency-key'];
  await expect(tip(page)).toBeDisabled();
  await page.clock.fastForward('03:05');
  await page.unroute('**/v1/tip-intents');
  await refuse(page, 'tip-intents', 'TIP_NOT_PAYABLE');
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(pub(page)).toContainText(
    'That payment can’t go ahead any more. You can tip again.',
  );
  await page.unroute('**/v1/tip-intents');
  await page.getByRole('radio', { name: '5,000 NGN' }).check({ force: true });
  const next = page.waitForRequest('**/v1/tip-intents');
  await page.getByRole('button', { name: 'Tip ₦5,000' }).click();
  expect((await next).headers()['idempotency-key']).not.toBe(key);
  await page.waitForURL(/\/mock-checkout\/mock_pay_/);
});

test('offline, the tip waits and is sent once the connection is back', async ({
  page,
  context,
}) => {
  await redesignOn(page);
  await open(page, '/@ada');
  await context.setOffline(true);
  await tip(page).click();
  await expect(pub(page).getByRole('alert')).toContainText(
    'You’re offline. Connect to the internet and we’ll send your tip. You haven’t paid anything.',
  );
  await context.setOffline(false);
  await page.waitForURL(/\/mock-checkout\/mock_pay_/);
});

test('a page is reported from its foot, and Cancel goes back there @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  await open(page, '/@ada');
  const report = page.getByRole('button', { name: 'Report this page' });
  await report.click();
  const why = page.getByLabel('What’s wrong with this page?');
  await expect(why).toBeFocused();
  await expect(why).toBeInViewport();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(report).toBeFocused();
  await report.click();
  await page.route('**/v1/profiles/*/report', (route) =>
    route.fulfill({
      status: 503,
      json: {
        error: { code: 'DEPENDENCY_UNAVAILABLE', message: 'x', requestId: 'x' },
      },
    }),
  );
  await why.selectOption('scam');
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(
    page.getByText('We couldn’t send the report. Please try again.'),
  ).toBeVisible();
  await page.unroute('**/v1/profiles/*/report');
  await page.route('**/v1/profiles/*/report', (route) =>
    route.fulfill({ status: 201, json: { data: { ok: true } } }),
  );
  await page
    .locator('.pub-report')
    .getByRole('button', { name: 'Try again' })
    .click();
  await expect(
    page.getByText('Thank you. TipMe will review this page.'),
  ).toBeFocused();
});

test('a campaign’s page says what it is for, and the tip is the person’s @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  const { profileId } = await accountOf(who.email);
  await sql(
    `UPDATE profiles SET display_name = 'Adaeze Okon', plan = 'pro' WHERE id = $1`,
    [profileId],
  );
  await sql(
    `INSERT INTO campaigns (id, profile_id, name, slug, page_on, headline, description, cover_design)
     VALUES (gen_random_uuid(), $1, 'Chair', 'chair', true, 'A new chair for the salon', 'The old one has done twelve years.', 'harmattan')`,
    [profileId],
  );
  const guest = await supporter(browser);
  await open(guest, `/@${who.handle}/chair`);
  await expect(
    guest.getByRole('heading', { level: 2, name: 'A new chair for the salon' }),
  ).toBeVisible();
  await expect(guest.getByText('Tips go to Adaeze.')).toBeVisible();
  await expect(
    guest.getByRole('link', { name: 'See Adaeze’s main page' }),
  ).toHaveAttribute('href', `/@${who.handle}`);
  // A Pro page never carries TipMe's own invitation.
  await expect(
    guest.getByRole('link', { name: 'Get your own page' }),
  ).toHaveCount(0);
  await expectAccessible(guest);
  const sent = guest.waitForRequest(
    (r) => r.url().endsWith('/v1/tip-intents') && r.method() === 'POST',
  );
  await tip(guest).click();
  expect((await sent).postDataJSON()).toMatchObject({ campaign: 'chair' });
  await guest.context().close();
});

test('at a business the agreed share is told before paying, and the tip says where @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo as TestInfo);
  const { userId, profileId } = await accountOf(who.email);
  const business = await seedBusiness({
    owner: userId,
    name: 'Mama Put',
    locations: [{ slug: 'yaba', name: 'Yaba' }],
  });
  const { memberId } = await seedMember({
    locationId: business.locations[0]!.id,
    profileId,
    shownName: 'Ime Udo',
  });
  await seedAgreement({ memberId, proposedByUser: userId, businessBps: 2000 });
  const guest = await supporter(browser);
  await open(guest, `/b/${business.slug}/yaba/${who.handle}`);
  await expect(
    guest.getByRole('heading', { level: 1, name: 'Ime Udo at Mama Put' }),
  ).toBeVisible();
  await expect(guest.getByTestId('tip-share')).toHaveText(
    'Of what Ime Udo receives, they keep 80% and 20% goes to Mama Put.',
  );
  await expect(
    guest
      .locator('.pub-bar')
      .getByText('If it’s refunded, TipMe keeps its 5% fee.'),
  ).toBeVisible();
  await expect(
    guest.getByRole('link', { name: 'Someone else at Yaba' }),
  ).toHaveAttribute('href', `/b/${business.slug}/yaba`);
  await expectAccessible(guest);
  const sent = guest.waitForRequest(
    (r) => r.url().endsWith('/v1/tip-intents') && r.method() === 'POST',
  );
  await tip(guest).click();
  expect((await sent).postDataJSON()).toMatchObject({
    businessMemberId: memberId,
  });
  await guest.context().close();
});

test('with the switch off, today’s page is untouched', async ({ page }) => {
  await page.goto('/@ada');
  await expect(page.locator('.profile-page')).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
  await expect(
    page.getByText('Add a message, reason or your name'),
  ).toBeVisible();
  const sheets = await page.evaluate(() =>
    [...document.styleSheets].some((sheet) => {
      try {
        return [...sheet.cssRules].some((r) => r.cssText.startsWith('.pub'));
      } catch {
        return false;
      }
    }),
  );
  expect(sheets).toBe(false);
});

test.describe('in each payment state', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(150_000);
  const stacks = new Map<Mode, Stack>();
  const at = async (mode: Mode, path: string, page: Page) => {
    let stack = stacks.get(mode);
    if (!stack) {
      stack = await startStack(mode, { redesign: true });
      stacks.set(mode, stack);
    }
    await page.goto(`${stack.origin}${path}`);
    await page.getByRole('heading', { level: 1 }).waitFor();
  };
  test.afterAll(async () => {
    await Promise.all([...stacks.values()].map((s) => s.stop()));
  });

  test('no tips yet: closed, and a person still setting up @mobile', async ({
    page,
  }) => {
    await at('closed', '/@kemi', page);
    await expect(
      page.getByRole('heading', { name: 'Tips open soon on Kemi’s page' }),
    ).toBeVisible();
    await expect(tip(page)).toHaveCount(0);
    await expectAccessible(page);
    await at('live', '/@waiting', page);
    await expect(
      page.getByRole('heading', { name: 'Kemi can’t take tips just yet' }),
    ).toBeVisible();
    await expect(tip(page)).toHaveCount(0);
  });

  test('long names, many amounts and the dark fit every width', async ({
    page,
  }) => {
    for (const path of [
      '/@longname',
      '/@widename',
      '/@eightkeys',
      '/@tallpage',
    ]) {
      await at('live', path, page);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        for (const width of [320, 390, 768, 1280]) {
          await page.setViewportSize({ width, height: 800 });
          expect(await fitsViewport(page), `${path} ${width}`).toBe(true);
          const cut = await page.evaluate(() =>
            [...document.querySelectorAll('.pub-amounts__row span')]
              .filter((s) => {
                const key = s.parentElement!.getBoundingClientRect();
                const word = s.getBoundingClientRect();
                return word.left < key.left || word.right > key.right;
              })
              .map((s) => s.textContent),
          );
          expect(cut, `${path} ${width}`).toEqual([]);
        }
        await expectAccessible(page);
      }
    }
    await at('live', '/@longname', page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG_NAME);
  });

  test('a page with a Page Studio design keeps its own look', async ({
    page,
  }) => {
    await at('live', '/@styleclear', page);
    await expect(page.locator('.studio[data-style="clear"]')).toBeVisible();
    await expect(page.locator('.pub')).toHaveCount(0);
    // Classic with every choice at its default is the standard page, so it is redesigned.
    await at('live', '/@classicplain', page);
    await expect(page.locator('.pub[data-pub="tip"]')).toBeVisible();
  });
});
