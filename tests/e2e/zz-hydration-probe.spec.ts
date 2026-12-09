import { test } from '@playwright/test';

// TEMPORARY (PR #411 fix round): how long after page.goto() a page hydrates in this browser, on
// GitHub's runners. Deleted before merge.
for (const url of ['/', '/@ada', '/sign-in', '/for-businesses'])
  test(`hydration probe ${url}`, async ({ page, browserName }) => {
    const times: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      await page.goto(url);
      const loaded = Date.now();
      await page.waitForFunction(
        () => {
          const el = document.querySelector('input, button, a[href]');
          return !!el && Object.keys(el).some((k) => k.startsWith('__react'));
        },
        undefined,
        { polling: 20, timeout: 20_000 },
      );
      times.push(Date.now() - loaded);
    }
    console.log(
      `HYDRATION ${browserName} ${url} ms after goto: ${times.join(', ')}`,
    );
  });
