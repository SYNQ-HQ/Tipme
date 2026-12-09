// The Studio editor holds still while it loads (owner, 3 Dec 2026: "backlog the editor jump").
// Measured before the fix: CLS 0.41 at 390 and 0.21–0.51 at 1280, almost all of it the site
// footer, shown under each short loading state and then pushed off the screen by the editor.
// Budget: whole-page CLS under 0.1 (Web Vitals "good"), median of three loads.
import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { median } from './studio-probes';

const BUDGET = 0.1;

/** Sums every layout shift not caused by input, from navigation start, into `window.pageShift`. */
const SHIFT_PROBE = () => {
  const w = window as unknown as { pageShift: number };
  w.pageShift = 0;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as (PerformanceEntry & {
      value: number;
      hadRecentInput: boolean;
    })[])
      if (!e.hadRecentInput) w.pageShift += e.value;
  }).observe({ type: 'layout-shift', buffered: true });
};

async function loadShift(page: Page): Promise<number> {
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  // The editor's own late pieces (fonts, the preview frame) land after the heading.
  await expect(
    page.locator('iframe[title="Preview of your page"]'),
  ).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  return page.evaluate(
    () => (window as unknown as { pageShift: number }).pageShift,
  );
}

test('the Studio editor page holds still while it loads, on a phone and a desktop', async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(
    browserName === 'webkit',
    'WebKit records no layout-shift entries (Layout Instability API), so CLS reads 0 there',
  );
  test.setTimeout(180_000);
  await signUpRecipient(page, testInfo, { live: true });
  await page.addInitScript(SHIFT_PROBE);
  for (const [width, height] of [
    [390, 844],
    [1280, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    const loads: number[] = [];
    for (let n = 0; n < 3; n += 1) loads.push(await loadShift(page));
    expect(
      median(loads),
      `CLS at ${width}: ${loads.map((v) => v.toFixed(3)).join(', ')}`,
    ).toBeLessThan(BUDGET);
  }
});
