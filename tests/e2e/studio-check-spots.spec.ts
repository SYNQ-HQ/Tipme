import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Frame, type Page } from '@playwright/test';
import { expectAccessible, look, lookOnly, signUpRecipient } from './helpers';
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
  { empties = 1 }: { empties?: number } = {},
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
          ...Array.from({ length: empties - 1 }, (_, i) => ({
            id: `e2espem${i + 2}`,
            kind: 'text',
            variant: 'paragraph',
            text: '',
          })),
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
    // The rings keep their size on screen: three of 2 px, times 1 ÷ the frame's scale.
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
        Math.abs(m.left - (r.left - 6 * k)) <= 1 &&
        Math.abs(m.top - (r.top - 6 * k)) <= 1 &&
        Math.abs(m.width - (r.width + 12 * k)) <= 1,
      badge: mark.querySelector('.spot-badge')?.textContent,
      // Not compared (toMatchObject): shown when the check fails, to say why.
      where: JSON.stringify({
        photo: [r.left, r.top, r.width, r.height],
        mark: [m.left, m.top, m.width, m.height],
        k,
        marks: document.querySelectorAll('.spot-mark[data-spot-mark="1"]')
          .length,
        width: w,
      }),
    };
  }, imageId);

/** The photo is in the preview's view, marked, with badge 1; says where things are if not. */
async function photoShown(frame: Frame, imageId: string, timeout = 5000) {
  await expect
    .poll(() => photoInView(frame, imageId), { timeout })
    .toMatchObject({ photo: true, around: true, badge: '1' })
    .catch(async (error: unknown) => {
      console.log(`SPOT_WHERE ${(await photoInView(frame, imageId)).where}`);
      throw error;
    });
}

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
  await photoShown(frame, photos[1]!);
  await expect(
    page.locator('iframe[title="Preview of your page"]'),
  ).toBeInViewport();
  // Said to a screen reader through the panel's status line (fix pass 1, M-5).
  await expect(panel.locator('.pst-check > p[role="status"]')).toHaveText(
    'Spot 1 shown on the preview.',
  );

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
  await photoShown(frame, photos[1]!);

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
  await photoShown(frame, photos[1]!);
});

