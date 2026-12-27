import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { makePageLive } from '../shared/make-live';
import { askForCode } from '../shared/sign-in-steps';
import { expectTipPaid, tipFromProfile } from '../shared/tip-flow';
import { signUpRecipient } from './helpers';
import { redesignOn } from './redesign-preview';

// Steps of the release check (tests/release/full.spec.ts) that press something on a screen with two
// designs. That check runs only after a deploy to staging, so they are tried on both designs here.
for (const design of ['before the redesign', 'redesigned'] as const) {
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

  for (const start of ['/sign-in', '/sign-up'])
    test(`The release check can ask for a code at ${start}, ${design} @mobile`, async ({
      page,
    }) => {
      if (design === 'redesigned') await redesignOn(page);
      await page.goto(start);
      await askForCode(page, `r@rc-${randomUUID().slice(0, 8)}.example`);
    });

  test(`The release check can send a tip with a note and a name, ${design} @mobile`, async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    const visitor = await browser.newContext();
    const guest = await visitor.newPage();
    if (design === 'redesigned') await redesignOn(guest);
    await guest.goto(`/@${handle}`);
    await tipFromProfile(guest, { message: 'Thank you', name: 'Chidi' });
    await expectTipPaid(guest);
    await visitor.close();
  });
}
