import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, identity, signInWithEmail } from './helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// Home, rebuilt to the HomepageV2 board (docs/design/redesign/boards/HomepageV2.dc.html, 9 Dec 2026).

test('the headline and the three promises are the redesign’s words', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Let people celebrate you for the things you do.',
  );
  await expect(
    page.getByText('Receive tips in USD, EUR, GBP, NGN & stablecoins'),
  ).toBeVisible();
  for (const line of [
    'Free to start',
    'Ready in a minute',
    'Withdraw to your bank',
  ])
    await expect(page.locator('.home-checks').getByText(line)).toBeVisible();
});

test('the header and footer keep the original logo, and the page ships no drawn copy of it', async ({
  page,
}) => {
  await page.goto('/');
  for (const place of ['.site-header', '.site-footer']) {
    const mark = page.locator(`${place} .wordmark`).first();
    await expect(mark).toBeVisible();
    // The owner's two PNG masks (public/brand), exactly as the rest of the site draws it.
    const masks = await mark.evaluate((node) => {
      const read = (pseudo: string) =>
        getComputedStyle(node, pseudo).maskImage || '';
      return read('::before') + read('::after');
    });
    expect(masks).toContain('tipme-wordmark-ink.png');
    expect(masks).toContain('tipme-wordmark-accent.png');
  }
  // The design export's traced SVG logo is a stand-in and must not be in the page.
  await expect(page.locator('main svg[aria-label="TipMe"]')).toHaveCount(0);
  await expect(
    page.locator('main [role="img"][aria-label="TipMe"]'),
  ).toHaveCount(0);
});

test('the steps are tabs: arrows, Home and End choose, and only the chosen tab is a tab stop', async ({
  page,
}) => {
  await page.goto('/');
  const list = page.getByRole('tablist', { name: 'Choose your side' });
  const tipped = list.getByRole('tab', { name: 'If you get tipped' });
  const tipping = list.getByRole('tab', { name: 'If you’re tipping' });
  await expect(tipped).toHaveAttribute('aria-selected', 'true');
  await expect(tipped).toHaveAttribute('tabindex', '0');
  await expect(tipping).toHaveAttribute('tabindex', '-1');
  const steps = page.locator('main');
  for (const step of ['Make it yours', 'Share it anywhere', 'Get your tips'])
    await expect(steps.getByRole('heading', { name: step })).toBeVisible();
  await expect(steps.getByText('Scan or tap')).toBeHidden();

  await tipping.click();
  await expect(tipping).toHaveAttribute('aria-selected', 'true');
  for (const step of ['Scan or tap', 'Pick an amount', 'Get a thank-you'])
    await expect(steps.getByRole('heading', { name: step })).toBeVisible();
  await expect(steps.getByText('Make it yours')).toBeHidden();
  await expect(
    page.getByRole('heading', { name: 'Tip in three steps.' }),
  ).toBeVisible();
  // The panel is labelled by its tab.
  await expect(
    page.getByRole('tabpanel', { name: 'If you’re tipping' }),
  ).toBeVisible();

  await tipping.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tipped).toHaveAttribute('aria-selected', 'true');
  await expect(tipped).toBeFocused();
  await page.keyboard.press('End');
  await expect(tipping).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tipped).toBeFocused();
  await expect(
    page.getByRole('heading', { name: 'Tipped in three steps.' }),
  ).toBeVisible();
});

test('home states the fee and the minimum plainly, and its buttons go to real routes', async ({
  page,
}) => {
  await page.goto('/');
  const pricing = page.locator('#pricing');
  await expect(
    pricing.getByRole('heading', { name: 'Honest, simple fees.' }),
  ).toBeVisible();
  await expect(pricing.locator('.home-plan').first()).toContainText('5%');
  await expect(pricing.locator('.home-plan--pro')).toContainText('3%');
  await expect(pricing.getByText('The smallest tip is ₦2,000.')).toBeVisible();
  // Not the old ₦1,000 minimum; Zainab's ₦1,000,000 example is another amount.
  expect(await page.content()).not.toMatch(/₦1,000(?![,\d])/);
  // No Pro price: the design shows none, and none has been decided.
  await expect(pricing).not.toContainText(/per month|\/month|monthly price/i);
  await expect(
    pricing.getByRole('link', { name: 'Start free' }),
  ).toHaveAttribute('href', '/sign-up');
  await expect(pricing.getByRole('link', { name: 'Go Pro' })).toHaveAttribute(
    'href',
    '/pro',
  );
});

