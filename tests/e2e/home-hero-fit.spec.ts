import { expect, test, type Page } from '@playwright/test';

// The home hero's 3D objects are always whole and on their own: no object is cut by the left or
// right edge of its canvas, and none passes in front of another, at any width from a phone to a
// 2560px desktop. The scene publishes, on its canvas, where each object can ever be in its
// motion (data-prints, CSS pixels: a capsule from circle a to circle b); this checks those
// places against the canvas and the window, and checks the drawn pixels at the canvas's edges.

interface Circle {
  x: number;
  y: number;
  r: number;
}
interface Print {
  kind: string;
  a: Circle;
  b: Circle;
}

function segPoint(p: Circle, a: Circle, b: Circle): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len
    ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len))
    : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
function gap(p: Print, q: Print): number {
  const d = Math.min(
    segPoint(p.a, q.a, q.b),
    segPoint(p.b, q.a, q.b),
    segPoint(q.a, p.a, p.b),
    segPoint(q.b, p.a, p.b),
  );
  return d - Math.max(p.a.r, p.b.r) - Math.max(q.a.r, q.b.r);
}

async function sceneReady(page: Page) {
  const canvas = page.locator('#stage canvas#scene');
  await expect(canvas).toHaveAttribute('data-prints', /heart/, {
    timeout: 30_000,
  });
  await expect(page.locator('#poster')).toHaveClass(/\bgone\b/);
  return canvas;
}

for (const [width, height] of [
  [390, 844],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
] as const) {
  test(`hero 3D at ${width}px: every object stays inside the canvas and clear of the others`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/?date=none');
    const canvas = await sceneReady(page);
    const { rect, client, scroll, prints, hint } = await canvas.evaluate(
      (c) => {
        const r = c.getBoundingClientRect();
        const h = document.getElementById('stageHint')!.getBoundingClientRect();
        return {
          rect: { left: r.left, right: r.right, width: r.width },
          // The hint's text box, in the canvas's pixels.
          hint: {
            l: h.left - r.left,
            r: h.right - r.left,
            t: h.top - r.top,
            b: h.bottom - r.top,
          },
          client: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
          prints: JSON.parse(
            (c as HTMLElement).dataset.prints ?? '[]',
          ) as Print[],
        };
      },
    );
    expect(scroll, 'no sideways scroll').toBe(client);
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(client);
    expect(prints).toHaveLength(8);
    for (const p of prints)
      for (const c of [p.a, p.b]) {
        expect(c.x - c.r, `${p.kind} left`).toBeGreaterThanOrEqual(0);
        expect(c.x + c.r, `${p.kind} right`).toBeLessThanOrEqual(rect.width);
      }
    // Nothing on the page covers an object: the hint over the stage stays clear of every print.
    for (const p of prints)
      for (const c of [p.a, p.b]) {
        const dx = Math.max(hint.l - c.x, 0, c.x - hint.r);
        const dy = Math.max(hint.t - c.y, 0, c.y - hint.b);
        expect(Math.hypot(dx, dy), `${p.kind} and the hint`).toBeGreaterThan(
          c.r,
        );
      }
    for (let i = 0; i < prints.length; i++)
      for (let j = i + 1; j < prints.length; j++)
        expect(
          gap(prints[i]!, prints[j]!),
          `${prints[i]!.kind} / ${prints[j]!.kind}`,
        ).toBeGreaterThan(0);

    // The drawn frame, in both themes (the dark floor shadow is the strongest): the outermost
    // columns of the canvas hold nothing (objects and their shadows end before the edges). The
    // hint sits at the stage's bottom right, so only the rows above it are read.
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/?date=none');
      await sceneReady(page);
      const png = (await canvas.screenshot()).toString('base64');
      const touched = await page.evaluate(async (src) => {
        const img = new Image();
        img.src = `data:image/png;base64,${src}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const x = c.getContext('2d')!;
        x.drawImage(img, 0, 0);
        const rows = Math.floor(img.height * 0.85);
        const col = (cx: number) => x.getImageData(cx, 0, 1, rows).data;
        const ref = col(0).slice(0, 4);
        let n = 0;
        for (const cx of [0, 1, img.width - 2, img.width - 1]) {
          const d = col(cx);
          for (let i = 0; i < d.length; i += 4)
            if (
              Math.abs(d[i]! - ref[0]!) +
                Math.abs(d[i + 1]! - ref[1]!) +
                Math.abs(d[i + 2]! - ref[2]!) >
              12
            )
              n++;
        }
        return n;
      }, png);
      expect(touched, `pixels drawn at the canvas edges (${scheme})`).toBe(0);
    }
  });
}