test('the marker stays black and white in forced colours, and pulses only without reduced motion', async ({
  page,
}, testInfo) => {
  await setUp(page, testInfo);
  const panel = await openCheck(page);
  await previewDrawn(page);
  await expect(marks(page)).toHaveCount(2);
  const frame = await previewFrame(page);
  const marker = () =>
    frame.evaluate(() => {
      const mark = document.querySelector('.spot-mark[data-spot-mark="1"]')!;
      const badge = mark.querySelector('.spot-badge')!;
      const s = getComputedStyle(mark);
      const b = getComputedStyle(badge);
      return {
        outer: `${s.borderTopStyle} ${s.borderTopColor}`,
        inner: s.boxShadow,
        badge: `${b.backgroundColor} ${b.color}`,
        outerWidth: parseFloat(s.borderTopWidth),
        animations: mark.getAnimations().length,
        go: mark.hasAttribute('data-go'),
      };
    });
  const showMe = () =>
    panel
      .getByRole('button', { name: 'Show me spot 1 on the preview' })
      .click();

  await page.emulateMedia({ forcedColors: 'active' });
  const forced = await marker();
  // Black, white, black: the outer ring is the border, the white and inner black inset shadows.
  expect(forced.outer).toBe('solid rgb(0, 0, 0)');
  expect(forced.inner).toMatch(
    /^rgb\(255, 255, 255\) .*inset, rgb\(0, 0, 0\) .*inset$/,
  );
  expect(forced.badge).toBe('rgb(0, 0, 0) rgb(255, 255, 255)');
  expect(forced.outerWidth).toBeGreaterThan(0);
  // The card's number keeps an edge too.
  await expect(panel.locator('.pst-spot-n').first()).toBeVisible();
  await page.emulateMedia({ forcedColors: 'none' });

  // The suite runs with reduced motion: "Show me" moves nothing.
  await showMe();
  await expect.poll(async () => (await marker()).go).toBe(true);
  expect((await marker()).animations).toBe(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await showMe();
  // That it pulses when motion is allowed is look; no movement under reduced motion is not.
  await look(() =>
    expect.poll(async () => (await marker()).animations).toBeGreaterThan(0),
  );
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
 * messages) with each style, and the drawn marks are read from a screenshot. At every point along
 * each mark: the inner black ring against the spot's pixel just inside it, the outer black ring
 * against the page's pixel just outside it, and the white ring against the two blacks beside it;
 * the ring that stands out there must keep 3:1 (the owner's reading of a ringed marker). Each
 * badge: its white edge (or, on a white page, its black fill) against the page next to it. All
 * three rings, the badge fill and its edge must actually be drawn. (Fix pass 1, I-1: the first
 * version compared the page with ideal black and white, which can't fail; measured for real, the
 * two-ring mark failed in Classic dark, where a light photo meets the dark page.)
 */
test('every marker keeps 3:1 against the page on all 11 styles, light and dark', async ({
  page,
  browserName,
}, testInfo) => {
  // Contrast measured from colours: the same family as axe's colour checks, off with them.
  lookOnly();
  test.skip(
    browserName === 'webkit',
    'Reads the rings pixel by pixel where the layout puts them; in WebKit its full-page picture puts them a few px from there (the rings are drawn)',
  );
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
  await openPreviewAlone(page);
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
          // One pixel per CSS pixel on any device scale (WebKit's desktop is 2x, its phone 3x).
          await page.screenshot({
            fullPage: true,
            animations: 'disabled',
            scale: 'css',
          }),
        )
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
      };
      // Both pictures and the marks' places from one settled page: taken again if anything
      // moved while they were taken (a late font or photo).
      // The page's fixed and sticky bars (the sticky Tip bar) lie over the marks by design, and a
      // full-page picture puts them anywhere: hidden while the marks are read.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll<HTMLElement>('body *')) {
          if (el.closest('.spot-layer')) continue;
          const at = getComputedStyle(el).position;
          if (at === 'fixed' || at === 'sticky') el.style.visibility = 'hidden';
        }
      });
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
      // The pixel holding a point (the screenshots are at 1 device pixel per CSS pixel).
      const at = ({ data, info }: Raw, x: number, y: number) => {
        const i = (Math.floor(y) * info.width + Math.floor(x)) * 4;
        return [data[i]!, data[i + 1]!, data[i + 2]!] as const;
      };
      const lum = (p: readonly [number, number, number]) => luminance(...p);
      const isWhite = (p: readonly number[]) => p.every((c) => c > 215);
      const isBlack = (p: readonly number[]) => p.every((c) => c < 40);
      const inside = (img: Raw, x: number, y: number) =>
        x >= 0 && y >= 0 && x < img.info.width && y < img.info.height;
      /**
       * Where another drawing lies: for a mark, any other mark or badge (its own badges too); for
       * a badge, any other badge (it sits over its own mark's corner by design).
       */
      const covered = (self: (typeof boxes)[number], x: number, y: number) =>
        boxes.some(
          (o) =>
            o !== self &&
            (!self.badge || o.badge) &&
            x >= o.x - 6 &&
            x <= o.x + o.w + 6 &&
            y >= o.y - 6 &&
            y <= o.y + o.h + 6,
        );
      const tally = {
        ring: Infinity,
        inner: Infinity,
        outer: Infinity,
        middle: Infinity,
        badge: Infinity,
        whiteSeen: 0,
        whiteDrawn: 0,
        blackSeen: 0,
        blackDrawn: 0,
        badgeSeen: 0,
        badgeDrawn: 0,
      };
      for (const box of boxes) {
        // Every edge as a run of points, each with its outward direction.
        const runs: { x: number; y: number; dx: number; dy: number }[] = [];
        // A badge is round: only the middle of its top and bottom, where its edge is flat.
        const from = box.badge ? box.w / 2 - 1.5 : 8;
        const to = box.badge ? box.w / 2 + 1.5 : box.w - 8;
        for (let t = from; t < to; t += 1) {
          runs.push({ x: box.x + t, y: box.y, dx: 0, dy: -1 });
          runs.push({ x: box.x + t, y: box.y + box.h, dx: 0, dy: 1 });
        }
        if (!box.badge)
          for (let t = 8; t < box.h - 8; t += 1) {
            runs.push({ x: box.x, y: box.y + t, dx: -1, dy: 0 });
            runs.push({ x: box.x + box.w, y: box.y + t, dx: 1, dy: 0 });
          }
        for (const r of runs) {
          // `d` > 0 is outside the box, < 0 inside it.
          const point = (d: number) =>
            [r.x + r.dx * d, r.y + r.dy * d] as const;
          const reach = [point(-9), point(3)];
          if (reach.some(([x, y]) => !inside(over, x, y) || covered(box, x, y)))
            continue;
          if (box.badge) {
            // The black fill 2 px inside its edge, the white edge 1 px outside, the page at 4.
            const fill = at(over, ...point(-2));
            const edge = at(over, ...point(1));
            const page = at(over, ...point(4));
            tally.badgeSeen += 1;
            if (isBlack(fill) && isWhite(edge)) tally.badgeDrawn += 1;
            tally.badge = Math.min(
              tally.badge,
              Math.max(
                contrast(lum(edge), lum(page)),
                contrast(lum(fill), lum(page)),
              ),
            );
            continue;
          }
          // The mark's box is its outer ring's outside edge. Inward: black 0–2 px, white 2–4,
          // black 4–6, then the spot's own pixels; outward, the page.
          const outer = at(over, ...point(-1));
          const white = at(over, ...point(-3));
          const inner = at(over, ...point(-5));
          const spot = at(over, ...point(-8));
          const page = at(over, ...point(2));
          tally.whiteSeen += 1;
          tally.blackSeen += 1;
          if (isWhite(white)) tally.whiteDrawn += 1;
          if (isBlack(outer) && isBlack(inner)) tally.blackDrawn += 1;
          // The inner black against the spot, the outer black against the page, and the white
          // between the two blacks (which shows on dark spots and dark pages).
          const i = contrast(lum(inner), lum(spot));
          const o = contrast(lum(outer), lum(page));
          const m = Math.min(
            contrast(lum(white), lum(inner)),
            contrast(lum(white), lum(outer)),
          );
          tally.inner = Math.min(tally.inner, i);
          tally.outer = Math.min(tally.outer, o);
          tally.middle = Math.min(tally.middle, m);
          // At each point, the ring that stands out there.
          tally.ring = Math.min(tally.ring, Math.max(i, o, m));
        }
      }
      // Under the marks the page is what it was (the hidden picture is the page alone).
      expect(under.info.width).toBe(over.info.width);
      const f = (n: number) => n.toFixed(2);
      results.push(
        `${style} ${mode}: ring ${f(tally.ring)} (inner black/spot ${f(tally.inner)}, outer black/page ${f(tally.outer)}, white/blacks ${f(tally.middle)}), badge ${f(tally.badge)}`,
      );
      expect(tally.ring, `${style} ${mode}: ring`).toBeGreaterThanOrEqual(3);
      expect(tally.badge, `${style} ${mode}: badge`).toBeGreaterThanOrEqual(3);
      expect(
        tally.whiteDrawn / tally.whiteSeen,
        `${style} ${mode}: white ring drawn`,
      ).toBeGreaterThan(0.95);
      expect(
        tally.blackDrawn / tally.blackSeen,
        `${style} ${mode}: both black rings drawn`,
      ).toBeGreaterThan(0.95);
      expect(
        tally.badgeDrawn / tally.badgeSeen,
        `${style} ${mode}: badge fill and white edge drawn`,
      ).toBeGreaterThan(0.9);
    }
  console.log(`SPOT_CONTRAST ${results.join('; ')}`);
});