test('the hero tip demo is a picture: Zainab’s amounts, a pretend Tip, no request, then it settles', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const zainab = page.getByRole('group', { name: /Zainab’s example tip page/ });
  await expect(zainab.locator('.home-amount')).toHaveText([
    '₦100k',
    '₦500k',
    '₦1M',
  ]);
  await expect(zainab.locator('.home-amount[aria-pressed="true"]')).toHaveText(
    '₦500k',
  );
  const tip = zainab.getByRole('button', { name: /^Tip/ });
  await expect(tip).toHaveText(/Tip\s*₦500,000/);
  await zainab.getByRole('button', { name: '₦1M' }).click();
  await expect(zainab.getByRole('button', { name: '₦1M' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(tip).toHaveText(/Tip\s*₦1,000,000/);
  const requests: string[] = [];
  page.on('request', (request) => {
    // Home's own view beacon is page chrome too; WebKit can send it late (dev, b7bd8714).
    if (request.postData()?.includes('"name":"landing_viewed"')) return;
    requests.push(request.url());
  });
  await tip.click();
  await expect(tip).toHaveText(/Tip sent/);
  // Page chrome (link prefetches, the vitals beacon) may talk; nothing about a tip does.
  expect(
    requests.filter(
      (url) => url.startsWith(API_ORIGIN) && !url.endsWith('/v1/vitals'),
    ),
  ).toEqual([]);
  expect(page.url()).toBe(`${WEB_ORIGIN}/`);
  await expect(tip).toHaveText(/Tip\s*₦1,000,000/, { timeout: 5000 });
});

/**
 * Drags a hero card by its cover (never a button) and returns the mouse. The cards are tilted, so
 * the corner of a card's bounding box is off the card (a press 12px in from it landed on the purple
 * panel, and nothing was dragged): the press goes 30px in from the left of the cover's box, at its
 * middle, which is on the cover and clear of the cards in front. A press before the page has
 * hydrated starts nothing, so it is pressed again until the card says it is held.
 */
const dragCard = async (page: Page, card: string, dx: number, dy: number) => {
  const drag = page.locator(`.home-drag--${card}`);
  let at = { x: 0, y: 0 };
  let pressed = false;
  await expect(async () => {
    if (pressed) await page.mouse.up();
    const cover = (await drag.locator('.home-card__cover').boundingBox())!;
    at = { x: cover.x + 30, y: cover.y + cover.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    pressed = true;
    // TEMPORARY diagnostic (remove once the CI drag failure is understood).
    if ((await drag.getAttribute('data-dragging')) !== 'true')
      console.log(
        'drag-diag',
        JSON.stringify(
          await page.evaluate(
            ([x, y, sel]) => {
              const chain: string[] = [];
              for (
                let n = document.elementFromPoint(x!, y!);
                n && chain.length < 8;
                n = n.parentElement
              )
                chain.push(`${n.tagName}.${[...n.classList].join('.')}`);
              const stage = document.querySelector('.home-stage');
              const card = document.querySelector(sel as string);
              return {
                at: [x, y],
                chain,
                scrollY: window.scrollY,
                hydrated: stage
                  ? Object.keys(stage).some((k) => k.startsWith('__react'))
                  : 'no stage',
                cardRect: card?.getBoundingClientRect().toJSON(),
                cardStyle: card
                  ? {
                      pe: getComputedStyle(card).pointerEvents,
                      transform: getComputedStyle(card).transform,
                      opacity: getComputedStyle(card).opacity,
                    }
                  : null,
              };
            },
            [at.x, at.y, `.home-drag--${card}`] as const,
          ),
        ),
      );
    await expect(drag).toHaveAttribute('data-dragging', 'true', {
      timeout: 1000,
    });
  }).toPass({ timeout: 15_000 });
  await page.mouse.move(at.x + dx, at.y + dy, { steps: 6 });
  return page.mouse;
};
const offsetOf = (page: Page, card: string) =>
  page
    .locator(`.home-drag--${card}`)
    .evaluate((node) => (node as HTMLElement).style.transform);

test('the hero cards drag with a mouse, come to the front, spring on release and reset', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(page.locator('.home-drag--tobi')).toBeVisible();
  const mouse = await dragCard(page, 'tobi', 70, 40);
  // While held: lifted and not animating its own move.
  await expect(page.locator('.home-drag--tobi')).toHaveAttribute(
    'data-dragging',
    'true',
  );
  expect(await offsetOf(page, 'tobi')).toMatch(
    /translate\(70px, 40px\) scale\(1\.04\)/,
  );
  expect(
    await page
      .locator('.home-drag--tobi')
      .evaluate((node) => getComputedStyle(node).cursor),
  ).toBe('grabbing');
  await mouse.up();
  await expect(page.locator('.home-drag--tobi')).not.toHaveAttribute(
    'data-dragging',
    /.*/,
  );
  expect(await offsetOf(page, 'tobi')).toBe('translate(70px, 40px)');
  // Grabbed last, so in front of all four.
  const z = await page
    .locator('.home-drag')
    .evaluateAll((nodes) =>
      nodes.map((node) => Number(getComputedStyle(node).zIndex)),
    );
  expect(Math.max(...z)).toBe(
    Number(
      await page
        .locator('.home-drag--tobi')
        .evaluate((n) => getComputedStyle(n).zIndex),
    ),
  );
  // The pills and Tip are buttons: pressing one is not a drag.
  const before = await offsetOf(page, 'zainab');
  await page.getByRole('button', { name: '₦100k' }).click();
  expect(await offsetOf(page, 'zainab')).toBe(before);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect.poll(() => offsetOf(page, 'tobi')).toBe('translate(0px, 0px)');
});

test('the hero cards: touch-action none on the cards only, an aria-labelled QR, a polite note', async ({
  page,
}) => {
  await page.goto('/');
  for (const card of ['tobi', 'zainab', 'toast', 'qr'])
    expect(
      await page
        .locator(`.home-drag--${card}`)
        .evaluate((n) => getComputedStyle(n).touchAction),
    ).toBe('none');
  expect(
    await page.locator('main').evaluate((n) => getComputedStyle(n).touchAction),
  ).not.toBe('none');
  await expect(
    page.getByRole('img', { name: 'Example TipMe QR code' }),
  ).toBeVisible();
  await expect(page.locator('.home-toast__text')).toHaveAttribute(
    'aria-live',
    'polite',
  );
  // The panel's waves, the equaliser and the heart are decoration.
  await expect(page.locator('.home-panel svg')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  await expect(page.locator('.home-eq')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.home-cta__heart')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
});

test(
  'on a phone the card cluster is scaled to fit, stays draggable, and its buttons keep 44px @mobile',
  { tag: '@mobile' },
  async ({ page }) => {
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      const stage = page.locator('.home-stage');
      await expect(stage).toBeVisible();
      const box = (await stage.boundingBox())!;
      expect(box.width, `${width}px`).toBeLessThanOrEqual(width);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      // Scaled down: the whole 460px drawing fits the column.
      await expect
        .poll(() =>
          stage.evaluate((n) =>
            Number(getComputedStyle(n).getPropertyValue('--home-s')),
          ),
        )
        .toBeLessThan(1);
      for (const button of [
        page.locator('.home-amount').first(),
        page.locator('.home-tip'),
        page.getByRole('button', { name: 'Reset' }),
        page.getByRole('tab').first(),
      ])
        expect(
          (await button.boundingBox())!.height,
          `${width}px`,
        ).toBeGreaterThanOrEqual(43.5);
      // Still draggable: the offset follows the finger, in the drawing's own pixels.
      await page.locator('.home-drag--tobi').scrollIntoViewIfNeeded();
      const mouse = await dragCard(page, 'tobi', 40, 20);
      await mouse.up();
      const match = (await offsetOf(page, 'tobi')).match(
        /translate\(([-\d.]+)px/,
      );
      expect(Number(match?.[1])).toBeGreaterThan(40);
    }
  },
);

test('the built-for rows: each role once for a screen reader, tags that pause on hover, rows that run opposite ways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const lists = page.locator('.home-set');
  // Two rows, the first copy read out and the other three hidden, each.
  await expect(lists.locator(':scope[aria-hidden="true"]')).toHaveCount(6);
  await expect(
    page
      .getByRole('list', { name: 'Who TipMe is built for, first row' })
      .getByRole('listitem'),
  ).toHaveCount(8);
  for (const role of ['Streamers', 'DJs', 'Bartenders', 'Makeup artists'])
    await expect(
      page
        .getByRole('listitem')
        .filter({ hasText: new RegExp(`^${role}$`) })
        .first(),
    ).toBeAttached();
  const marq = page.locator('.home-marq');
  const state = (n: number) =>
    marq.nth(n).evaluate((node) => {
      const style = getComputedStyle(node);
      return [
        style.animationName,
        style.animationDirection,
        style.animationPlayState,
      ].join(' ');
    });
  expect(await state(0)).toBe('home-marq normal running');
  expect(await state(1)).toBe('home-marq reverse running');
  // The tags never stand still, so locator.hover() (which waits for a stable element) can't reach
  // one. The rows come into view with the mouse elsewhere (off screen they pause on their own), and
  // the mouse goes to where a tag is now, as a person's would.
  await page.mouse.move(1, 1);
  await page.locator('.home-rows').scrollIntoViewIfNeeded();
  await expect.poll(() => state(0)).toBe('home-marq normal running');
  const tag = await page
    .locator('.home-row')
    .first()
    .evaluate((row) => {
      const width = document.documentElement.clientWidth;
      for (const chip of row.querySelectorAll('.home-chip')) {
        const box = chip.getBoundingClientRect();
        const x = box.left + box.width / 2;
        if (x > 150 && x < width - 150)
          return { x, y: box.top + box.height / 2 };
      }
      return null;
    });
  expect(tag, 'a tag well inside the screen').not.toBeNull();
  await page.mouse.move(tag!.x, tag!.y);
  await expect.poll(() => state(0)).toContain('paused');
  expect(await state(1)).toContain('paused');
  // Really still: the tag under the mouse is where it was a moment later.
  const left = () =>
    page
      .locator('.home-row')
      .first()
      .evaluate(
        (row) => row.querySelector('.home-marq')!.getBoundingClientRect().left,
      );
  const before = await left();
  await page.waitForTimeout(500);
  expect(await left()).toBe(before);
  // And the mouse leaving lets them run again.
  await page.mouse.move(1, 1);
  await expect.poll(() => state(0)).toBe('home-marq normal running');
  expect(await state(1)).toBe('home-marq reverse running');
});

test('with reduced motion nothing on home runs, and the roles are laid out to read', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.home-chip').first()).toBeVisible();
  const running = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === 'running' &&
            (a.effect as KeyframeEffect | null)?.target?.closest('.home-page'),
        ).length,
  );
  expect(running).toBe(0);
  // The notification keeps its first sample tip.
  const first = await page.locator('.home-toast__text').innerText();
  await page.waitForTimeout(4200);
  expect(await page.locator('.home-toast__text').innerText()).toBe(first);
});

