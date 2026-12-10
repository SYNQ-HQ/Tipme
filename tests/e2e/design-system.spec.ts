import { expect, test } from '@playwright/test';
import { buttonInk, look } from './helpers';

test('the lever is one tab stop, and arrow keys move and select', async ({
  page,
}) => {
  await page.goto('/design-system');
  const lever = page.getByRole('radiogroup', { name: 'Plan' });
  // One tab stop: only the checked option is in the tab order.
  await expect(lever.getByRole('radio', { name: 'Pro' })).toHaveAttribute(
    'tabindex',
    '-1',
  );
  await lever.getByRole('radio', { name: 'Free' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(lever.getByRole('radio', { name: 'Pro' })).toBeChecked();
  await expect(lever.getByRole('radio', { name: 'Pro' })).toBeFocused();
});

// The flat buttons (DECISION-LOG, 9 Dec 2026): a press goes in at once, a little smaller (scale .97)
// with no shadow, in 90ms, and the release springs back. Reduced motion keeps the colour changes and
// drops the movement. The suite runs with reduced motion, so the test turns it off first.
test('pressing a button sinks it in at once, smaller and without a shadow, and not under reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/design-system');
  const button = page.getByRole('button', { name: 'Continue' });
  const state = () =>
    button.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        transform: style.transform,
        shadow: style.boxShadow,
        duration: style.transitionDuration,
      };
    });
  const box = (await button.boundingBox())!;
  // The exact press (ink, rise, sink, shadow, timing) is look; no movement under reduced motion
  // (below) stays enforced.
  await look(async () => {
    // The ink is pinned here once (#0b0b0b, the approved primary key colour), so a token that drifts
    // (back to pure black, say) fails; other tests read it through buttonInk().
    expect(await buttonInk(page)).toBe('rgb(11, 11, 11)');
    await expect(button).toHaveCSS('background-color', 'rgb(11, 11, 11)');
    // A real pointer hovers first: the key rises 2px with a shadow, so "no shadow" below is the press.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect
      .poll(async () => (await state()).transform)
      .toBe('matrix(1, 0, 0, 1, 0, -2)');
    expect((await state()).shadow).not.toBe('none');
    await page.mouse.down();
    await expect
      .poll(async () => (await state()).transform)
      .toBe('matrix(0.97, 0, 0, 0.97, 0, 0)');
    const pressed = await state();
    expect(pressed.shadow).toBe('none');
    expect(pressed.duration.split(', ')).toContain('0.09s');
    await page.mouse.up();
  });

  await page.mouse.move(0, 0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(200);
  expect((await state()).transform).toBe('none');
  await page.mouse.up();
});

test('in forced colours every key, well and lever keeps an edge, and the selected key its dot', async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/design-system');
  for (const selector of ['.tm-choice span', '.tm-well', '.tm-lever'])
    expect(
      await page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).borderTopStyle),
    ).not.toBe('none');
  const dot = await page
    .locator('.tm-choice input:checked + span')
    .first()
    .evaluate((el) => getComputedStyle(el, '::after').content);
  expect(dot).not.toBe('none');
});

test('with reduced motion the lever does not slide', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/design-system');
  const thumb = page.locator('.tm-lever__thumb');
  expect(
    await thumb.evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe('0s');
});
