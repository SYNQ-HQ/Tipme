import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { redesignOn } from './redesign-preview';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// A referral link, redesigned (batch 7), which asks before it saves anything (batch 16, approved
// 27 Dec 2026). What Yes does is today's visit (ReferralVisit), which referrals.spec.ts covers.

/** The welcome on screen: while the page streams, a hidden copy can sit beside it. */
const hello = (page: Page) => page.locator('.pub-hello:visible');
const yes = (page: Page) =>
  hello(page).getByRole('button', { name: 'Yes, remember it' });
const no = (page: Page) =>
  hello(page).getByRole('button', { name: 'No, don’t' });

/** What the API says is on, for this browser only. */
const settings = (page: Page, data: object | null) =>
  page.route('**/v1/referrals/config', (route) =>
    route.fulfill({
      status: data ? 200 : 404,
      headers: {
        'access-control-allow-origin': WEB_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
      json: data ? { data } : { error: { code: 'NOT_FOUND', message: 'x' } },
    }),
  );
/** Answers the visit here, and keeps what was sent. */
async function visits(page: Page, wait: Promise<void> = Promise.resolve()) {
  const sent: { code: string; signals?: object }[] = [];
  await page.route('**/v1/referrals/visit', async (route) => {
    const headers = {
      'access-control-allow-origin': WEB_ORIGIN,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type, x-tipme-csrf',
    };
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers });
    sent.push(route.request().postDataJSON());
    await wait;
    return route.fulfill({
      status: 200,
      headers,
      json: { data: { ok: true } },
    });
  });
  return sent;
}

