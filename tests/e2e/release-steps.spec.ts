import { expect, test } from '@playwright/test';
import { makePageLive } from '../shared/make-live';
import { signUpRecipient } from './helpers';
import { redesignOn } from './redesign-preview';

// Steps of the release check (tests/release/full.spec.ts) that press something on a screen with two
// designs. That check runs only after a deploy to staging, so they are tried on both designs here.
for (const design of ['before the redesign', 'redesigned'] as const)
  test(`The release check can put a page live, ${design} @mobile`, async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo, { live: false });
    if (design === 'redesigned') await redesignOn(page);
    await makePageLive(page);
    await expect(async () => {
      await page.goto(`/@${handle}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(handle, {
        timeout: 1000,
      });
    }).toPass({ timeout: 10_000 });
  });
