import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { setPosterSwitch } from './poster-switch';

// Small screens, batch 1, behind the dashboard_poster switch (plan
// 2026-12-13-dashboard-small-screens-1): What's new, Get help and the in-dashboard 404. (The
// notifications sheet has dashboard-poster-notifs.spec.ts.) Behaviour only: how it looks is checked
// by eye. @alone: the switch changes the dashboard for every account on the lane; serial, in order.
test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  await setPosterSwitch(false);
});

const quiet = (page: Page) =>
  page.route('**/v1/me/events', (route) => route.fulfill({ status: 204 }));

const entry = (number: number, line: string, pro: boolean, liveOn: string) => ({
  number,
  line,
  pro,
  liveOn,
  liveAt: `${liveOn}T10:00:00.000Z`,
});

test("@alone frame: with the switch off, What's new, Get help and a missing page are today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/whats-new');
  await expect(
    page.getByRole('heading', { level: 1, name: 'What’s new' }),
  ).toBeVisible();
  await expect(page.locator('.dpn')).toHaveCount(0);
  await page.goto('/dashboard/help');
  await expect(page.getByLabel('What do you need help with?')).toBeVisible();
  await expect(page.locator('select')).toHaveCount(1);
  await page.goto('/dashboard/nope');
  await expect(
    page.getByRole('heading', { name: 'We can’t find that page.' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to TipMe' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Get your own page' }),
  ).toHaveAttribute('href', '/sign-up');
  await expect(
    page.getByText(
      'Check the link, or ask the person for their TipMe link or QR code.',
    ),
  ).toBeVisible();
  await expect(page.locator('.dpl')).toHaveCount(0);
});

test('@alone frame: with the switch on, What’s new is purple and a missing page is inside the frame', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await signUpRecipient(page, testInfo);
  await quiet(page);
  await page.goto('/dashboard/whats-new');
  await expect(page.locator('main.dps')).toHaveAttribute(
    'data-scene',
    'purple',
  );
  await page.goto('/dashboard/nope');
  await expect(page.locator('main.dps .dpl')).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Dashboard' }).first(),
  ).toBeVisible();
});

test('@alone news: two entries show the chip, the count, both lines on paper, a Pro tag and the tape; opening marks them seen', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await signUpRecipient(page, testInfo);
  await quiet(page);
  await page.route('**/v1/me/whats-new', (route) =>
    route.request().method() !== 'GET'
      ? route.continue()
      : route.fulfill({
          json: {
            data: {
              entries: [
                entry(2, 'You can pick a starting amount.', true, '2026-12-12'),
                entry(
                  1,
                  'You can pin a note to your page.',
                  false,
                  '2026-11-02',
                ),
              ],
              unseen: 2,
            },
          },
        }),
  );
  const seen = page.waitForRequest(
    (r) => r.url().includes('/v1/me/whats-new/seen') && r.method() === 'POST',
  );
  await page.goto('/dashboard/whats-new');
  const poster = page.locator('.dpn');
  await expect(poster.locator('.dp-chip')).toContainText('12 December 2026');
  await expect(poster.getByTestId('news-sentence')).toContainText(
    '2 updates lately.',
  );
  await expect(poster.getByTestId('news-sentence')).toContainText(
    'The newest: You can pick a starting amount.',
  );
  const cards = poster.locator('.dpn-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('PRO · 12 December 2026');
  await expect(cards.first().getByRole('heading', { level: 3 })).toHaveText(
    'You can pick a starting amount.',
  );
  await expect(cards.nth(1)).toContainText('NEW · 2 November 2026');
  await expect(poster.locator('.dp-tape')).toContainText(
    'You can pin a note to your page.',
  );
  expect(JSON.parse((await seen).postData() ?? '{}')).toHaveProperty('through');
});

test('@alone news: with no entries it says nothing new yet', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await signUpRecipient(page, testInfo);
  await quiet(page);
  await page.route('**/v1/me/whats-new', (route) =>
    route.fulfill({ json: { data: { entries: [], unseen: 0 } } }),
  );
  await page.goto('/dashboard/whats-new');
  await expect(page.locator('.dpn').getByText('Nothing new yet')).toBeVisible();
  await expect(
    page.locator('.dpn').getByText('Updates to TipMe will show here.'),
  ).toBeVisible();
});

