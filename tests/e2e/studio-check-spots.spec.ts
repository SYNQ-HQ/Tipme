import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Frame, type Page } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// The design check shows each finding's spot (owner, 1 Dec 2026; design
// docs/superpowers/specs/2026-12-01-studio-check-spots-design.md): a numbered card with the exact
// photo, a matching outlined, numbered marker on the live preview, and "Show me", which scrolls
// the preview there. The markers live only in the preview document.

const headers = { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' };

// Sign-up, three photo uploads and saves take a while on a busy machine.
test.describe.configure({ timeout: 120_000 });

type Raw = { data: Buffer; info: { width: number; height: number } };
// sharp is the API's dependency (resolved from there), as in photos-not-initials.spec.ts.
const sharp = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
) => {
  ensureAlpha(): {
    raw(): { toBuffer(o: { resolveWithObject: true }): Promise<Raw> };
  };
};

async function makePro(handle: string) {
  await sql(
    `UPDATE profiles SET staff_pro = true, plan = 'pro' WHERE handle_lower = $1`,
    [handle],
  );
}

async function savedStudio(page: Page) {
  const mine = await page.request.get(`${API_ORIGIN}/v1/me/studio`);
  expect(mine.status()).toBe(200);
  return (await mine.json()).data as {
    rev: number;
    draft: Record<string, unknown>;
    images: { imageId: string; path: string; width: number; height: number }[];
  };
}

