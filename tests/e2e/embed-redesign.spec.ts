import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { BESIDE, developerApiOn, hostPage } from './embed-host';
import { redesignOn } from './redesign-preview';
import { WEB_ORIGIN } from './stack';

// The tip card for other people's websites in the redesigned tip page's look (owner, 27 Dec 2026),
// behind the public_redesign switch. What it does is today's (embed-page, embed-message specs). Its
// frame's height is already written into people's websites, so it may never grow past it.

const photo = async (page: Page, name: string) => {
  const dir = process.env.GIVE_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${name}.png` });
};
const card = (page: Page) => page.locator('.tmc');

test.describe('the tip card, redesigned', () => {
  test.beforeEach(async ({ page }) => {
    await developerApiOn();
    await redesignOn(page);
  });

  for (const theme of ['light', 'dark'])
    test(`${theme}: reads well, and is never taller than the frames already out there`, async ({
      page,
    }) => {
      for (const [width, amounts, frame] of [
        [380, '2000,5000,10000', 330],
        [320, '2000,5000,10000', 330],
        // Four amounts take two rows, and the frame people paste for them is taller.
        [380, '2000,5000,10000,20000', 390],
        [320, '2000,5000,10000,20000', 390],
      ] as const) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto(
          `/embed/ada?style=card&theme=${theme}&amounts=${amounts}`,
        );
        await expect(page.locator('.tmc.tmr')).toBeVisible();
        const box = (await card(page).boundingBox())!;
        // The framed page keeps 8px around the card.
        expect(box.height, `${width}`).toBeLessThanOrEqual(frame - 16);
        expect(await fitsViewport(page)).toBe(true);
        for (const target of await card(page).locator('button, a').all())
          expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(
            44,
          );
        await expectAccessible(page);
        if (frame === 330) await photo(page, `embed-${theme}-${width}`);
      }
    });

  test('in another site’s page: the card alone, and choosing an amount changes the button', async ({
    context,
    page,
  }) => {
    await hostPage(
      context,
      `<body style="margin:0;padding:40px;background:#fff7e6;font-family:Georgia,serif"><h1>Ada's Kitchen Notes</h1><p>Smoky party jollof, step by step.</p><iframe src="${WEB_ORIGIN}/embed/ada?style=card" title="Tip Ada on TipMe" style="border:0;width:100%;max-width:380px;height:330px"></iframe>`,
      '/',
      BESIDE,
    );
    await page.goto(BESIDE);
    const frame = page.frameLocator('iframe[title="Tip Ada on TipMe"]');
    await expect(frame.locator('.tmc.tmr')).toBeVisible();
    await expect(frame.locator('.be-ft')).toBeHidden();
    await frame.getByRole('button', { name: '₦5,000' }).click();
    await expect(
      frame.getByRole('link', { name: 'Tip ₦5,000' }),
    ).toHaveAttribute('href', '/@ada?amount=5000');
    // Nothing is cut off inside the frame.
    expect(
      await frame
        .locator('html')
        .evaluate((el) => el.scrollHeight <= el.clientHeight),
    ).toBe(true);
    await photo(page, 'embed-on-a-site');
  });

  test('no page: says so on the same card', async ({ page }) => {
    await page.goto('/embed/nobody_here_9?style=card');
    await expect(page.locator('.tmc.tmr .tw-in')).toContainText(
      'No tip page here.',
    );
    await expectAccessible(page);
    await photo(page, 'embed-none');
  });

  test('the button and badge are today’s', async ({ page }) => {
    await page.goto('/embed/ada?colour=black');
    await expect(page.getByRole('link', { name: 'Tip Ada' })).toHaveClass(
      'tmb k',
    );
    await page.goto('/embed/ada?style=badge&colour=white');
    await expect(
      page.getByRole('link', { name: 'Tip ada on TipMe' }),
    ).toHaveClass('tmg w');
  });
});

test('off: the card is today’s', async ({ page }) => {
  await developerApiOn();
  await page.goto('/embed/ada?style=card');
  await expect(card(page)).toBeVisible();
  await expect(page.locator('.tmr')).toHaveCount(0);
});