test('@alone help: a stamp opens the card and focuses the field; an empty send makes no request; a send shows the toast and the request; a fourth is refused', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await signUpRecipient(page, testInfo);
  await quiet(page);
  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/v1/me/support'))
      posts.push(r.postData() ?? '');
  });
  await page.goto('/dashboard/help');
  const poster = page.locator('.dph');
  await expect(
    poster.getByRole('heading', { level: 1, name: 'We’ve got you.' }),
  ).toBeVisible();
  await expect(poster.getByText('None yet.')).toBeVisible();
  await expect(poster.locator('.dph-stamp')).toHaveCount(4);
  await expect(poster.locator('select')).toHaveCount(0);

  const stamp = poster.getByRole('button', { name: 'A withdrawal' });
  await stamp.click();
  await expect(stamp).toHaveAttribute('aria-pressed', 'true');
  const field = poster.getByLabel('Tell us what happened');
  await expect(field).toBeFocused();

  await poster.getByRole('button', { name: 'Send to TipMe support' }).click();
  await expect(field).toHaveClass(/shake/);
  await expect(field).toBeFocused();
  expect(posts).toHaveLength(0);

  const send = async (text: string) => {
    if ((await poster.getByLabel('Tell us what happened').count()) === 0)
      await poster.getByRole('button', { name: 'A withdrawal' }).click();
    await poster.getByLabel('Tell us what happened').fill(text);
    await poster.getByRole('button', { name: 'Send to TipMe support' }).click();
  };
  await send('My withdrawal took longer than usual.');
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Sent. TipMe support will reply by email.' }),
  ).toBeVisible();
  await expect(poster.locator('.dph-row').first()).toContainText(
    'A withdrawal',
  );
  await expect(poster.locator('.dph-row').first()).toContainText('Waiting');
  await expect(poster.getByLabel('Tell us what happened')).toHaveCount(0);
  expect(posts).toHaveLength(1);

  await send('Second.');
  await expect(poster.locator('.dph-row')).toHaveCount(2);
  await send('Third.');
  await expect(poster.locator('.dph-row')).toHaveCount(3);
  await send('Fourth.');
  await expect(poster.getByRole('alert')).toContainText(
    'You have 3 requests waiting',
  );
});

test('@alone help: quick answers open from the keyboard', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await signUpRecipient(page, testInfo);
  await quiet(page);
  await page.goto('/dashboard/help');
  const summary = page.locator('.dph .dph-qa summary').first();
  await expect(summary).toBeVisible();
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.dph .dph-qa').first()).toHaveJSProperty(
    'open',
    true,
  );
});

test('@alone lost: the missing page says Lost., its two links go home and to tips, and real pages still work', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await signUpRecipient(page, testInfo);
  await quiet(page);
  await page.goto('/dashboard/nope');
  const lost = page.locator('.dpl');
  await expect(lost.locator('.dp-chip')).toContainText('404');
  await expect(
    lost.getByRole('heading', { level: 1, name: 'We can’t find that page.' }),
  ).toBeVisible();
  await expect(lost.getByText('Lost.')).toBeVisible();
  await expect(lost.getByText('right where you left them')).toBeVisible();
  await lost.getByRole('link', { name: 'My tips' }).click();
  await expect(page).toHaveURL(/\/dashboard\/tips$/);
  await page.goto('/dashboard/nope');
  await page.locator('.dpl').getByRole('link', { name: 'Go home' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/dashboard/settings');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.locator('.dpl')).toHaveCount(0);
  // A public missing page is the site's, not the dashboard's. /@handle shows the one "isn't
  // available" screen and never names the handle (see tests/e2e/quality.spec.ts, "A deeper path").
  await page.goto('/@nobody');
  await expect(
    page.getByRole('heading', { name: 'This page isn’t available right now' }),
  ).toBeVisible();
  await expect(page.locator('main.dps')).toHaveCount(0);
  await expect(page.locator('.dpl')).toHaveCount(0);
});

test.describe('with a dark system theme', () => {
  test.use({ colorScheme: 'dark' });
  test('@alone theme: What’s new, Get help and the 404 turn dark; a page not remade stays light', async ({
    page,
  }, testInfo) => {
    await setPosterSwitch(true);
    await signUpRecipient(page, testInfo);
    await quiet(page);
    for (const path of [
      '/dashboard/whats-new',
      '/dashboard/help',
      '/dashboard/nope',
    ]) {
      await page.goto(path);
      await expect(page.locator('main.dps')).toHaveAttribute(
        'data-theme',
        'dark',
      );
    }
    // Settings is remade now (#463) and takes the dark theme; My QR's print page is still today's.
    await page.goto('/dashboard/qr/print');
    await expect(page.locator('main.dps')).toHaveAttribute(
      'data-theme',
      'light',
    );
  });
});
