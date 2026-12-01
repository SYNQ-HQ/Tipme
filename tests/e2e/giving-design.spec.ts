import {
  expect as baseExpect,
  test,
  type Locator,
  type Page,
} from '@playwright/test';
import { signUpRecipient } from './helpers';
import { accountOf } from './business-fixtures';
import { seedGift, seedGifts, seedOrganisation } from './giving-fixtures';
import { enrolOwner } from './ops-helpers';

// TipMe Giving, final review B I4: the owner's 28 Nov design tests, one compact test per surface
// (the give flow, the receipt, the dashboard overview, the plan and one ops page):
//   - it fits with no sideways scroll at 320, 390 and 430 px, and at 640 CSS px (1280 at 200% zoom);
//   - in forced colours a chosen, pressed or current state keeps a cue of its own beyond colour
//     taken away (an outline, a heavier edge or a system highlight), and every surface keeps edges;
//   - with reduced motion nothing animates and nothing slides on press or hover.
// The e2e stack runs with the `giving` switch on.

const WIDTHS = [
  { width: 320, height: 720 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  // 1280 × 900 at 200% zoom.
  { width: 640, height: 450 },
];

// Each test walks four widths and two media settings (and a sign-up on the dashboard ones).
test.describe.configure({ timeout: 90_000 });
const expect = baseExpect.configure({ timeout: 15_000 });

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/** At every width, `check` runs on a page laid out at that width; each must fit. */
async function fitsAtEveryWidth(page: Page, check: () => Promise<void>) {
  const wrong: number[] = [];
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await check();
    if (!(await fits(page))) wrong.push(size.width);
  }
  expect(wrong, 'widths with sideways scroll').toEqual([]);
}

/**
 * What tells one element apart from its neighbours once forced colours have repainted it: the
 * outline, the edge and the system colours it is painted with. A chosen state must differ here.
 */
