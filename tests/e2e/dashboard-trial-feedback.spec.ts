import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  expectAccessible,
  fitsViewport,
  signUpRecipient,
  tipAsVisitor,
} from './helpers';
import { enrolOwner, sql } from './ops-helpers';
import { posterOn } from './poster-preview';

// The dashboard trial's two cards on Home (approved 25 Dec 2026): both groups are asked from their
// second day, on whichever dashboard they have, and staff read the answers. Nobody else ever sees one.

test.slow();

const REASON = 'e2e: the trial’s questions';
const FAILED = 'That didn’t send. Your answers are still here.';

/** In the trial since `days` ago, having used the dashboard that day (written directly). */
async function joinTrial(email: string, group: 'new' | 'old', days: number) {
  await sql(
    `INSERT INTO dashboard_trial_people
       (id, email, group_name, reason, added_by, added_at, first_used_at)
     SELECT gen_random_uuid(), lower(email), $2, $3, id,
            now() - make_interval(days => $4), now() - make_interval(days => $4)
       FROM users WHERE lower(email) = lower($1)`,
    [email, group, REASON, days],
  );
}
const saved = (email: string) =>
  sql(
    `SELECT a.card, a.state, a.dashboard, a.group_name, a.ease, a.hard, a.easier, a.comment
       FROM dashboard_trial_answers a JOIN users u ON u.id = a.user_id
      WHERE lower(u.email) = lower($1)`,
    [email],
  );
const quietLive = (page: Page) =>
  page.route('**/v1/me/events', (route) => route.fulfill({ status: 204 }));
const card = (page: Page) => page.getByTestId('trial-card');
const sheet = (page: Page) => page.getByTestId('trial-question');
/** Opens Home and waits for the read that says whether there is a card. */
async function openHome(page: Page) {
  const asked = page.waitForResponse(
    (r) => r.url().endsWith('/v1/me/dashboard-preview') && r.ok(),
  );
  await page.goto('/dashboard');
  await asked;
}
/** With TRIAL_SHOTS set: this screen at 390 and 1280, for the pull request. */
async function shoot(page: Page, name: string) {
  const shots = process.env.TRIAL_SHOTS;
  if (!shots) return;
  const size = page.viewportSize();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.screenshot({ path: `${shots}/${name}-${width}.png` });
  }
  if (size) await page.setViewportSize(size);
}
/** Nothing cut or scrolling sideways at any width, card and sheet alike. */
async function fitsEverywhere(page: Page) {
  const size = page.viewportSize();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await fitsViewport(page), `${width}px`).toBe(true);
    const wide = await sheet(page).evaluate((el) =>
      [el, ...el.querySelectorAll('*')].some(
        (part) =>
          part.clientWidth > 0 &&
          !part.matches('.sr-only, svg, svg *') &&
          part.scrollWidth > part.clientWidth + 1,
      ),
    );
    expect(wide, `${width}px: something in the sheet is cut`).toBe(false);
  }
  if (size) await page.setViewportSize(size);
}