test('with motion allowed the entrances, floats, bounce, heartbeat, equaliser and rows run', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await expect
    .poll(() =>
      page.evaluate(() =>
        [
          ...new Set(
            document
              .getAnimations()
              .filter((a) =>
                (a.effect as KeyframeEffect | null)?.target?.closest(
                  '.home-page',
                ),
              )
              .map((a) => (a as CSSAnimation).animationName),
          ),
        ].sort(),
      ),
    )
    .toEqual(
      expect.arrayContaining([
        'home-beat',
        'home-bounce',
        'home-eq',
        'home-float',
        'home-marq',
        'v2-up',
      ]),
    );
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

test('the handle typed on Home is waiting, lowercased, at the handle step of sign-up', async ({
  page,
}, testInfo) => {
  const who = identity(testInfo);
  // Capitals typed on Home: sign-up lowercases them, as the handle rule requires.
  const typed = who.handle.toUpperCase();
  await page.goto('/');
  const form = page.getByRole('form', { name: 'Claim your link' });
  await form.getByLabel('Your username').fill(typed);
  // The claim form's button reads "Claim username" (owner, 18 Nov 2026); the nav keeps "Get tipped".
  await form.getByRole('button', { name: 'Claim username' }).click();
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

test('the claim field says capitals become lowercase', async ({ page }) => {
  await page.goto('/');
  const field = page.getByLabel('Your username');
  await expect(field).toHaveAttribute('title', /lowercase/);
  expect(
    await field.evaluate((input) => getComputedStyle(input).textTransform),
  ).toBe('lowercase');
});