// ---------------------------------------------------------------------------------------------
// Fix pass 1 (final review of PR #362)

/** Posts messages to the preview document opened on its own (it then takes its own messages). */
const post = (page: Page, messages: unknown[]) =>
  page.evaluate((messages) => {
    for (const m of messages) window.postMessage(m, location.origin);
  }, messages);

/**
 * The preview document on its own, once it listens. It listens once it has hydrated and then says
 * so (PREVIEW_READY, posted to itself when it has no editor around it); a message sent before
 * that is lost, and WebKit on CI's runners can fire load well before then.
 */
async function openPreviewAlone(page: Page) {
  await page.addInitScript(() => {
    addEventListener('message', (event) => {
      if (event.data?.type === 'tipme:studio-preview:ready')
        document.documentElement.dataset.e2ePreviewReady = '1';
    });
  });
  await page.goto('/studio-preview');
  await expect(page.locator('html')).toHaveAttribute(
    'data-e2e-preview-ready',
    '1',
  );
}

async function standalonePreview(page: Page, photos: string[]) {
  const mine = await savedStudio(page);
  const images = Object.fromEntries(
    mine.images.map((i) => [
      i.imageId,
      { path: `${API_ORIGIN}${i.path}`, width: i.width, height: i.height },
    ]),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await openPreviewAlone(page);
  // What the frame says back about each "Show me" (to its parent: itself here).
  await page.evaluate(() => {
    (window as unknown as { shown: unknown[] }).shown = [];
    window.addEventListener('message', (e) => {
      if (e.data?.type === 'tipme:studio-preview:shown')
        (window as unknown as { shown: unknown[] }).shown.push(e.data);
    });
  });
  const show = (blocks: unknown[], only = images) => ({
    type: 'tipme:studio-preview:show',
    payload: {
      document: {
        v: 2,
        style: 'clear',
        accent: null,
        mode: 'light',
        cover: 'yours',
        blocks,
      },
      profile: {
        handle: 'e2espots',
        displayName: 'Kemi Adeyinka',
        plan: 'pro',
        acceptingTips: true,
      },
      images: only,
      photoAccent: null,
      paymentMode: 'test',
    },
  });
  const gallery = {
    id: 'e2espgal',
    kind: 'gallery',
    images: photos.map((imageId, i) => ({ imageId, alt: `Photo ${i + 1}` })),
  };
  return { images, show, gallery };
}

test('M-1: malformed marks, a malformed "Show me" and an id with a quote never blank the preview', async ({
  page,
}, testInfo) => {
  const { photos } = await setUp(page, testInfo);
  const { show, gallery } = await standalonePreview(page, photos);
  await post(page, [show([words('e2espw01', 2), gallery])]);
  await expect(page.locator('.studio-preview-doc')).toBeVisible();
  await post(page, [
    { type: 'tipme:studio-preview:marks', spots: [null], scale: 1 },
    { type: 'tipme:studio-preview:marks', spots: [{ n: '1' }], scale: 1 },
    { type: 'tipme:studio-preview:go', spot: { n: 1, block: 5 } },
    {
      type: 'tipme:studio-preview:marks',
      spots: [
        { n: 1, block: 'a"]b' },
        { n: 2, block: 'e2espgal' },
      ],
      scale: 1,
    },
    { type: 'tipme:studio-preview:go', spot: { n: 1, block: 'a"]b' } },
  ]);
  // Still drawn, and the good spot in the last marks is marked.
  await expect(page.locator('.studio-preview-doc')).toBeVisible();
  await expect(page.locator('.spot-mark[data-spot-mark="2"]')).toHaveCount(1);
});

test("M-2: a photo the preview doesn't draw is marked on its block; a block it doesn't draw says so", async ({
  page,
}, testInfo) => {
  const { photos } = await setUp(page, testInfo);
  const { images, show, gallery } = await standalonePreview(page, photos);
  // The 2nd photo's file is missing from what the preview has, and so is the photo block's.
  const without = Object.fromEntries(
    Object.entries(images).filter(([id]) => id !== photos[1]),
  );
  await post(page, [
    show(
      [
        words('e2espw01', 2),
        gallery,
        { id: 'e2espph1', kind: 'photo', imageId: photos[1], alt: 'A photo' },
      ],
      without,
    ),
    {
      type: 'tipme:studio-preview:marks',
      spots: [
        { n: 1, block: 'e2espgal', image: photos[1] },
        { n: 2, block: 'e2espph1' },
      ],
      scale: 1,
    },
  ]);
  await expect(page.locator('.spot-mark[data-spot-mark="1"]')).toHaveCount(1);
  const onBlock = await page.evaluate(() => {
    const block = document
      .querySelector('[data-spot-block="e2espgal"]')!
      .getBoundingClientRect();
    const mark = document
      .querySelector('.spot-mark[data-spot-mark="1"]')!
      .getBoundingClientRect();
    return Math.abs(mark.width - block.width - 12) <= 1;
  });
  expect(onBlock, 'spot 1 is marked on the gallery block').toBe(true);
  const answers = () =>
    page.evaluate(() =>
      (
        window as unknown as {
          shown: { spot: { n: number }; found: string }[];
        }
      ).shown.map((m) => `${m.spot.n}:${m.found}`),
    );
  // One press at a time (two in one moment are one press: the last). The block stands in for the
  // photo; the photo block isn't drawn, which the frame says within its short deadline.
  await post(page, [
    {
      type: 'tipme:studio-preview:go',
      spot: { n: 1, block: 'e2espgal', image: photos[1] },
    },
  ]);
  await expect.poll(answers).toEqual(['1:block']);
  await post(page, [
    { type: 'tipme:studio-preview:go', spot: { n: 2, block: 'e2espph1' } },
  ]);
  await expect
    .poll(answers, { timeout: 10_000 })
    .toEqual(['1:block', '2:none']);
});

test('I-2: a Pro gallery on Free with a too-small first photo shows both numbers', async ({
  page,
}, testInfo) => {
  // On Free the gallery is a Pro block, finding 1; its first photo is too small for
  // Clear's tile (141 px at 1440), finding 2 (its size set in the database: uploads are ≥ 600).
  // Pro while the photos are uploaded and the draft saved, then back on Free.
  const who = await signUpRecipient(page, testInfo, { live: false });
  await makePro(who.handle);
  const photos = [await upload(page, 1600), await upload(page, 1600)];
  await sql(
    `UPDATE studio_images SET width = 130, height = 130 WHERE id = $1`,
    [photos[0]],
  );
  const mine = await savedStudio(page);
  const saved = await page.request.put(`${API_ORIGIN}/v1/me/studio/draft`, {
    headers,
    data: {
      rev: mine.rev,
      draft: {
        ...mine.draft,
        style: 'clear',
        blocks: [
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
  await sql(
    `UPDATE profiles SET staff_pro = false, plan = 'free' WHERE handle_lower = $1`,
    [who.handle],
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await openCheck(page);
  await expect(panel.locator('.pst-issue')).toHaveCount(2);
  await previewDrawn(page);
  await expect(marks(page)).toHaveCount(2);
  const frame = await previewFrame(page);
  await panel
    .getByRole('button', { name: 'Show me spot 2 on the preview' })
    .click();
  // Each badge is the topmost thing at its own centre: neither covers the other.
  await expect
    .poll(() =>
      frame.evaluate(() => {
        // The marks ignore the pointer; for this hit test only, they take it.
        const layer = document.querySelector('.spot-layer') as HTMLElement;
        layer.style.pointerEvents = 'auto';
        const seen = [...document.querySelectorAll('.spot-badge')].map((b) => {
          const r = b.getBoundingClientRect();
          const top = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          return `${b.textContent}:${top === b || b.contains(top)}`;
        });
        layer.style.pointerEvents = '';
        return seen;
      }),
    )
    .toEqual(['1:true', '2:true']);
});

test("I-3: after a fix renumbers the spots, no other spot pulses; an undo later doesn't move the preview", async ({
  page,
}, testInfo) => {
  await setUp(page, testInfo, { empties: 2 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const panel = await openCheck(page);
  const cards = panel.locator('.pst-issue');
  await expect(cards).toHaveCount(3);
  await previewDrawn(page);
  await expect(marks(page)).toHaveCount(3);
  const frame = await previewFrame(page);
  // Show me on 2 (the first empty block), then fix it at once: the other empty block becomes 2.
  await cards
    .nth(1)
    .getByRole('button', { name: 'Show me spot 2 on the preview' })
    .click();
  await cards.nth(1).getByRole('button', { name: 'Remove the block' }).click();
  await expect(cards).toHaveCount(2);
  await expect(marks(page)).toHaveCount(2);
  const pulsing = () =>
    frame.evaluate(() => ({
      go: document.querySelectorAll('.spot-mark[data-go]').length,
      moving: [...document.querySelectorAll('.spot-mark')].filter(
        (m) => m.getAnimations().length > 0,
      ).length,
    }));
  for (let i = 0; i < 5; i += 1) {
    expect(await pulsing()).toEqual({ go: 0, moving: 0 });
    await page.waitForTimeout(200);
  }
  // Long after, Undo brings the block back: the preview stays where it is, with no pulse.
  await page.waitForTimeout(3500);
  const before = await frame.evaluate(() => scrollY);
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(cards).toHaveCount(3);
  await expect(marks(page)).toHaveCount(3);
  await page.waitForTimeout(1000);
  expect(await frame.evaluate(() => scrollY)).toBe(before);
  expect(await pulsing()).toEqual({ go: 0, moving: 0 });
});

test('M-3: a "Show me" pressed while the phone\'s preview is still loading is shown once it loads', async ({
  page,
}, testInfo) => {
  const { photos } = await setUp(page, testInfo);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  // Hold the Check tab's new frame until "Show me" has been pressed.
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/studio-preview', async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole('tab', { name: /^Check/ }).click();
  const panel = page.getByRole('tabpanel');
  await panel
    .getByRole('button', { name: 'Show me spot 1 on the preview' })
    .click();
  release();
  await previewDrawn(page);
  const frame = await previewFrame(page);
  await photoShown(frame, photos[1]!, 10_000);
  await expect(panel.locator('.pst-check > p[role="status"]')).toHaveText(
    'Spot 1 shown on the preview.',
  );
});