test('the new group answers three questions from their second day, and is not asked again @mobile', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  const { email } = await signUpRecipient(page, testInfo);
  await joinTrial(email, 'new', 0);
  await openHome(page);
  await expect(page.locator('main.dr')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
  await expect(card(page)).toHaveCount(0);

  await sql(
    `UPDATE dashboard_trial_people SET first_used_at = now() - interval '1 day' WHERE email = lower($1)`,
    [email],
  );
  await openHome(page);
  await expect(card(page)).toContainText('Is TipMe easy to use?');
  await expect(card(page)).toContainText(
    'Answer 3 short questions and help us make it easier.',
  );
  // It never opens by itself.
  await expect(sheet(page)).toBeHidden();
  await expectAccessible(page);
  await shoot(page, 'card-new-dashboard');

  const answer = card(page).getByRole('button', { name: 'Answer' });
  await answer.focus();
  await page.keyboard.press('Enter');
  const asked = page.getByRole('dialog', { name: 'Is TipMe easy to use?' });
  await expect(asked).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(asked).toBeHidden();
  await expect(answer).toBeFocused();

  await answer.click();
  const send = asked.getByRole('button', { name: 'Send' });
  await expect(send).toBeDisabled();
  const press = (name: string) =>
    asked.getByRole('button', { name, exact: true });
  await press('Withdrawing money').click();
  await press('Nothing was hard').click();
  await expect(press('Withdrawing money')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await press('Adding my bank').click();
  await expect(press('Nothing was hard')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(send).toBeDisabled();
  await press('Okay').click();
  await asked
    .getByLabel('3. What should we change?')
    .fill('Show me where to add my bank.');
  await expect(send).toBeEnabled();
  await expectAccessible(page);
  await fitsEverywhere(page);
  await shoot(page, 'questions-new-dashboard');

  // Lost on the way: everything stays, in words.
  await page.route('**/v1/me/dashboard-trial/answers', (route) =>
    route.abort(),
  );
  await send.click();
  await expect(asked.getByRole('alert')).toHaveText(FAILED);
  await shoot(page, 'didnt-send-new-dashboard');
  await asked.getByRole('button', { name: 'Close' }).click();
  await answer.click();
  await expect(press('Okay')).toHaveAttribute('aria-pressed', 'true');
  await expect(asked.getByLabel('3. What should we change?')).toHaveValue(
    'Show me where to add my bank.',
  );
  await page.unroute('**/v1/me/dashboard-trial/answers');
  await asked.getByRole('button', { name: 'Try again' }).click();
  const thanks = page.getByRole('dialog', { name: 'Thank you' });
  await expect(thanks).toContainText(
    'We’ll use your answers to make TipMe easier.',
  );
  const done = thanks.getByRole('button', { name: 'Done' });
  await expect(done).toBeFocused();
  await shoot(page, 'thanks-new-dashboard');
  await done.click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('#main h1')).toBeFocused();
  expect(await saved(email)).toEqual([
    {
      card: 'three',
      state: 'answered',
      dashboard: 'new',
      group_name: 'new',
      ease: 'okay',
      hard: ['add_bank'],
      easier: null,
      comment: 'Show me where to add my bank.',
    },
  ]);
  await openHome(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
  await expect(card(page)).toHaveCount(0);
});

test('the old group is asked the same on today’s dashboard, and "Not now" is for good', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  const { email } = await signUpRecipient(page, testInfo);
  await openHome(page);
  await expect(
    page.getByRole('heading', { name: 'Get your page ready to share' }),
  ).toBeVisible();
  await expect(card(page)).toHaveCount(0);

  await joinTrial(email, 'old', 1);
  await openHome(page);
  await expect(card(page)).toContainText('Is TipMe easy to use?');
  await expectAccessible(page);
  await shoot(page, 'card-old-dashboard');
  await card(page).getByRole('button', { name: 'Answer' }).click();
  const asked = page.getByRole('dialog', { name: 'Is TipMe easy to use?' });
  await asked.getByRole('button', { name: 'Hard', exact: true }).click();
  await asked.getByRole('button', { name: 'Finding a tip' }).click();
  await expectAccessible(page);
  await fitsEverywhere(page);
  await shoot(page, 'questions-old-dashboard');
  await asked.getByRole('button', { name: 'Close' }).click();
  await expect(
    card(page).getByRole('button', { name: 'Answer' }),
  ).toBeFocused();
  const put = page.waitForResponse((r) => r.url().endsWith('/not-now'));
  await card(page).getByRole('button', { name: 'Not now' }).click();
  expect((await put).ok()).toBe(true);
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('#main h1')).toBeFocused();
  await openHome(page);
  await expect(
    page.getByRole('heading', { name: 'Get your page ready to share' }),
  ).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('a week in, the new group says which one is easier, from whichever dashboard they are on', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  const { email } = await signUpRecipient(page, testInfo);
  await joinTrial(email, 'new', 7);
  // The three questions come first, and one card at a time.
  await openHome(page);
  await expect(card(page)).toContainText('Is TipMe easy to use?');
  await expect(card(page)).toHaveCount(1);
  await expect
    .poll(() => saved(email))
    .toMatchObject([{ card: 'three', state: 'asked' }]);
  const put = page.waitForResponse((r) => r.url().endsWith('/not-now'));
  await card(page).getByRole('button', { name: 'Not now' }).click();
  await put;
  await openHome(page);
  await expect(card(page)).toContainText(
    'You’ve tried the new and old dashboard',
  );
  await expect(card(page)).toContainText('Tell us which one is easier.');
  await card(page).getByRole('button', { name: 'Answer' }).click();
  const asked = page.getByRole('dialog', {
    name: 'Which one is easier to use?',
  });
  await expect(asked.getByRole('button', { name: 'Send' })).toBeDisabled();
  await expectAccessible(page);
  await fitsEverywhere(page);
  await shoot(page, 'which-is-easier');
  await asked.getByRole('button', { name: 'Close' }).click();

  // Gone back to the old one: the same card there, and the answer says so.
  await page
    .getByRole('button', { name: 'Your account and more pages' })
    .click();
  await page.getByRole('switch', { name: 'Use the new dashboard' }).click();
  await expect(page.locator('.dashboard-bar')).toBeVisible({ timeout: 15_000 });
  await card(page).getByRole('button', { name: 'Answer' }).click();
  await asked.getByRole('button', { name: 'The old dashboard' }).click();
  await asked.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('dialog', { name: 'Thank you' })).toBeVisible();
  // Closed any way at all, it is answered and gone.
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  expect(
    (await saved(email)).filter((row) => row.card === 'easier'),
  ).toMatchObject([
    { card: 'easier', dashboard: 'old', group_name: 'new', easier: 'old' },
  ]);
});

