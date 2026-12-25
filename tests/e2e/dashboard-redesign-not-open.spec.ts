import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { redesignOn } from './redesign-preview';

// A person's page that isn't open, redesigned (batch 5, approved 25 Dec 2026).

test.slow();

const title = (page: Page) =>
  page.getByRole('heading', { name: 'This page isn’t open right now' });
/** What the page says, without the site's own frame. */
const words = (page: Page) => page.locator('.pub-main').innerText();

/** The phone's share list, answered here: what it was handed is kept on the window. */
const shareList = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: (data: unknown) => {
        (window as unknown as { shared: unknown }).shared = data;
        return Promise.resolve();
      },
    });
  });

test('an unknown page and a private one say the same, and never the name @mobile', async ({
  page,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo, { live: false });
  await page.context().clearCookies();
  await redesignOn(page);
  await page.goto('/@nobody_has_this_name');
  await expect(title(page)).toBeVisible();
  const unknown = await words(page);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page);

  await page.goto(`/@${handle}`);
  await expect(title(page)).toBeVisible();
  expect(await words(page)).toBe(unknown);
  expect(unknown).not.toContain(handle);
});

test('“Check the name” opens the page they meant; “Let them know” only opens the share list', async ({
  page,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  await page.context().clearCookies();
  await redesignOn(page);
  await shareList(page);
  await page.goto('/@nobody_has_this_name');
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') sent.push(request.url());
  });
  await page.getByRole('button', { name: 'Let them know' }).click();
  expect(
    await page.evaluate(
      () => (window as unknown as { shared: unknown }).shared,
    ),
  ).toEqual({
    text: 'I tried to tip you on TipMe, but your page didn’t open.',
  });
  expect(sent.filter((url) => !/analytics|events|vitals/.test(url))).toEqual(
    [],
  );

  const name = page.getByLabel('Check the name');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(
    page.getByText('Enter their username, like adaeze.'),
  ).toBeVisible();
  await expectAccessible(page);
  await name.fill(`@${handle}`);
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page).toHaveURL(new RegExp(`/@${handle}$`));
  await expect(title(page)).toHaveCount(0);
});

test('from a printed code there is no name to check', async ({ page }) => {
  await redesignOn(page);
  await page.goto('/@nobody_has_this_name?src=qr');
  await expect(title(page)).toBeVisible();
  await expect(page.getByLabel('Check the name')).toHaveCount(0);
  await expect(page.getByText(/mistyped/)).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Let them know' }),
  ).toBeVisible();
  await expectAccessible(page);
});

test('with the redesign off, it is today’s screen', async ({ page }) => {
  await page.goto('/@nobody_has_this_name');
  await expect(
    page.getByRole('heading', { name: 'This page isn’t available right now' }),
  ).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
});
