import { expect, type Page } from '@playwright/test';
import { fitsViewport } from './helpers';

/** For the photos beside the board: nothing is saved without the folder's name. */
export const photo = async (page: Page, name: string, project: string) => {
  if (!process.env.REPORT_SHOTS) return;
  const save = (as: string) =>
    page.screenshot({
      path: `${process.env.REPORT_SHOTS}/${name}-${as}.png`,
      fullPage: true,
    });
  const size = page.viewportSize()!;
  await save(project);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await fitsViewport(page)).toBe(true);
    await save(String(width));
  }
  for (const look of ['light', 'dark', 'purple']) {
    await page.evaluate((next) => {
      localStorage.setItem('tm-dash-look', next);
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'tm-dash-look' }),
      );
    }, look);
    if (look === 'purple') break;
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await save(`${width}-${look}`);
    }
  }
  await page.setViewportSize(size);
};
