import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, identity, signInWithEmail } from './helpers';

// The home page is the approved landing prototype (apps/web/src/components/landing, spec in
// .claude/skills/tipme-landing). It has its own nav and footer; every other page keeps the shared
// header and footer. The release flag for business sign-up is not assumed: a Business button goes
// to /sign-up?for=business when it is on and to /for-businesses when it is off.

const BUSINESS_ROUTE = /^\/(sign-up\?for=business|for-businesses)$/;

const claim = (page: Page) => page.locator('form#claim');
const handle = (page: Page) => claim(page).locator('#handle');

test('the hero is the headline, the claim form and a free start', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(claim(page)).toHaveAttribute('action', '/sign-up');
  await expect(claim(page).getByRole('button')).toHaveText('Claim it');
  await expect(page.locator('#claimHint')).toContainText(/^Free to start\./);
});

test('the home page has its own nav and footer, and the shared ones are not on it', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.site-header')).toHaveCount(0);
  await expect(page.locator('.site-footer')).toHaveCount(0);
  const nav = page.getByRole('navigation', { name: 'Main', exact: true });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/sign-in',
  );
  for (const [name, href] of [
    ['How it works', '#how'],
    ['Pricing', '#pricing'],
    ['FAQ', '#faq'],
    ['Business', '#business'],
  ] as const)
    await expect(nav.getByRole('link', { name })).toHaveAttribute('href', href);
  const footer = page.getByRole('navigation', { name: 'Footer' });
  for (const [name, href] of [
    ['Our promise', '/#our-promise'],
    ['Careers', '/careers'],
    ['Privacy', '/legal/privacy'],
    ['Terms', '/legal/terms'],
  ] as const)
    await expect(footer.getByRole('link', { name })).toHaveAttribute(
      'href',
      href,
    );
  // The shared skip link still has a target.
  await expect(page.locator('main#main')).toHaveCount(1);
});

test('the shared header and footer are not in Home’s HTML, and every other page keeps them', async ({
  page,
  request,
}) => {
  const home = await (await request.get('/')).text();
  expect(home).not.toContain('class="site-header');
  expect(home).not.toContain('class="site-footer');
  const other = await (await request.get('/for-creators')).text();
  expect(other).toContain('class="site-header');
  expect(other).toContain('class="site-footer');
  // A missing address is still a 404, with the shared header and footer around the message.
  const missing = await request.get('/no-such-page-home-spec');
  expect(missing.status()).toBe(404);
  const missingHtml = await missing.text();
  expect(missingHtml).toContain('class="site-header');
  expect(missingHtml).toContain('class="site-footer');
  // Across a client navigation both ways: the header's logo goes Home, Back comes back.
  await page.goto('/for-creators');
  await expect(page.locator('.site-header')).toBeVisible();
  await expect(page.locator('.site-footer')).toBeVisible();
  await page.locator('.site-header a.brand').first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.lp .nav')).toBeVisible();
  // The page it came from may be kept, hidden, for Back (React's Activity): nothing of it shows.
  await expect(page.locator('.site-header:visible')).toHaveCount(0);
  await expect(page.locator('.site-footer:visible')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/for-creators$/);
  await expect(page.locator('.site-header')).toBeVisible();
  await expect(page.locator('.site-footer')).toBeVisible();
});

