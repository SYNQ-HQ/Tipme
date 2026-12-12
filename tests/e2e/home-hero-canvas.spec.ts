import { expect, test, type Page } from '@playwright/test';

// The home hero's 3D objects are whole: the canvas reaches past each side of the stage by that
// side's own room, so nothing is cut off at the stage's edge, and a drag turns the objects only as
// far as every one stays inside the window. The probe (hero-scene.ts, on only when
// window.__tmHeroProbe is set) projects every object's bounding sphere over every turn the drag
// limits allow, every tilt and the bob; tmHeroNow() does it for the frame on screen. The scene's
// framing is the stage's, so a tap on the heart still lands on it, and the page never scrolls
// sideways.

type Probe = { min: number; max: number; left: number; right: number };

async function load(page: Page, width: number, height: number) {
  await page.addInitScript(() => {
    (window as unknown as { __tmHeroProbe: boolean }).__tmHeroProbe = true;
  });
  await page.setViewportSize({ width, height });
  await page.goto('/?date=none');
  await expect(page.locator('#poster')).toHaveClass(/\bgone\b/, {
    timeout: 30_000,
  });
  await page.waitForFunction(
    () =>
      typeof (
        document.getElementById('stage') as unknown as {
          tmHeroProbe?: unknown;
        }
      ).tmHeroProbe === 'function',
  );
}

for (const [width, height] of [
  [390, 844],
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
] as const) {
  test(`hero 3D at ${width}px: every object stays whole inside the canvas and the window, and taps still hit`, async ({
    page,
  }) => {
    await load(page, width, height);
    const m = await page.evaluate(() => {
      const stage = document.getElementById('stage')!;
      const s = stage.getBoundingClientRect();
      const c = document
        .querySelector('#stage canvas')!
        .getBoundingClientRect();
      return {
        probe: (stage as unknown as { tmHeroProbe(): Probe }).tmHeroProbe(),
        stage: { left: s.left, right: s.right },
        canvas: { top: c.top, height: c.height },
        client: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      };
    });
    const { probe: p, client } = m;
    expect(m.scroll, 'no sideways scroll').toBe(client);
    expect(p.left).toBeGreaterThanOrEqual(0);
    expect(p.right).toBeLessThanOrEqual(client);
    // Each side: the objects stay inside the canvas, unless the canvas already meets the window.
    // However far a drag turns them, every object stays inside the window.
    expect(
      p.min,
      'objects stay right of the window’s left edge',
    ).toBeGreaterThanOrEqual(-0.5);
    expect(
      p.max,
      'objects stay left of the window’s right edge',
    ).toBeLessThanOrEqual(client + 0.5);
    const leftOk = p.min >= p.left - 0.5 || p.left <= 0.5;
    const rightOk = p.max <= p.right + 0.5 || p.right >= client - 0.5;
    expect(
      leftOk,
      `left: objects reach ${p.min}, canvas starts ${p.left}`,
    ).toBe(true);
    expect(
      rightOk,
      `right: objects reach ${p.max}, canvas ends ${p.right}`,
    ).toBe(true);

    // A tap on the heart (at rest: reduced motion draws one still frame) changes its finish. The
    // heart's middle, (-0.2, 1.4) in the scene, projected with the stage's framing.
    const sw = m.stage.right - m.stage.left;
    const t = Math.tan((16 * Math.PI) / 180);
    const z = Math.max(4.5 / t, 4.7 / (t * (sw / m.canvas.height)));
    const k = m.canvas.height / 2 / (z * t);
    const x = (m.stage.left + m.stage.right) / 2 + -0.2 * k;
    const y = m.canvas.top + m.canvas.height / 2 - 1.4 * k;
    await page.mouse.click(x, y);
    await expect(page.locator('#stageHint')).toHaveText(
      'Finish: Gloss. Tap the heart again.',
    );
  });
}