const cueOf = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      outline:
        style.outlineStyle === 'none'
          ? 'none'
          : `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
      border: `${style.borderTopStyle} ${style.borderTopWidth} ${style.borderTopColor}`,
      background: style.backgroundColor,
      color: style.color,
      decoration: style.textDecorationLine,
    };
  });

/** Polled: forced colours reach the computed style a frame after emulateMedia. */
async function expectOwnCue(chosen: Locator, other: Locator) {
  await expect
    .poll(async () =>
      JSON.stringify(await cueOf(chosen)) === JSON.stringify(await cueOf(other))
        ? `same cue: ${JSON.stringify(await cueOf(chosen))}`
        : 'own cue',
    )
    .toBe('own cue');
}

const edgeOf = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return style.borderTopStyle === 'none' || style.borderTopWidth === '0px'
      ? 'none'
      : style.borderTopStyle;
  });

/**
 * With reduced motion: no animation long enough to be seen is running, and no control in the page
 * can move (`transform`) on press or hover. Reduced motion's global rule shortens both to a
 * hundredth of a millisecond, so what counts is anything over 1 ms (as checkout.spec.ts does).
 */
async function expectStill(page: Page) {
  await page.waitForTimeout(400);
  const moving = await page.evaluate(() => {
    const running = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === 'running' &&
          Number(animation.effect?.getComputedTiming().duration ?? 0) > 1,
      )
      .map((animation) => {
        const target = (animation.effect as KeyframeEffect | null)?.target;
        return `animation on ${target instanceof Element ? target.className : '?'}`;
      });
    const sliding = [
      ...document.querySelectorAll(
        'main button, main a, main [role="button"], main label',
      ),
    ]
      .filter((element) => {
        const style = getComputedStyle(element);
        const properties = style.transitionProperty.split(',');
        const durations = style.transitionDuration.split(',');
        return properties.some((property, index) => {
          const name = property.trim();
          // Seconds; reduced motion's global rule leaves 0.01 ms, which nobody sees.
          const ms =
            parseFloat(durations[index % durations.length] ?? '0') * 1000;
          return (name === 'transform' || name === 'all') && ms > 1;
        });
      })
      .map((element) => {
        const style = getComputedStyle(element);
        return `transition on ${element.tagName.toLowerCase()}.${element.className || `(in ${element.parentElement?.className})`} [${style.transitionProperty} ${style.transitionDuration}]`;
      });
    return [...new Set([...running, ...sliding])];
  });
  expect(moving).toEqual([]);
}

const step = (page: Page, name: string) =>
  page.getByRole('main').getByRole('heading', { level: 2, name });

test('the give flow: fits at every width, keeps its chosen states in forced colours, and keeps still', async ({
  page,
}) => {
  const org = await seedOrganisation();
  const main = page.getByRole('main');
  const categories = main.getByRole('list', { name: 'Categories' });
  await fitsAtEveryWidth(page, async () => {
    await page.goto(`/give/${org.slug}`);
    await expect(categories).toBeVisible();
    expect(await fits(page), 'categories').toBe(true);
    await categories.getByRole('button', { name: 'Offering' }).click();
    await expect(step(page, 'How much would you like to give?')).toBeFocused();
    expect(await fits(page), 'amount').toBe(true);
    await main.getByText('₦5,000', { exact: true }).click();
    await main.getByRole('button', { name: 'Continue' }).click();
    await expect(step(page, 'Anything to add?')).toBeFocused();
    expect(await fits(page), 'details').toBe(true);
    await main.getByRole('button', { name: 'Continue' }).click();
    await expect(step(page, 'Check your gift')).toBeFocused();
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.goto(`/give/${org.slug}`);
  await expectStill(page);
  await categories.getByRole('button', { name: 'Offering' }).click();
  // The amount chosen keeps its mark.
  await main.getByText('₦5,000', { exact: true }).click();
  const checked = main.locator('.tm-choice input:checked + span');
  await expect(checked).toHaveCount(1);
  await expect
    .poll(() => checked.evaluate((el) => getComputedStyle(el).outlineStyle))
    .not.toBe('none');
  await expectStill(page);
  // Back to the categories: the one chosen before keeps a cue of its own (B M7).
  await main.getByRole('button', { name: 'Back' }).click();
  await expect(
    step(page, 'What would you like to give towards?'),
  ).toBeFocused();
  const chosen = categories.getByRole('button', { name: 'Offering' });
  await expect(chosen).toHaveAttribute('aria-current', 'true');
  await expectOwnCue(chosen, categories.getByRole('button', { name: 'Tithe' }));
  await expect
    .poll(() => edgeOf(categories.getByRole('button', { name: 'Tithe' })))
    .not.toBe('none');
  await expectStill(page);
});

test('the receipt: fits at every width, keeps its edges in forced colours, and keeps still while it checks', async ({
  page,
}) => {
  const org = await seedOrganisation();
  const paid = await seedGift({
    organisationId: org.organisationId,
    categoryId: org.categories.offering!,
    status: 'successful',
  });
  const waiting = await seedGift({
    organisationId: org.organisationId,
    categoryId: org.categories.offering!,
    status: 'pending',
  });
  const heading = page.getByRole('heading', { level: 1 });
  await page.goto(paid.link);
  await expect(heading).toContainText('Thank you for giving');
  await fitsAtEveryWidth(page, async () => {
    await expect(heading).toBeVisible();
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  for (const selector of ['.gift-receipt__card', '.gift-receipt__tick'])
    await expect
      .poll(() => edgeOf(page.locator(selector)), { message: selector })
      .not.toBe('none');
  await expectStill(page);

  // Checking: the pulse waits still.
  await page.goto(waiting.link);
  await expect(heading).toHaveText('Checking your gift');
  await fitsAtEveryWidth(page, async () => {
    await expect(heading).toBeVisible();
  });
  await expectStill(page);
});

test('the dashboard overview: fits at every width, the chosen period keeps its cue in forced colours, and keeps still', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const { organisationId, categories } = await seedOrganisation({
    owner: userId,
  });
  await seedGifts({ organisationId, categoryId: categories.tithe!, count: 6 });
  const overview = page.getByRole('region', { name: 'Giving', exact: true });
  await page.goto(`/dashboard/giving?org=${organisationId}`);
  await expect(overview).toBeVisible();
  await fitsAtEveryWidth(page, async () => {
    await expect(overview).toBeVisible();
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const period = overview.getByRole('group', { name: 'Period' });
  const pressed = period.locator('[aria-pressed="true"]');
  await expect(pressed).toHaveCount(1);
  await expectOwnCue(pressed, period.locator('[aria-pressed="false"]').first());
  await expectStill(page);
});

const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86_400_000;

test('the plan: fits at every width, its ticks and choice stay visible in forced colours, and keeps still', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const { organisationId } = await seedOrganisation({ owner: userId });
  const now = Date.now();
  // In the server's shapes (as giving-pro.spec.ts answers them): on Pro, with more categories and
  // admins than Giving Free keeps, so the owner has ticks and a choice to make.
  const categories = [
    'Tithe',
    'Offering',
    'Thanksgiving',
    'Building Project',
    'Welfare',
    'Other',
    'Youth',
    'Missions',
  ].map((name, position) => ({
    id: `00000000-0000-7000-8000-00000000000${position + 1}`,
    name,
    icon: 'gift',
    position,
    giftsLast90Days: 8 - position,
  }));
  const admins = ['Ngozi Bello', 'Tunde Okafor'].map((name, i) => ({
    adminId: `00000000-0000-7000-8000-0000000000a${i + 1}`,
    name,
    joinedAt: iso(now - (400 - i * 100) * DAY),
  }));
  const keep = {
    limit: 6,
    categories,
    admins,
    chosen: false,
    categoriesChosen: false,
    keep: {
      categoryIds: categories.slice(0, 6).map((row) => row.id),
      adminId: admins[0]!.adminId,
    },
    paused: { categories: 0, admins: 0 },
  };
  const pro = {
    plan: 'pro',
    priceMinor: '700000',
    period: {
      startsAt: iso(now - 10 * DAY),
      endsAt: iso(now + 20 * DAY),
      graceEndsAt: iso(now + 34 * DAY),
      status: 'ACTIVE',
    },
    next: null,
    openPurchase: null,
    lapsedAt: null,
    billingOn: true,
  };
  await page.route(
    `**/v1/me/giving/organisations/${organisationId}/pro**`,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: route.request().url().endsWith('/pro/keep') ? keep : pro,
        }),
      }),
  );
  const plan = page.getByRole('region', { name: 'Plan' });
  await page.goto(`/dashboard/giving?org=${organisationId}`);
  await expect(plan.getByTestId('giving-keep')).toBeVisible();
  await fitsAtEveryWidth(page, async () => {
    await expect(plan.getByTestId('giving-keep')).toBeVisible();
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const ticked = plan.getByRole('checkbox', { checked: true });
  await expect(ticked).toHaveCount(6);
  const radio = plan.getByRole('radio', { name: 'Ngozi Bello' });
  await expect(radio).toBeChecked();
  // Native controls: forced colours paints their checked marks with system colours.
  for (const control of [ticked.first(), radio])
    expect(
      await control.evaluate((el) => getComputedStyle(el).appearance),
    ).not.toBe('none');
  await expect(radio).toBeVisible();
  await expectStill(page);
});

test('an ops Giving page: fits at every width, the current tab keeps its cue in forced colours, and keeps still', async ({
  page,
}, testInfo) => {
  await enrolOwner(page, testInfo);
  const org = await seedOrganisation({ name: 'Hope Chapel' });
  await page.goto(`/ops/giving/organisations/${org.organisationId}`);
  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { name: 'Hope Chapel', level: 1 }),
  ).toBeVisible();
  await fitsAtEveryWidth(page, async () => {
    await expect(
      main.getByRole('heading', { name: 'Hope Chapel', level: 1 }),
    ).toBeVisible();
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const tabs = page.getByRole('navigation', { name: 'Giving' });
  const current = tabs.locator('a[aria-current="page"]');
  await expect(current).toHaveCount(1);
  await expectOwnCue(current, tabs.locator('a:not([aria-current])').first());
  await expectStill(page);
});
