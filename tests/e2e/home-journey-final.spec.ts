import { expect, test } from '@playwright/test';

// The money journey's hub is the glassy TipMe heart, with an Onchain · ₿ source on top; the final
// CTA has five coins (₦ $ € £ ₿) and none of them covers the heading or the button, so the button
// can be tapped on a phone.

for (const [width, height] of [
  [360, 780],
  [390, 844],
  [700, 800],
  [1024, 768],
  [1440, 900],
] as const) {
  test(`final CTA at ${width}px: five coins, and the button is what a tap on it hits`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const cta = page.locator('#finalCta');
    await cta.scrollIntoViewIfNeeded();
    await expect(page.locator('#final .orb')).toHaveText([
      '₦',
      '$',
      '€',
      '£',
      '₿',
    ]);
    const result = await page.evaluate(() => {
      const btn = document.getElementById('finalCta')!;
      btn.scrollIntoView({ block: 'center' });
      const b = btn.getBoundingClientRect();
      const h2 = document.getElementById('finH')!.getBoundingClientRect();
      const note = document
        .querySelector('#final .small')!
        .getBoundingClientRect();
      const misses: string[] = [];
      for (const [fx, fy] of [
        [0.5, 0.5],
        [0.15, 0.5],
        [0.85, 0.5],
        [0.5, 0.2],
        [0.5, 0.8],
      ] as const) {
        const x = b.left + b.width * fx;
        const y = b.top + b.height * fy;
        const hit = document.elementFromPoint(x, y);
        if (!hit || !btn.contains(hit))
          misses.push(`${fx},${fy}: ${hit?.className || hit?.tagName}`);
      }
      const overlaps: string[] = [];
      for (const orb of document.querySelectorAll('#final .orb')) {
        const o = orb.getBoundingClientRect();
        for (const [name, r] of [
          ['button', b],
          ['heading', h2],
          ['caption', note],
        ] as const)
          if (
            o.left < r.right &&
            o.right > r.left &&
            o.top < r.bottom &&
            o.bottom > r.top
          )
            overlaps.push(`${orb.textContent} on the ${name}`);
      }
      return {
        misses,
        overlaps,
        sideways:
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      };
    });
    expect(result.misses).toEqual([]);
    expect(result.overlaps).toEqual([]);
    expect(result.sideways).toBe(false);
  });
}

test('money journey: the hub is the TipMe heart and Onchain · ₿ tops the sources', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const desk = page.locator('#jsvg');
  await desk.scrollIntoViewIfNeeded();
  await expect(desk.locator('.jheart')).toBeVisible();
  await expect(desk.locator('.jheart')).toHaveAttribute('aria-label', 'TipMe');
  await expect(desk.locator('.jheart title')).toHaveText('TipMe');
  await expect(desk.locator('.jt text').first()).toHaveText('Onchain · ₿');
  // The heart is centred where the paths meet.
  const box = (await desk.locator('.jheart path').first().boundingBox())!;
  const svg = (await desk.boundingBox())!;
  const k = svg.width / 1000;
  expect(Math.abs(box.x + box.width / 2 - (svg.x + 600 * k))).toBeLessThan(2);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const mob = page.locator('#jsvgm');
  await mob.scrollIntoViewIfNeeded();
  await expect(mob.locator('.jheart')).toBeVisible();
  await expect(mob.locator('.jt text').first()).toHaveText('Onchain');
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
});