test('a first tip arriving while someone answers leaves the sheet and their answers alone', async ({
  page,
}, testInfo) => {
  // No live stream, so Home reads again every 20 seconds.
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 503 }),
  );
  const { email } = await signUpRecipient(page, testInfo);
  await joinTrial(email, 'new', 1);
  await openHome(page);
  await expect(
    page.getByRole('heading', { name: 'Get ready for your first tip' }),
  ).toBeVisible();
  await card(page).getByRole('button', { name: 'Answer' }).click();
  await sheet(page).getByRole('button', { name: 'Okay' }).click();
  await sheet(page).getByRole('textbox').fill('Half a thought');
  await page.route('**/v1/me/activity', (route) =>
    route.fulfill({
      json: {
        data: [
          {
            kind: 'withdrawal',
            id: randomUUID(),
            at: new Date().toISOString(),
            amountMinor: '1995000',
            state: 'paid',
            supporterLabel: null,
            bank: { bankName: 'Test Bank', last4: '1234' },
          },
        ],
      },
    }),
  );
  // Home reads again by itself, and lays itself out for someone with money.
  await expect(page.getByTestId('balance')).toBeAttached({ timeout: 45_000 });
  await expect(sheet(page).getByRole('textbox')).toHaveValue('Half a thought');
  await expect(
    sheet(page).getByRole('button', { name: 'Okay' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('with the poster dashboard on, the old group is asked there', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  await posterOn(page);
  const { email } = await signUpRecipient(page, testInfo);
  await joinTrial(email, 'old', 1);
  await openHome(page);
  await expect(page.locator('main.dps')).toBeVisible();
  await expect(card(page)).toContainText('Is TipMe easy to use?');
  await expectAccessible(page);
  await shoot(page, 'card-poster-dashboard');
  await card(page).getByRole('button', { name: 'Answer' }).click();
  const asked = page.getByRole('dialog', { name: 'Is TipMe easy to use?' });
  await asked.getByRole('button', { name: 'Easy', exact: true }).click();
  await expectAccessible(page);
  await fitsEverywhere(page);
  await shoot(page, 'questions-poster-dashboard');
  await asked.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('dialog', { name: 'Thank you' })).toBeVisible();
  expect(await saved(email)).toMatchObject([
    { card: 'three', dashboard: 'old', ease: 'easy' },
  ]);
});

for (const group of ['new', 'old'] as const)
  test(`the card waits behind a money notice: the ${group} group`, async ({
    page,
  }, testInfo) => {
    await quietLive(page);
    const { email } = await signUpRecipient(page, testInfo);
    await joinTrial(email, group, 1);
    await openHome(page);
    await expect(card(page)).toBeVisible();
    await page.route('**/v1/me/activity', (route) =>
      route.fulfill({
        json: {
          data: [
            {
              kind: 'withdrawal',
              id: randomUUID(),
              at: new Date().toISOString(),
              amountMinor: '1995000',
              state: 'failed',
              supporterLabel: null,
              bank: { bankName: 'Test Bank', last4: '1234' },
            },
          ],
        },
      }),
    );
    await openHome(page);
    await expect(page.getByTestId('balance')).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });

/** TipMe collects this page's tips, so its owner is asked for a bank account (written directly). */
const putOnCollect = (handle: string) =>
  sql(
    `UPDATE profiles SET collection_mode = 'collect' WHERE handle_lower = $1`,
    [handle.toLowerCase()],
  );
/** The bank notice as each Home words it: today's and the poster's to-do, the redesign's dated one. */
const bankNotice = (page: Page) =>
  page
    .getByRole('main')
    .locator('.tm-slip, .dp-banner, .dr-notice')
    .filter({ hasText: /^Add your bank account/ });
/** The bank notice comes first, on screen and for a screen reader. */
async function expectBelowBankNotice(page: Page) {
  await expect(bankNotice(page)).toHaveCount(1);
  await expect(bankNotice(page)).toBeVisible();
  await expect(card(page)).toBeVisible();
  const notice = await bankNotice(page).elementHandle();
  expect(
    await card(page).evaluate(
      (el, before) =>
        Boolean(
          (before as Node).compareDocumentPosition(el) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        ) &&
        (before as Element).getBoundingClientRect().bottom <=
          el.getBoundingClientRect().top,
      notice,
    ),
  ).toBe(true);
}
/** The real answer to one of the person's own reads, changed by `patch`. */
const answerWith = (page: Page, read: string, patch: object) =>
  page.route(`**/v1/me/${read}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: { data: { ...body.data, ...patch } },
    });
  });
const KEPT = 'Kept for you until you add your bank account.';
const HOMES = [
  ['new', 'new', 'main.dr'],
  ['old', 'old', '.dashboard-home'],
  ['poster', 'old', 'main.dps'],
] as const;

for (const [look, group, frame] of HOMES) {
  test(`no bank yet: the card is asked below the bank notice (${look})`, async ({
    page,
    browser,
  }, testInfo) => {
    await quietLive(page);
    if (look === 'poster') await posterOn(page);
    const { email, handle } = await signUpRecipient(page, testInfo);
    await putOnCollect(handle);
    await joinTrial(email, group, 1);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await openHome(page);
      await expect(page.locator(frame)).toBeVisible();
      // Before a first tip the redesign asks for the bank in its setup list, with no notice.
      if (look === 'new') await expect(card(page)).toBeVisible();
      else await expectBelowBankNotice(page);
    }
    await tipAsVisitor(browser, handle);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await openHome(page);
      await expect(page.getByTestId('balance')).not.toHaveText('₦0');
      await expectBelowBankNotice(page);
      expect(await fitsViewport(page)).toBe(true);
      // The redesign's first-tip moment opens over Home once.
      const later = page.getByRole('button', { name: 'Later' });
      if (look === 'new' && width === 390) {
        await later.click();
        await expect(later).toHaveCount(0);
      }
      const shots = process.env.TRIAL_SHOTS;
      if (shots)
        await page.screenshot({
          path: `${shots}/no-bank-${look}-${width}.png`,
          fullPage: true,
        });
    }
    await expectAccessible(page);
    // Paused for want of a bank: that is about money, so the card waits. Both reads say it.
    for (const read of ['collect', 'payment-account'])
      await answerWith(page, read, { paused: true });
    await openHome(page);
    await expect(
      page.getByText(/^Your page has paused tips/).first(),
    ).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });

  test(`no bank yet: a first tip arriving mid-answer keeps the sheet; with a bank the card keeps its place (${look})`, async ({
    page,
    browser,
  }, testInfo) => {
    // No live stream, so Home reads again every 20 seconds.
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 503 }),
    );
    if (look === 'poster') await posterOn(page);
    const { email, handle } = await signUpRecipient(page, testInfo);
    await putOnCollect(handle);
    await joinTrial(email, group, 1);
    await openHome(page);
    await card(page).getByRole('button', { name: 'Answer' }).click();
    await sheet(page).getByRole('button', { name: 'Okay' }).click();
    await sheet(page).getByRole('textbox').fill('Half a thought');
    await tipAsVisitor(browser, handle);
    await expect(page.getByText(KEPT).first()).toBeAttached({
      timeout: 45_000,
    });
    await expect(sheet(page).getByRole('textbox')).toHaveValue(
      'Half a thought',
    );
    await expect(
      sheet(page).getByRole('button', { name: 'Okay' }),
    ).toHaveAttribute('aria-pressed', 'true');

    // The bank is added: no notice, and the card where it has always been.
    await answerWith(page, 'collect', {
      bank: { bankName: 'Test Bank', last4: '1234' },
      verified: true,
      pauseOn: null,
    });
    await answerWith(page, 'payment-account', { bank: true });
    await openHome(page);
    await expect(card(page)).toBeVisible();
    await expect(bankNotice(page)).toHaveCount(0);
    const aboveBalance = await card(page).evaluate(
      (el) =>
        el.getBoundingClientRect().bottom <=
        (
          document.querySelector('[data-testid="balance"]') as Element
        ).getBoundingClientRect().top,
    );
    expect(aboveBalance).toBe(look !== 'new');
  });
}

test('light and dark: the card and its questions read well in both', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  const { email } = await signUpRecipient(page, testInfo);
  await joinTrial(email, 'new', 1);
  for (const look of ['light', 'dark']) {
    await page.evaluate(
      (value) => localStorage.setItem('tm-dash-look', value),
      look,
    );
    await openHome(page);
    await expect(page.locator(`main.dr[data-look="${look}"]`)).toBeVisible({
      timeout: 15_000,
    });
    await expect(card(page)).toBeVisible();
    await expectAccessible(page);
    await card(page).getByRole('button', { name: 'Answer' }).click();
    await sheet(page).getByRole('button', { name: 'Okay' }).click();
    await expectAccessible(page);
    await shoot(page, `questions-${look}`);
    await sheet(page).getByRole('button', { name: 'Close' }).click();
  }
});

test('staff read the counts and the comments, with emails masked', async ({
  page,
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
  });
  const member = await context.newPage();
  await quietLive(member);
  const { email } = await signUpRecipient(member, testInfo);
  await joinTrial(email, 'old', 1);
  const words = `<b>Bigger words</b> ${randomUUID().slice(0, 8)}`;
  await sql(
    `INSERT INTO dashboard_trial_answers
       (id, user_id, card, entry_id, group_name, state, dashboard, ease, hard, comment, created_at)
     SELECT gen_random_uuid(), u.id, 'three', p.id, 'old', 'answered', 'old', 'hard', '{find_tip}', $2, now()
       FROM users u JOIN dashboard_trial_people p ON p.email = lower(u.email)
      WHERE lower(u.email) = lower($1)`,
    [email, words],
  );
  await context.close();
  await enrolOwner(page, testInfo);
  await page.goto('/ops/switches');
  const said = page.getByTestId('dashboard-trial-feedback');
  await expect(said.getByTestId('trial-said-old')).toContainText(
    /Easy \d+ · Okay \d+ · Hard [1-9]/,
  );
  await expect(said.getByTestId('trial-said-old')).toContainText(
    /Finding a tip [1-9]/,
  );
  await expect(said.getByTestId('trial-said-easier')).toContainText(
    /Answered \d+ · Asked, no answer \d+ · Not asked yet \d+ · out of \d+ (person|people)/,
  );
  // Shown as typed, never as a page.
  const row = said.getByRole('listitem').filter({ hasText: words });
  await expect(row).toContainText('•••@');
  await expect(said).not.toContainText(email);
  await expectAccessible(page);
  const shots = process.env.TRIAL_SHOTS;
  const size = page.viewportSize();
  if (shots)
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await said.screenshot({ path: `${shots}/ops-answers-${width}.png` });
    }
  if (size) await page.setViewportSize(size);
});