test('pricing: Free, Pro and Business with the Was and Now prices and real routes', async ({
  page,
}) => {
  await page.goto('/');
  const pricing = page.locator('#pricing');
  await expect(pricing.locator('.plan')).toHaveCount(3);
  await expect(pricing.locator('.plan').first()).toContainText('5%');
  const pro = pricing.locator('.plan.pro');
  await expect(pro).toContainText('3%');
  await expect(pro.locator('del')).toHaveText('Was ₦5,000');
  await expect(pro.locator('ins')).toHaveText('Now ₦3,000');
  const business = pricing.locator('.plan.bz');
  await expect(business.locator('del')).toHaveText('Was ₦10,000');
  await expect(business.locator('ins')).toHaveText('Now ₦5,000');
  await expect(pro.locator('.off')).toHaveText(', 40% off,');
  await expect(business.locator('.off')).toHaveText(', 50% off,');
  // The struck price and its discount share a line.
  const was = (await pro.locator('del').boundingBox())!;
  const off = (await pro.locator('.off').boundingBox())!;
  expect(
    Math.abs(was.y + was.height / 2 - (off.y + off.height / 2)),
  ).toBeLessThan(8);
  await expect(pricing.getByText('₦2,000').first()).toBeVisible();
  await expect(
    pricing.getByRole('link', { name: 'Start free' }),
  ).toHaveAttribute('href', '/sign-up');
  await expect(
    pricing.getByRole('link', { name: /^Go Pro for/ }),
  ).toHaveAttribute('href', '/pro');
  await expect(
    business.getByRole('link', { name: 'Start with your business' }),
  ).toHaveAttribute('href', BUSINESS_ROUTE);
});

test('the page states the withdrawal time plainly', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.lp')).toContainText(
    'Withdrawals usually instant',
  );
  await expect(page.locator('.lp')).toContainText(
    'Your first withdrawal can take up to 30 minutes',
  );
  await expect(page.locator('.lp')).not.toContainText('always');
});

test('the handle typed on Home is waiting, lowercased, at the handle step of sign-up', async ({
  page,
}, testInfo) => {
  const who = identity(testInfo);
  // Capitals typed on Home: the form lowercases them, as the handle rule requires.
  await page.goto('/');
  // Typed before hydration, the name would be replaced by the hydrated (empty) field.
  await expect(claim(page)).toHaveAttribute('data-ready', 'true');
  await handle(page).fill(who.handle.toUpperCase());
  await claim(page).getByRole('button', { name: 'Claim it' }).click();
  await expect(page).toHaveURL(/\/sign-up\?handle=/);
  // Through the email and the code (the handle must survive both) to the handle step.
  await signInWithEmail(page, who.email, page.url());
  const field = page.getByLabel('Username');
  await expect(field).toHaveValue(who.handle);
  await expect(page.getByText(`@${who.handle} is available`)).toBeVisible();
  // Still editable.
  await field.fill(`${who.handle}_x`);
  await expect(field).toHaveValue(`${who.handle}_x`);
});

test('a handle in the sign-up link that breaks the handle rule prefills nothing', async ({
  page,
}, testInfo) => {
  const who = identity(testInfo);
  await signInWithEmail(page, who.email, '/sign-up?handle=not%20a-handle!');
  await expect(page.getByLabel('Username')).toBeVisible();
  await expect(page.getByLabel('Username')).toHaveValue('');
});

test('the FAQ opens from the keyboard', async ({ page }) => {
  await page.goto('/');
  const second = page.locator('#faq details').nth(1);
  await expect(second).not.toHaveAttribute('open', '');
  await second.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('open', '');
});

test('with reduced motion everything is visible and nothing loops', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  // Reveal elements show at once, without scrolling to them.
  const hidden = await page.evaluate(
    () =>
      [...document.querySelectorAll('.lp .rv, .lp .rl, .lp .rr, .lp .rs')]
        .filter((n) => Number(getComputedStyle(n).opacity) < 1)
        .map((n) => n.className).length,
  );
  expect(hidden).toBe(0);
  const looping = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === 'running' &&
            a.effect?.getComputedTiming().iterations === Infinity &&
            (a.effect as KeyframeEffect | null)?.target?.closest('.lp'),
        ).length,
  );
  expect(looping).toBe(0);
});

