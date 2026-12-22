import { expect, test, type Page } from '@playwright/test';
import { EMBED_V1_SRI } from '../../apps/web/src/lib/embed/embed-version';
import { HOST, developerApiOn, hostPage, scriptTag } from './embed-host';
import { posterOn } from './poster-preview';
import { WEB_ORIGIN } from './stack';

// tipme:paid (public API step 7, plan Task 6): the receipt in the tip window tells the site that
// opened it the tip was paid, once, with the public tip id, the amount and the currency only.
// Desktop project: a fine pointer, so a tap opens the popup (decision 4).

/** Collects every message the host page receives, with the sender's origin. */
const LISTEN = `<script>window.__got=[];addEventListener('message',function(e){window.__got.push({origin:e.origin,data:e.data})});</script>`;
const got = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __got: { origin: string; data: unknown }[] })
        .__got,
  );
const paidHeading = (page: Page) =>
  page.getByRole('heading', { name: /^.+ got your tip\.$/ });

/**
 * In the TipMe window: wait for the starting amount the link asked for (the page is ready), then
 * Tip → pretend provider → outcome → receipt.
 */
async function payIn(popup: Page, outcome: RegExp) {
  // ₦5,000 is not the page's default, so it is pressed only once the page runs (hydrated).
  await expect(popup.getByRole('radio', { name: '5,000 NGN' })).toBeChecked();
  await popup.getByRole('button', { name: /^Tip ₦/ }).click();
  await popup.waitForURL(/\/mock-checkout\/mock_pay_/);
  await popup.getByRole('button', { name: outcome }).click();
  await popup.waitForURL(/\/tip\/[0-9a-f-]{36}/);
}

test.describe('tipme:paid', () => {
  test.beforeEach(async () => {
    await developerApiOn();
  });
  test.afterEach(async ({ context }) => {
    await context.unrouteAll({ behavior: 'ignoreErrors' });
  });

  // Both receipts send it: today's, and the poster one behind dashboard_poster.
  for (const look of ['today', 'poster'] as const)
    test(`the button page hears a paid tip once, with no names (${look} receipt)`, async ({
      context,
      page,
    }) => {
      if (look === 'poster') await posterOn(context);
      await hostPage(
        context,
        LISTEN +
          `<a href="${WEB_ORIGIN}/@ada" data-tipme="ada" data-label="Tip Ada" data-amount="5000" data-src="blog">Tip Ada</a>` +
          scriptTag(EMBED_V1_SRI),
      );
      await page.goto(HOST);
      const [popup] = await Promise.all([
        page.waitForEvent('popup'),
        page.getByRole('link', { name: 'Tip Ada', exact: true }).click(),
      ]);
      await payIn(popup, /^Pay/);
      await expect(paidHeading(popup)).toBeVisible({ timeout: 15_000 });
      await expect(popup.locator('.tpr-r[data-state="paid"]')).toHaveCount(
        look === 'poster' ? 1 : 0,
      );
      await expect.poll(async () => (await got(page)).length).toBe(1);
      const { origin, data } = (await got(page))[0]!;
      expect(origin).toBe(WEB_ORIGIN);
      expect(Object.keys(data as object).sort()).toEqual([
        'amount',
        'currency',
        'tip',
        'type',
      ]);
      expect(data).toMatchObject({
        type: 'tipme:paid',
        amount: '500000',
        currency: 'NGN',
      });
      expect((data as { tip: string }).tip).toMatch(/^tip_[0-9A-Za-z]{24}$/);
      expect(JSON.stringify(data)).not.toMatch(
        /ada|Ada|[0-9a-f]{8}-[0-9a-f]{4}/,
      );
      // A reload of the receipt is a new page load, but the host keeps only what it got: the
      // receipt never repeats within one load (unit-tested), and nothing else is sent.
      await popup.waitForTimeout(1_500);
      expect(await got(page)).toHaveLength(1);
    });

  test('the card frame relays the paid tip to the page around it', async ({
    context,
    page,
  }) => {
    await hostPage(
      context,
      LISTEN +
        `<a href="${WEB_ORIGIN}/@ada" data-tipme="ada" data-style="card" data-amounts="2000,5000">Tip Ada on TipMe</a>` +
        scriptTag(EMBED_V1_SRI),
    );
    await page.goto(HOST);
    const frame = page.frameLocator('iframe[title="Tip Ada on TipMe"]');
    await frame.getByRole('button', { name: '₦5,000' }).click();
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      frame.getByRole('link', { name: 'Tip ₦5,000' }).click(),
    ]);
    await payIn(popup, /^Pay/);
    await expect(paidHeading(popup)).toBeVisible({ timeout: 15_000 });
    await expect(frame.getByRole('status')).toContainText('Thank you.');
    await expect.poll(async () => (await got(page)).length).toBe(1);
    const { origin, data } = (await got(page))[0]!;
    expect(origin).toBe(WEB_ORIGIN);
    expect(data).toMatchObject({ type: 'tipme:paid', amount: '500000' });
    expect(JSON.stringify(data)).not.toMatch(/ada|Ada/);
  });

  test('a tip that did not go through sends nothing', async ({
    context,
    page,
  }) => {
    await hostPage(
      context,
      LISTEN +
        `<a href="${WEB_ORIGIN}/@ada" data-tipme="ada" data-label="Tip Ada" data-amount="5000">Tip Ada</a>` +
        scriptTag(EMBED_V1_SRI),
    );
    await page.goto(HOST);
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: 'Tip Ada', exact: true }).click(),
    ]);
    await payIn(popup, /^Decline/);
    await expect(
      popup.getByRole('heading', { name: 'This payment didn’t go through' }),
    ).toBeVisible();
    await popup.waitForTimeout(1_500);
    expect(await got(page)).toEqual([]);
  });
});
