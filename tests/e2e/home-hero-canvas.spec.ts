import { expect, test } from '@playwright/test';

// The home hero's 3D canvas reaches past its stage on both sides (as far as the window allows, up
// to half the stage), so an object that swings out is not cut off at the stage's left or right
// edge. The scene's framing is the stage's: the canvas is centred on it, so every object draws
// where it did, and a tap on the heart still lands on the heart. The page never scrolls sideways.

for (const [width, height] of [
  [390, 844],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
] as const) {
  test(`hero 3D at ${width}px: the canvas is centred on the stage, wider where there is room, inside the window, and taps still hit`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/?date=none');
    const canvas = page.locator('#stage canvas#scene');
    await expect(page.locator('#poster')).toHaveClass(/\bgone\b/, {
      timeout: 30_000,
    });
    const m = await canvas.evaluate((c) => {
      const r = c.getBoundingClientRect();
      const s = document.getElementById('stage')!.getBoundingClientRect();
      return {
        c: { left: r.left, right: r.right, top: r.top, height: r.height },
        s: { left: s.left, right: s.right, width: s.width },
        client: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      };
    });
    expect(m.scroll, 'no sideways scroll').toBe(m.client);
    expect(m.c.left).toBeGreaterThanOrEqual(0);
    expect(m.c.right).toBeLessThanOrEqual(m.client);
    // Centred on the stage, so the composition is where it was.
    expect(
      Math.abs((m.c.left + m.c.right) / 2 - (m.s.left + m.s.right) / 2),
    ).toBeLessThan(1);
    // As wide as the room beside the stage allows, up to half the stage on each side.
    const room = Math.min(m.s.left, m.client - m.s.right, m.s.width / 2);
    expect(m.s.left - m.c.left).toBeGreaterThanOrEqual(Math.floor(room) - 1);

    // A tap on the heart (at rest: reduced motion draws one still frame) changes its finish. The
    // heart's middle, (-0.2, 1.4) in the scene, projected with the stage's framing.
    const t = Math.tan((16 * Math.PI) / 180);
    const z = Math.max(4.5 / t, 4.7 / (t * (m.s.width / m.c.height)));
    const k = m.c.height / 2 / (z * t);
    const x = (m.c.left + m.c.right) / 2 + -0.2 * k;
    const y = m.c.top + m.c.height / 2 - 1.4 * k;
    await page.mouse.click(x, y);
    await expect(page.locator('#stageHint')).toHaveText(
      'Finish: Gloss. Tap the heart again.',
    );
  });
}
