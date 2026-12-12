import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './helpers';

// The home page's claim form (components/landing/claim-form.tsx). It makes no availability check:
// it cleans the name as they type, shakes on an empty submit, shows a hint under three
// characters, and otherwise goes to /sign-up?handle=<name>, where the live check happens.

const form = (page: Page) => page.locator('form#claim');
const field = (page: Page) => form(page).locator('#handle');
const button = (page: Page) =>
  form(page).getByRole('button', { name: 'Claim it' });
const short = (page: Page) => page.locator('#claimShort');

/** Home, once the claim form has hydrated: before that a click is the plain GET and typing is
 * replaced by the hydrated (empty) field, which made these flaky under repeat. */
async function open(page: Page) {
  await page.goto('/');
  await expect(form(page)).toHaveAttribute('data-ready', 'true');
}

test('an empty submit shakes the field and stays on the page', async ({
  page,
}) => {
  await open(page);
  // The shake class lasts half a second, so note it as it is added rather than poll for it.
  await form(page)
    .locator('.field')
    .evaluate((el) => {
      new MutationObserver(() => {
        if (el.classList.contains('shake')) el.setAttribute('data-shook', '');
      }).observe(el, { attributes: true, attributeFilter: ['class'] });
    });
  await button(page).click();
  await expect(form(page).locator('.field')).toHaveAttribute('data-shook', '');
  await expect(field(page)).toBeFocused();
  await expect(page).toHaveURL(/\/$/);
});

test('two characters show the hint and stay on the page; three clear it', async ({
  page,
}) => {
  await open(page);
  await field(page).fill('ab');
  await button(page).click();
  await expect(short(page)).toHaveText(
    'Use at least 3 letters, numbers or underscores.',
  );
  await expect(short(page)).toHaveAttribute('role', 'status');
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(page).toHaveURL(/\/$/);
  await field(page).fill('abc');
  await expect(short(page)).toBeEmpty();
  await expect(field(page)).not.toHaveAttribute('aria-invalid', 'true');
});

test('Chidi_Cuts goes to sign-up as chidi_cuts', async ({ page }) => {
  await open(page);
  await field(page).fill('Chidi_Cuts');
  await expect(field(page)).toHaveValue('chidi_cuts');
  await button(page).click();
  await expect(page).toHaveURL(/\/sign-up\?handle=chidi_cuts$/);
});

test('what the handle rule refuses is dropped as they type', async ({
  page,
}) => {
  await open(page);
  await field(page).pressSequentially('@Ki-m b!e_2', { delay: 10 });
  await expect(field(page)).toHaveValue('kimbe_2');
});

test('the typed name is remembered and the page uses it', async ({ page }) => {
  await open(page);
  await field(page).fill('Remembered_Name');
  // Cleaned (so stored) before the reload.
  await expect(field(page)).toHaveValue('remembered_name');
  await page.reload();
  await expect(form(page)).toHaveAttribute('data-ready', 'true');
  await expect(field(page)).toHaveValue('remembered_name');
  await expect(page.locator('#claimHint')).toContainText(
    'Welcome back, @remembered_name',
  );
});

test('typing makes no availability request: that check stays on sign-up', async ({
  page,
}) => {
  const checks: string[] = [];
  page.on('request', (request) => {
    if (/handle|username|available/i.test(new URL(request.url()).pathname))
      checks.push(request.url());
  });
  await open(page);
  await field(page).pressSequentially('chidi', { delay: 20 });
  await page.waitForTimeout(800);
  expect(checks).toEqual([]);
});

test('a name typed before the page’s script arrives is kept once it does', async ({
  page,
}) => {
  // A slow phone: the field is there before the script. Hold the script back, type, then let it in.
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await field(page).fill('Early_Bird');
  release();
  await expect(form(page)).toHaveAttribute('data-ready', 'true', {
    timeout: 30_000,
  });
  await expect(field(page)).toHaveValue('early_bird');
  await expect(page.locator('#claimHint')).toHaveText(
    'Scroll down. The page is already using your name.',
  );
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the form is a plain GET to sign-up with the typed name', async ({
    page,
  }) => {
    await page.goto('/');
    await field(page).fill('plain_name');
    await button(page).click();
    await expect(page).toHaveURL(/\/sign-up\?handle=plain_name$/);
  });
});

test('on a phone the field, the hint and the button stay on the screen @mobile', async ({
  page,
}) => {
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    for (const part of [field(page), button(page)]) {
      const box = (await part.boundingBox())!;
      expect(box.x, `${width}px`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${width}px`).toBeLessThanOrEqual(width);
    }
    expect((await button(page).boundingBox())!.height).toBeGreaterThanOrEqual(
      44,
    );
  }
});

test('the claim form has no accessibility violations, with the hint shown', async ({
  page,
}) => {
  await open(page);
  await field(page).fill('ab');
  await button(page).click();
  await expect(short(page)).not.toBeEmpty();
  await expectAccessible(page);
});
