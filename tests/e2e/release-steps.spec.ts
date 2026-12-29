import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { makePageLive, turnPageOn } from '../shared/make-live';
import { askForCode } from '../shared/sign-in-steps';
import { expectTipPaid, tipFromProfile } from '../shared/tip-flow';
import { signUpRecipient } from './helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Settings can turn a page on in two places, a button at the top and the switch
// further down. The release check read them before the second one arrived here, and after it on
// staging, where it failed from 28 Dec 2026.
test('The release check can put a page live with both ways to do it on screen @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo, { live: false });
  await redesignOn(page);
  // Signing up ends on Settings, where going to #page alone would keep the design already drawn.
  await page.goto('/dashboard');
  await page.goto('/dashboard/settings#page');
  await expect(
    page.getByRole('button', { name: 'Make my page live' }),
  ).toBeVisible();
  await expect(
    page.getByRole('switch', { name: 'People can open my page' }),
  ).toBeVisible();
  await turnPageOn(page);
  await expect(
    page.getByRole('switch', { name: 'People can open my page' }),
  ).toBeChecked();
});

// Steps of the release check (tests/release/full.spec.ts) that press something on a screen with two
// designs. That check runs only after a deploy to staging, so they are tried on both designs here.
for (const design of ['before the redesign', 'redesigned'] as const) {
  test(`The release check can put a page live, ${design} @mobile`, async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo, { live: false });
    if (design === 'redesigned') {
      await redesignOn(page);
      // As above: until this, this case pressed the old design's button.
      await page.goto('/dashboard');
    }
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