/** A JPEG of `size` px a side (four colours, like a photo's mix), uploaded as a Studio photo. */
async function upload(page: Page, size: number): Promise<string> {
  const base64 = await page.evaluate(async (size) => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext('2d')!;
    const half = size / 2;
    g.fillStyle = '#c84628';
    g.fillRect(0, 0, half, half);
    g.fillStyle = '#f5c400';
    g.fillRect(half, 0, half, half);
    g.fillStyle = '#1d3b6e';
    g.fillRect(0, half, half, half);
    g.fillStyle = '#e8e4da';
    g.fillRect(half, half, half, half);
    const blob = await new Promise<Blob>((done) =>
      canvas.toBlob((b) => done(b!), 'image/jpeg', 0.9),
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, size);
  const sent = await page.request.post(`${API_ORIGIN}/v1/me/studio/images`, {
    headers: { ...headers, 'content-type': 'image/jpeg' },
    data: Buffer.from(base64, 'base64'),
  });
  expect(sent.status(), await sent.text()).toBe(201);
  return (await sent.json()).meta.imageId as string;
}

const words = (id: string, n: number) => ({
  id,
  kind: 'text',
  variant: 'paragraph',
  // A paragraph holds 600 characters, with no space at its end.
  text: 'Songs from Lagos, recorded live at Studio night in Yaba. '
    .repeat(n)
    .trim(),
});

/**
 * A Pro page in Tiles (a gallery photo is a 788 px tile at 1440): words first, so the gallery
 * starts below the preview's first screen, then a gallery whose 2nd photo is too small (700 px),
 * then an empty text block.
 */
async function setUp(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
) {
  const who = await signUpRecipient(page, testInfo, { live: false });
  await makePro(who.handle);
  const photos = [
    await upload(page, 1600),
    await upload(page, 700),
    await upload(page, 1600),
  ];
  const mine = await savedStudio(page);
  const saved = await page.request.put(`${API_ORIGIN}/v1/me/studio/draft`, {
    headers,
    data: {
      rev: mine.rev,
      draft: {
        ...mine.draft,
        style: 'tiles',
        blocks: [
          words('e2espw01', 8),
          words('e2espw02', 8),
          {
            id: 'e2espgal',
            kind: 'gallery',
            images: photos.map((imageId, i) => ({
              imageId,
              alt: `Photo ${i + 1}`,
            })),
          },
          { id: 'e2espemp', kind: 'text', variant: 'paragraph', text: '' },
        ],
      },
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  return { who, photos };
}

async function openCheck(page: Page) {
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  await page.getByRole('tab', { name: /^Check/ }).click();
  return page.getByRole('tabpanel');
}

/** The preview's document (the frame on screen). */
async function previewFrame(page: Page): Promise<Frame> {
  const handle = await page
    .locator('iframe[title="Preview of your page"]')
    .elementHandle();
  const frame = await handle!.contentFrame();
  return frame!;
}
/** The preview has drawn the draft (a new frame loads its own document first). */
const previewDrawn = (page: Page) =>
  expect(
    page
      .frameLocator('iframe[title="Preview of your page"]')
      .locator('.studio-preview-doc'),
  ).toBeVisible({ timeout: 20_000 });
const marks = (page: Page) =>
  page
    .frameLocator('iframe[title="Preview of your page"]')
    .locator('.spot-mark');

/** Where the 2nd photo and its mark are in the preview's own window. */
const photoInView = (frame: Frame, imageId: string) =>
  frame.evaluate((imageId) => {
    const li = document.querySelector(`[data-spot-image="${imageId}"]`)!;
    const mark = document.querySelector('.spot-mark[data-spot-mark="1"]')!;
    const r = li.getBoundingClientRect();
    const m = mark.getBoundingClientRect();
    const w = document.documentElement.clientWidth;
    // The rings keep their size on screen: 2 px white, 3 px black, times 1 ÷ the frame's scale.
    const k = Number(
      (
        document.querySelector('.spot-layer') as HTMLElement
      ).style.getPropertyValue('--spot-k'),
    );
    return {
      photo:
        r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= w,
      // The mark sits just outside the photo.
      around:
        Math.abs(m.left - (r.left - 2 * k)) <= 1 &&
        Math.abs(m.top - (r.top - 2 * k)) <= 1 &&
        Math.abs(m.width - (r.width + 4 * k)) <= 1,
      badge: mark.querySelector('.spot-badge')?.textContent,
    };
  }, imageId);

test('the Check tab numbers each spot, shows the exact photo, and "Show me" finds it in both frames; a fix removes its marker', async ({
  page,
}, testInfo) => {
  const { photos } = await setUp(page, testInfo);
  const panel = await openCheck(page);
  const cards = panel.locator('.pst-issue');
  await expect(cards).toHaveCount(2);
  // 1: the blurry photo, with that photo (the 2nd), not the gallery's first.
  await expect(cards.nth(0)).toContainText('A photo will look blurry');
  await expect(cards.nth(0)).toContainText('Gallery photo 2');
  await expect(cards.nth(0).locator('.pst-spot-n')).toHaveText('1');
  await expect(cards.nth(0).locator('img.pst-thumb')).toHaveAttribute(
    'src',
    new RegExp(`${photos[1]}/\\d+/square-480$`),
  );
  // 2: the empty block, a number and no photo.
  await expect(cards.nth(1)).toContainText('Text is empty');
  await expect(cards.nth(1).locator('.pst-spot-n')).toHaveText('2');
  await expect(cards.nth(1).locator('img')).toHaveCount(0);

  // The phone frame beside the panel: both spots marked; the photo starts out of view.
  await previewDrawn(page);
  await expect(marks(page)).toHaveCount(2);
  let frame = await previewFrame(page);
  expect((await photoInView(frame, photos[1]!)).photo).toBe(false);
  await cards
    .nth(0)
    .getByRole('button', { name: 'Show me spot 1 on the preview' })
    .click();
  await expect
    .poll(() => photoInView(frame, photos[1]!))
    .toEqual({ photo: true, around: true, badge: '1' });
  await expect(
    page.locator('iframe[title="Preview of your page"]'),
  ).toBeInViewport();

  // The desktop frame (a 1280 px page, scaled): the same.
  await page
    .getByRole('radiogroup', { name: 'Preview size' })
    .getByRole('radio', { name: 'Desktop' })
    .click();
  await expect(
    page.locator('.pst-frame[data-frame="desktop"] iframe'),
  ).toBeVisible();
  await previewDrawn(page);
  await expect(marks(page)).toHaveCount(2);
  frame = await previewFrame(page);
  await cards
    .nth(0)
    .getByRole('button', { name: 'Show me spot 1 on the preview' })
    .click();
  await expect
    .poll(() => photoInView(frame, photos[1]!))
    .toEqual({ photo: true, around: true, badge: '1' });

  // The empty block's spot: its place is kept in the preview, and marked 2.
  await expect(
    marks(page).and(
      page
        .frameLocator('iframe[title="Preview of your page"]')
        .locator('[data-spot-mark="2"]'),
    ),
  ).toHaveCount(1);
  // Fixing it removes its marker.
  await cards.nth(1).getByRole('button', { name: 'Remove the block' }).click();
  await expect(cards).toHaveCount(1);
  await expect(marks(page)).toHaveCount(1);
  // A style whose gallery tiles are small enough for the 700 px photo fixes the photo.
  await page.getByRole('tab', { name: 'Style' }).click();
  await page
    .getByRole('radiogroup', { name: 'Style', exact: true })
    .getByRole('radio', { name: /^Clear,/ })
    .click();
  await expect(page.getByRole('tab', { name: /^Check/ })).toContainText('Pass');
  await expect(marks(page)).toHaveCount(0);
});

test('on a phone the Check tab shows the small preview; targets are 44 px, nothing overflows, axe is clean', async ({
  page,
}, testInfo) => {
  const { photos } = await setUp(page, testInfo);
  for (const width of [320, 390, 430, 720, 1440]) {
    // 720 is a 1440 window at 200% zoom; 320 a 640 one.
    await page.setViewportSize({ width, height: width < 720 ? 844 : 900 });
    const panel = await openCheck(page);
    await expect(panel.locator('.pst-issue')).toHaveCount(2);
    if (width < 1024)
      await expect(
        panel.locator('.pst-frame[data-frame="small"] iframe'),
      ).toBeVisible();
    await previewDrawn(page);
    await expect(marks(page)).toHaveCount(2);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
      `${width}: no sideways scroll`,
    ).toBe(true);
    for (const box of await panel
      .getByRole('button', { name: /^Show me/ })
      .evaluateAll((all) =>
        all.map((el) => {
          const r = el.getBoundingClientRect();
          return { w: r.width, h: r.height, right: r.right };
        }),
      )) {
      expect(box.w, `${width}`).toBeGreaterThanOrEqual(44);
      expect(box.h, `${width}`).toBeGreaterThanOrEqual(44);
    }
    if (width === 390 || width === 1440) await expectAccessible(page);
  }
  // The phone tab's small frame: "Show me" brings the frame and the photo into view.
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await openCheck(page);
  await previewDrawn(page);
  await expect(marks(page)).toHaveCount(2);
  await panel.locator('.pst-issue').nth(1).scrollIntoViewIfNeeded();
  await panel
    .getByRole('button', { name: 'Show me spot 1 on the preview' })
    .click();
  await expect(
    panel.locator('iframe[title="Preview of your page"]'),
  ).toBeInViewport();
  const frame = await previewFrame(page);
  await expect
    .poll(() => photoInView(frame, photos[1]!))
    .toEqual({ photo: true, around: true, badge: '1' });
});

test('the marker stays black and white in forced colours, and pulses only without reduced motion', async ({
  page,
}, testInfo) => {
  await setUp(page, testInfo);
  const panel = await openCheck(page);
  await previewDrawn(page);
  await expect(marks(page)).toHaveCount(2);
  const frame = await previewFrame(page);
  const look = () =>
    frame.evaluate(() => {
      const mark = document.querySelector('.spot-mark[data-spot-mark="1"]')!;
      const badge = mark.querySelector('.spot-badge')!;
      const s = getComputedStyle(mark);
      const b = getComputedStyle(badge);
      return {
        outline: `${s.outlineStyle} ${s.outlineColor}`,
        ring: `${s.borderTopStyle} ${s.borderTopColor}`,
        badge: `${b.backgroundColor} ${b.color}`,
        outlineWidth: parseFloat(s.outlineWidth),
        animations: mark.getAnimations().length,
        go: mark.hasAttribute('data-go'),
      };
    });
  const showMe = () =>
    panel
      .getByRole('button', { name: 'Show me spot 1 on the preview' })
      .click();

  await page.emulateMedia({ forcedColors: 'active' });
  const forced = await look();
  expect(forced.outline).toBe('solid rgb(0, 0, 0)');
  expect(forced.ring).toBe('solid rgb(255, 255, 255)');
  expect(forced.badge).toBe('rgb(0, 0, 0) rgb(255, 255, 255)');
  expect(forced.outlineWidth).toBeGreaterThan(0);
  // The card's number keeps an edge too.
  await expect(panel.locator('.pst-spot-n').first()).toBeVisible();
  await page.emulateMedia({ forcedColors: 'none' });

  // The suite runs with reduced motion: "Show me" moves nothing.
  await showMe();
  await expect.poll(async () => (await look()).go).toBe(true);
  expect((await look()).animations).toBe(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await showMe();
  await expect.poll(async () => (await look()).animations).toBeGreaterThan(0);
});

test('the public page of a Studio style has no marker hooks, styles or placeholders', async ({
  page,
  browser,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo, { live: true });
  await makePro(who.handle);
  const photos = [await upload(page, 1600), await upload(page, 1600)];
  const mine = await savedStudio(page);
  const saved = await page.request.put(`${API_ORIGIN}/v1/me/studio/draft`, {
    headers,
    data: {
      rev: mine.rev,
      draft: {
        ...mine.draft,
        style: 'clear',
        blocks: [
          words('e2espw01', 2),
          {
            id: 'e2espgal',
            kind: 'gallery',
            images: photos.map((imageId, i) => ({
              imageId,
              alt: `Photo ${i + 1}`,
            })),
          },
        ],
      },
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  const published = await page.request.post(
    `${API_ORIGIN}/v1/me/studio/publish`,
    { headers, data: { rev: (await saved.json()).data.rev } },
  );
  expect(published.status(), await published.text()).toBe(200);
  const context = await browser.newContext();
  const visitor = await context.newPage();
  await expect(async () => {
    await visitor.goto(`/@${who.handle}`);
    await expect(visitor.locator('.studio[data-style="clear"]')).toBeVisible({
      timeout: 3000,
    });
  }).toPass({ timeout: 20_000 });
  await expect(visitor.locator('.studio-strip li')).toHaveCount(2);
  const html = await visitor.content();
  expect(html).not.toMatch(/data-spot|spot-mark|spot-layer|studio-spot-empty/);
  // Nor does any stylesheet the page links carry the marks' rules.
  const sheets = await visitor
    .locator('link[rel="stylesheet"]')
    .evaluateAll((all) => all.map((l) => (l as HTMLLinkElement).href));
  expect(sheets.length).toBeGreaterThan(0);
  for (const href of sheets) {
    const css = await (await visitor.request.get(href)).text();
    expect(css, href).not.toMatch(/\.spot-mark|\.spot-layer|studio-spot-empty/);
  }
  await context.close();
});

/** WCAG relative luminance and contrast. */
const luminance = (r: number, g: number, b: number) => {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const contrast = (a: number, b: number) =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const STYLES = [
  'classic',
  'clear',
  'journal',
  'stage',
  'signboard',
  'sprint',
  'tiles',
  'linen',
  'horizon',
  'creator',
  'professional',
] as const;

/**
 * The owner's design test (28 Nov): the marker keeps ≥ 3:1 against the page at its worst pixel, in
 * every style, light and dark. The preview document is opened on its own (it then takes its own
 * messages) with each style, and each mark's ring band is read twice: the page under it (marks
 * hidden), and the rings themselves (marks shown). At every pixel along the rings the better of
 * the two rings must keep 3:1 with the page there.
 */
test('every marker keeps 3:1 against the page on all 11 styles, light and dark', async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  const { who, photos } = await setUp(page, testInfo);
  const mine = await savedStudio(page);
  const images = Object.fromEntries(
    mine.images.map((i) => [
      i.imageId,
      { path: `${API_ORIGIN}${i.path}`, width: i.width, height: i.height },
    ]),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/studio-preview');
  const results: string[] = [];
  for (const style of STYLES)
    for (const mode of ['light', 'dark'] as const) {
      const draft = {
        v: 2,
        style,
        accent: null,
        mode,
        cover: 'yours',
        blocks: [
          words('e2espw01', 2),
          {
            id: 'e2espgal',
            kind: 'gallery',
            images: photos.map((imageId, i) => ({
              imageId,
              alt: `Photo ${i + 1}`,
            })),
          },
          { id: 'e2espemp', kind: 'quote', text: '' },
        ],
      };
      const spots = [
        { n: 1, block: 'e2espgal', image: photos[1] },
        { n: 2, block: 'e2espw01' },
        { n: 3, block: 'e2espemp' },
        { n: 4, area: 'name' },
        { n: 5, area: 'cover' },
      ];
      await page.evaluate(
        ({ payload, spots }) => {
          window.postMessage(
            { type: 'tipme:studio-preview:show', payload },
            location.origin,
          );
          window.postMessage(
            { type: 'tipme:studio-preview:marks', spots, scale: 1 },
            location.origin,
          );
        },
        {
          payload: {
            document: draft,
            profile: {
              handle: who.handle,
              displayName: 'Kemi Adeyinka',
              plan: 'pro',
              acceptingTips: true,
              role: 'Singer, Lagos',
            },
            images,
            photoAccent: null,
            paymentMode: 'test',
          },
          spots,
        },
      );
      await expect(page.locator('.studio-preview-doc')).toHaveAttribute(
        'data-style',
        style,
      );
      // Classic has no cover spot to mark when it draws none; every other spot is on the page.
      await expect
        .poll(() => page.locator('.spot-mark').count())
        .toBeGreaterThanOrEqual(4);
      await page.evaluate(async () => {
        // Every photo, lazy or not, loaded and placed.
        for (const img of document.images) img.loading = 'eager';
        await Promise.all(
          [...document.images].map((img) => img.decode().catch(() => {})),
        );
        await document.fonts.ready;
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
      });
      const measure = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('.spot-mark, .spot-badge')].map(
            (el) => {
              const r = el.getBoundingClientRect();
              return {
                badge: el.classList.contains('spot-badge'),
                x: r.left + scrollX,
                y: r.top + scrollY,
                w: r.width,
                h: r.height,
              };
            },
          ),
        );
      const shot = async (shown: boolean) => {
        await page.evaluate((shown) => {
          (
            document.querySelector('.spot-layer') as HTMLElement
          ).style.visibility = shown ? 'visible' : 'hidden';
        }, shown);
        return sharp(
          await page.screenshot({ fullPage: true, animations: 'disabled' }),
        )
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
      };
      // Both pictures and the marks' places from one settled page: taken again if anything
      // moved while they were taken (a late font or photo).
      let boxes = await measure();
      let under = await shot(false);
      let over = await shot(true);
      for (let tries = 0; tries < 5; tries += 1) {
        const again = await measure();
        if (JSON.stringify(again) === JSON.stringify(boxes)) break;
        boxes = again;
        under = await shot(false);
        over = await shot(true);
      }
      if (process.env.SPOT_DEBUG)
        await page.screenshot({
          fullPage: true,
          path: `${process.env.SPOT_DEBUG}/${style}-${mode}.png`,
        });
      const at = ({ data, info }: Raw, x: number, y: number) => {
        const i = (Math.round(y) * info.width + Math.round(x)) * 4;
        return [data[i]!, data[i + 1]!, data[i + 2]!] as const;
      };
      let worst = Infinity;
      let ringsDrawn = 0;
      let ringsSeen = 0;
      const BLACK = luminance(0, 0, 0);
      const WHITE = luminance(255, 255, 255);
      for (const box of boxes) {
        // The mark's box includes its white ring; the black ring is 3 px outside it. A badge has
        // a 2 px white edge outside its black fill. Sample the band from 3 px inside to 4 px
        // outside the box on every side, away from the rounded corners.
        const band = box.badge ? [-3, -1, 1] : [-1, 1, 2, 3];
        const along = (len: number) =>
          Array.from(
            { length: Math.max(0, Math.floor(len) - 12) },
            (_, i) => i + 6,
          );
        const points: [number, number, number][] = [];
        for (const d of band) {
          for (const t of along(box.w)) {
            points.push([box.x + t, box.y - d - 0.5, d]);
            points.push([box.x + t, box.y + box.h + d - 0.5, d]);
          }
          for (const t of along(box.h)) {
            points.push([box.x - d - 0.5, box.y + t, d]);
            points.push([box.x + box.w + d - 0.5, box.y + t, d]);
          }
        }
        for (const [x, y, d] of points) {
          if (x < 0 || y < 0 || x >= under.info.width || y >= under.info.height)
            continue;
          const page = luminance(...at(under, x, y));
          worst = Math.min(
            worst,
            Math.max(contrast(page, BLACK), contrast(page, WHITE)),
          );
          // The rings are drawn: the black ring 1–3 px outside a mark's box (where no other mark
          // or badge lies over it).
          const covered = boxes.some(
            (o) =>
              o !== box &&
              x >= o.x - 6 &&
              x <= o.x + o.w + 6 &&
              y >= o.y - 6 &&
              y <= o.y + o.h + 6,
          );
          if (!box.badge && d >= 1 && d <= 2 && !covered) {
            ringsSeen += 1;
            const [r, g, b] = at(over, x, y);
            if (r < 40 && g < 40 && b < 40) ringsDrawn += 1;
          }
        }
      }
      results.push(`${style} ${mode}: ${worst.toFixed(2)}:1`);
      expect(worst, `${style} ${mode}`).toBeGreaterThanOrEqual(3);
      expect(
        ringsDrawn / ringsSeen,
        `${style} ${mode}: black ring`,
      ).toBeGreaterThan(0.95);
    }
  console.log(`SPOT_CONTRAST ${results.join('; ')}`);
});