test('lite mode (?lite=1) loads no three.js and keeps the poster', async ({
  page,
}) => {
  const scripts: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script')
      scripts.push(response.text().catch(() => ''));
  });
  await page.goto('/?lite=1');
  await page.waitForLoadState('load');
  // Past the idle moment the 3D scene would otherwise start in.
  await page.waitForTimeout(3000);
  await expect(page.locator('html')).toHaveClass(/\blite\b/);
  await expect(page.locator('#poster')).toBeVisible();
  await expect(page.locator('#poster')).not.toHaveClass(/\bgone\b/);
  // Lite never starts WebGL, so neither the 3D hero nor the shader makes its canvas: the shader's
  // box is display:none and the final CTA shows the still gradient.
  await expect(page.locator('.lp #fx')).toBeHidden();
  await expect(page.locator('.lp #stage canvas, .lp #fx canvas')).toHaveCount(
    0,
  );
  await expect(page.locator('.lp .final')).not.toHaveCSS(
    'background-image',
    'none',
  );
  const bodies = await Promise.all(scripts);
  expect(bodies.some((text) => text.includes('WebGLRenderer'))).toBe(false);
});

test('the page has no accessibility violations, at desktop and on a phone', async ({
  page,
}) => {
  await page.goto('/');
  await expectAccessible(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expectAccessible(page);
});

test(
  'on a phone there is no sideways scroll',
  { tag: '@mobile' },
  async ({ page }) => {
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${width}px`,
      ).toBe(true);
    }
  },
);

test('the FAQ hydrates cleanly: the first question is still open and nothing reports a mismatch', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const items = page.locator('#faq details');
  await expect(items).toHaveCount(8);
  await expect(items.nth(0)).toHaveAttribute('open', '');
  await expect(page.locator('#faq details[open]')).toHaveCount(1);
  expect(
    errors.filter((e) => /hydrat|didn.t match|#418|#423|#425/i.test(e)),
  ).toEqual([]);
});

test('the FAQ is an accordion: opening a question closes the open one, and the clicked question stays put', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const items = page.locator('#faq details');
  await expect(items.nth(0)).toHaveAttribute('open', '');
  const third = items.nth(2).locator('summary');
  await third.scrollIntoViewIfNeeded();
  const before = (await third.boundingBox())!.y;
  await third.click();
  await expect(items.nth(2)).toHaveAttribute('open', '');
  await expect(page.locator('#faq details[open]')).toHaveCount(1);
  const after = (await third.boundingBox())!.y;
  expect(Math.abs(after - before)).toBeLessThanOrEqual(3);
  // The keyboard opens one too, and it closes the third.
  await items.nth(5).locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(items.nth(5)).toHaveAttribute('open', '');
  await expect(page.locator('#faq details[open]')).toHaveCount(1);
  // Without the shared name (a browser that ignores it), the script still keeps one open.
  await page.evaluate(() =>
    document
      .querySelectorAll('#faq details')
      .forEach((d) => d.removeAttribute('name')),
  );
  await items.nth(1).locator('summary').click();
  await expect(items.nth(1)).toHaveAttribute('open', '');
  await expect(page.locator('#faq details[open]')).toHaveCount(1);
});

test('pricing on a phone: compact cards that fit, buttons right under the lists, the next card peeking', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.locator('#plans').scrollIntoViewIfNeeded();
  const cards = await page.evaluate(() =>
    [...document.querySelectorAll('#plans .plan')].map((c) => {
      const r = c.getBoundingClientRect();
      const ul = c.querySelector('ul')!.getBoundingClientRect();
      const btn = c.querySelector('.pill')!.getBoundingClientRect();
      return {
        h: r.height,
        left: r.left,
        gap: btn.top - ul.bottom,
        btn: btn.height,
        bottomInside: btn.bottom <= r.bottom,
      };
    }),
  );
  expect(cards).toHaveLength(3);
  for (const c of cards) {
    expect(c.h).toBeLessThanOrEqual(844 * 0.7);
    expect(c.gap).toBeLessThanOrEqual(24);
    expect(c.btn).toBeGreaterThanOrEqual(44);
    expect(c.bottomInside).toBe(true);
  }
  expect(cards[1]!.left).toBeLessThan(390);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
});