test.describe('asking', () => {
  test.beforeEach(async ({ page }) => redesignOn(page));

  test('it asks, the same for any code, and No saves nothing @mobile', async ({
    page,
  }) => {
    await settings(page, { deviceMatch: false });
    const sent = await visits(page);
    const said: string[] = [];
    for (const code of ['NOSUCHCODE', 'ANOTHERCODE']) {
      await page.goto(`/r/${code}?next=/pro`);
      await expect(
        hello(page).getByText(
          'You opened someone’s invite link. Can we remember it, so they get the credit if you join?',
        ),
      ).toBeVisible();
      await expect(
        hello(page).getByText(
          'Yes saves one cookie with their code in this browser. It goes after 30 days. No saves nothing.',
        ),
      ).toBeVisible();
      await expect(page.locator('.site-header')).toBeHidden();
      await expect(
        hello(page).getByRole('link', { name: 'Privacy page' }),
      ).toHaveCSS('text-decoration-line', 'underline');
      said.push(await hello(page).innerText());
      // Neither answer is made to look like the right one.
      const [a, b] = [
        await yes(page).boundingBox(),
        await no(page).boundingBox(),
      ];
      expect([a!.width, a!.height]).toEqual([b!.width, b!.height]);
      for (const property of ['background-color', 'color', 'font-weight'])
        expect(
          await yes(page).evaluate(
            (one, p) => getComputedStyle(one).getPropertyValue(p),
            property,
          ),
        ).toBe(
          await no(page).evaluate(
            (one, p) => getComputedStyle(one).getPropertyValue(p),
            property,
          ),
        );
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await fitsViewport(page), String(width)).toBe(true);
      }
      await expectAccessible(page);
      await no(page).click();
      await page.waitForURL(`${WEB_ORIGIN}/pro`);
    }
    expect(said[0]).toBe(said[1]);
    expect(sent).toEqual([]);
    const cookies = await page.context().cookies(API_ORIGIN);
    expect(cookies.some((cookie) => cookie.name === 'tipme_ref')).toBe(false);
  });

  test('Yes, from the keyboard: it is saved, then on to where the link points', async ({
    page,
  }) => {
    await settings(page, { deviceMatch: false });
    let release = () => {};
    const sent = await visits(
      page,
      new Promise<void>((resolve) => (release = resolve)),
    );
    await page.goto('/r/NOSUCHCODE?next=/pro');
    await yes(page).focus();
    await page.keyboard.press('Enter');
    await expect(
      hello(page).getByRole('button', { name: 'Saving' }),
    ).toBeVisible();
    await no(page).click({ force: true });
    await expect(page).toHaveURL(/\/r\/NOSUCHCODE/);
    release();
    await page.waitForURL(`${WEB_ORIGIN}/pro`);
    expect(sent).toEqual([{ code: 'NOSUCHCODE' }]);
  });

  test('with device recognition on, it says so, and nothing is read before Yes', async ({
    page,
  }) => {
    await settings(page, { deviceMatch: true });
    const sent = await visits(page);
    await page.goto('/r/NOSUCHCODE?next=/pro');
    await expect(
      hello(page).getByText(
        'Yes saves a cookie with their code in this browser. We also keep a one-way code made from your browser and device, in case the cookie is cleared. Both go after 30 days. No saves nothing.',
      ),
    ).toBeVisible();
    expect(sent).toEqual([]);
    await yes(page).click();
    await page.waitForURL(`${WEB_ORIGIN}/pro`);
    expect(Object.keys(sent[0]!).sort()).toEqual(['code', 'signals']);
  });

  test('nothing is asked when a link is already saved, or invites are off', async ({
    page,
  }) => {
    const sent = await visits(page);
    for (const data of [
      { deviceMatch: false, savedUntil: '2027-01-26T10:00:00.000Z' },
      null,
    ]) {
      await settings(page, data);
      await page.goto('/r/NOSUCHCODE?next=/pro');
      await page.waitForURL(`${WEB_ORIGIN}/pro`);
      await page.unroute('**/v1/referrals/config');
    }
    expect(sent).toEqual([]);
  });

  test('without JavaScript both answers are links @mobile', async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await redesignOn(context);
    const page = await context.newPage();
    await page.goto('/r/NOSUCHCODE?next=/pro');
    await expect(hello(page).getByText('Come on in')).toBeHidden();
    await expect(
      hello(page).getByRole('link', { name: 'Yes, remember it' }),
    ).toHaveAttribute(
      'href',
      `${API_ORIGIN}/v1/referrals/r/NOSUCHCODE?next=%2Fpro`,
    );
    await hello(page).getByRole('link', { name: 'No, don’t' }).click();
    await page.waitForURL(`${WEB_ORIGIN}/pro`);
    await context.close();
  });

  test('what was saved is shown on the Privacy page, and can be removed there @mobile', async ({
    page,
  }) => {
    await settings(page, {
      deviceMatch: false,
      savedUntil: '2027-01-26T10:00:00.000Z',
    });
    await page.route('**/v1/referrals/forget', (route) =>
      route.fulfill({
        status: route.request().method() === 'OPTIONS' ? 204 : 200,
        headers: {
          'access-control-allow-origin': WEB_ORIGIN,
          'access-control-allow-credentials': 'true',
          'access-control-allow-headers': 'content-type, x-tipme-csrf',
        },
        ...(route.request().method() === 'OPTIONS'
          ? {}
          : { json: { data: { ok: true } } }),
      }),
    );
    await page.goto('/legal/privacy#referral-links');
    await expect(
      page.getByText(
        'This browser has a cookie from a TipMe link. It goes by itself on 26 January 2027.',
      ),
    ).toBeVisible();
    await expectAccessible(page);
    const remove = page.getByRole('button', { name: 'Remove it now' });
    // Room before the next paragraph.
    expect(
      await remove.evaluate(
        (one) =>
          one.parentElement!.nextElementSibling!.getBoundingClientRect().top -
          one.getBoundingClientRect().bottom,
      ),
    ).toBeGreaterThanOrEqual(16);
    await remove.click();
    await expect(
      page.getByText('Nothing from a TipMe link is saved in this browser.'),
    ).toBeVisible();
  });
});

/** Holds the visit open, so the page can be looked at. */
async function hold(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/v1/referrals/config', async (route) => {
    await held;
    await route.continue().catch(() => {});
  });
  return () => release();
}

test('with the switch off, the line is today’s', async ({ page }) => {
  const release = await hold(page);
  await page.goto('/r/NOSUCHCODE?next=/pro');
  // While the page streams in, its hidden copy sits beside the one on the screen for a moment.
  await expect(
    page.locator('main.referral-visit').filter({ visible: true }),
  ).toContainText('Taking you to TipMe…');
  await expect(page.locator('.pub')).toHaveCount(0);
  release();
  await page.waitForURL(`${WEB_ORIGIN}/pro`);
});
