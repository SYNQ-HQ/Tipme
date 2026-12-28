import { expect, test, type Page } from '@playwright/test';
import { EMBED_V1_SRI } from '../../apps/web/src/lib/embed/embed-version';
import {
  expectDevelopersAccessible,
  overview,
  signedIn,
  stub,
} from './developer-stubs';
import { allowClipboard, fitsViewport, readClipboard } from './helpers';
import { sql } from './ops-helpers';
import { posterOn } from './poster-preview';
import { WEB_ORIGIN } from './stack';

// Button & links (public API step 7, board B1, plan Task 7): behaviour and accessibility. How it
// looks is checked by eye on the PR's photos. The overview is answered by the test
// (developer-stubs.ts); the page is a real signed-up one.

const BUILDER = '/dashboard/developers/button';
// The summary over the fields (Next's route announcer is an alert too).
const marked = (page: Page) => page.locator('.dpd').getByRole('alert');
const copyCard = (page: Page) => page.getByRole('region', { name: 'Copy it' });

test.describe('button & links', () => {
  test.beforeEach(async ({ context, page }) => {
    await posterOn(context);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('closed: Soon., and My QR has no link here', async ({
    page,
  }, testInfo) => {
    await stub(page, { overview: 404 });
    await signedIn(page, testInfo);
    await page.goto(BUILDER);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Soon.' }),
    ).toBeVisible();
    await page.goto('/dashboard/qr');
    await expect(
      page.getByRole('button', { name: 'Print card' }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Tip button for your website' }),
    ).toHaveCount(0);
  });

  test('a sixth tab with no Test/Live switch; the script snippet copies exactly', async ({
    page,
  }, testInfo) => {
    await allowClipboard(page);
    await stub(page, { overview: overview() });
    const handle = await signedIn(page, testInfo);
    await page.goto('/dashboard/developers');
    await page
      .getByRole('navigation', { name: 'Developers' })
      .getByRole('link', { name: 'Button & links' })
      .click();
    await expect(page).toHaveURL(new RegExp(`${BUILDER}$`));
    await expect(
      page.getByRole('heading', { level: 1, name: 'Button & links' }),
    ).toBeVisible();
    await expect(page.getByRole('group', { name: 'Mode' })).toHaveCount(0);
    await expect(
      page.getByText(
        'No keys and no test mode: the button opens your real tip page, so tips through it are real.',
      ),
    ).toBeVisible();
    // The preview is the real button.
    const preview = page.getByRole('group', {
      name: 'Preview of the classic button on a light website',
    });
    await expect(preview.getByRole('link')).toHaveAttribute(
      'href',
      `/@${handle}`,
    );
    const code = copyCard(page).locator('pre code');
    await expect(code).toContainText(`data-tipme="${handle}"`);
    await expect(code).toContainText(`integrity="${EMBED_V1_SRI}"`);
    const snippet = await code.textContent();
    const copyButton = copyCard(page).getByRole('button', { name: 'Copy' });
    await copyButton.focus();
    await page.keyboard.press('Enter');
    // Said aloud, and the button stays where the keyboard left it.
    await expect(copyCard(page).getByRole('status')).toHaveText(
      'Copied. Paste it into your site’s HTML.',
    );
    await expect(
      copyCard(page).getByRole('button', { name: /^Copied/ }),
    ).toBeFocused();
    expect(await readClipboard(page)).toBe(snippet);
    expect(snippet).toContain(`<script src="${WEB_ORIGIN}/embed/v1.js"`);
    // Copied goes after 3 seconds; the button is Copy again, still focused.
    await expect(
      page.getByText('Copied. Paste it into your site’s HTML.'),
    ).toHaveCount(0, { timeout: 5_000 });
    await expect(copyButton).toBeFocused();
    await expectDevelopersAccessible(page);
  });

  test('keyboard: style, colour and the tabs; the badge iframe and the card', async ({
    page,
  }, testInfo) => {
    await stub(page, { overview: overview() });
    const handle = await signedIn(page, testInfo);
    await page.goto(BUILDER);
    await page.getByRole('button', { name: 'Small badge' }).focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('button', { name: 'Small badge' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Black' }).focus();
    await page.keyboard.press('Space');
    const script = copyCard(page).getByRole('tab', { name: 'Script' });
    await script.focus();
    await page.keyboard.press('ArrowRight');
    const iframe = copyCard(page).getByRole('tab', { name: 'Iframe' });
    await expect(iframe).toBeFocused();
    await expect(iframe).toHaveAttribute('aria-selected', 'true');
    const code = copyCard(page).locator('pre code');
    await expect(code).toContainText(
      `src="${WEB_ORIGIN}/embed/${handle}?style=badge&amp;colour=black"`,
    );
    await expect(code).toContainText('width="200" height="80"');
    await expect(code).toContainText(
      'sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin"',
    );
    // The card: its amounts, the dark site, at least one amount.
    await page.getByRole('button', { name: 'Inline card' }).click();
    await page.getByRole('button', { name: 'Dark site' }).click();
    const preview = page.getByRole('group', {
      name: 'Preview of the inline card on a dark website',
    });
    await expect(
      preview.getByText('Liked this? Say thanks with a tip.'),
    ).toBeVisible();
    for (const amount of ['₦2,000', '₦5,000', '₦10,000'])
      await page.getByRole('checkbox', { name: amount }).uncheck();
    await expect(page.getByText('Pick at least one amount.')).toBeVisible();
    await expect(marked(page)).toHaveText('Check the field marked below.');
    await expect(
      copyCard(page).getByRole('button', { name: 'Copy' }),
    ).toBeDisabled();
    // The tip link never carries the card's amounts: it can still be copied.
    await copyCard(page).getByRole('tab', { name: 'Tip link' }).click();
    await expect(
      copyCard(page).getByRole('button', { name: 'Copy' }),
    ).toBeEnabled();
    await copyCard(page).getByRole('tab', { name: 'Iframe' }).click();
    await page.getByRole('checkbox', { name: '₦5,000' }).check();
    await expect(code).toContainText('amounts=5000"');
    await expectDevelopersAccessible(page);
  });

  test('a tip link with an amount and a tag; the fields say what is wrong', async ({
    page,
  }, testInfo) => {
    await stub(page, { overview: overview() });
    const handle = await signedIn(page, testInfo);
    await page.goto(BUILDER);
    await copyCard(page).getByRole('tab', { name: 'Tip link' }).click();
    await page.getByLabel('Start on an amount in naira (optional)').fill('500');
    await page.getByLabel('Source tag (optional)').fill('Menu page!');
    await expect(
      page.getByText(
        'Tips on your page start at ₦2,000. Enter ₦2,000 or more.',
      ),
    ).toBeVisible();
    await expect(
      page.getByText('Use letters, numbers and dashes only, like menu-page.'),
    ).toBeVisible();
    await expect(marked(page)).toHaveText('Check the 2 fields marked below.');
    // The script never carries the amount or the tag: it can still be copied.
    await copyCard(page).getByRole('tab', { name: 'Script' }).click();
    await expect(
      copyCard(page).getByRole('button', { name: 'Copy' }),
    ).toBeEnabled();
    await copyCard(page).getByRole('tab', { name: 'Tip link' }).click();
    await expect(
      copyCard(page).getByRole('button', { name: 'Copy' }),
    ).toBeDisabled();
    await page
      .getByLabel('Start on an amount in naira (optional)')
      .fill('5,000');
    await page.getByLabel('Source tag (optional)').fill('menu');
    await expect(copyCard(page).locator('.blurl')).toHaveText(
      `${WEB_ORIGIN}/@${handle}?amount=5000&src=menu`,
    );
    await expect(marked(page)).toHaveCount(0);
  });

  test('from My QR: the QR tab, a way back, the code for the link', async ({
    page,
  }, testInfo) => {
    await stub(page, { overview: overview() });
    const handle = await signedIn(page, testInfo);
    await page.goto('/dashboard/qr');
    // The Pro designs arrive after the page and push the link down, so a press can miss it.
    await expect(page.locator('.dpq-lk').first()).toBeVisible();
    await page
      .getByRole('link', { name: 'Tip button for your website' })
      .click();
    await expect(page).toHaveURL(new RegExp(`${BUILDER}\\?from=qr&tab=qr$`));
    await expect(
      copyCard(page).getByRole('tab', { name: 'QR code' }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.getByRole('img', {
        name: `QR code for ${WEB_ORIGIN}/@${handle}?src=qr`,
      }),
    ).toBeVisible();
    // Without a tag of its own the code counts as a QR scan, as My QR's does; a tag replaces it.
    await page.getByLabel('Source tag (optional)').fill('table-4');
    await expect(
      page.getByRole('img', {
        name: `QR code for ${WEB_ORIGIN}/@${handle}?src=table-4`,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Open in My QR' }),
    ).toHaveAttribute('href', '/dashboard/qr');
    await page
      .locator('.dpd')
      .getByRole('link', { name: 'My QR', exact: true })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/qr$/);
  });

  test('a page not taking tips, no page live, and a read that failed', async ({
    page,
  }, testInfo) => {
    await stub(page, { overview: overview() });
    const handle = await signedIn(page, testInfo);
    let answer: 'closed' | 'fail' = 'closed';
    await page.route(`**/v1/profiles/${handle}`, async (route) => {
      if (answer === 'fail') return route.fulfill({ status: 500 });
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({
        response,
        json: { data: { ...body.data, acceptingTips: false } },
      });
    });
    await page.goto(BUILDER);
    await expect(
      page.getByText('Your page isn’t taking tips right now.'),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Open my page settings' }),
    ).toHaveAttribute('href', '/dashboard/settings');
    answer = 'fail';
    await page.reload();
    await expect(page.getByText('Button & links didn’t load.')).toBeVisible();
    await sql(
      `UPDATE profiles SET page_state = 'not_live' WHERE handle_lower = $1`,
      [handle],
    );
    await page.reload();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Not live.' }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Set up my page' }),
    ).toHaveAttribute('href', '/dashboard/settings');
    await expectDevelopersAccessible(page);
  });

  test('no sideways scroll at 360 px @mobile', async ({ page }, testInfo) => {
    await stub(page, { overview: overview() });
    await signedIn(page, testInfo);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(BUILDER);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Button & links' }),
    ).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
  });
});
