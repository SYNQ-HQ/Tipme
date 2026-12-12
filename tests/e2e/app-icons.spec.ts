import { expect, test } from '@playwright/test';

/** Width and height from a PNG's IHDR chunk (bytes 16–23). */
function pngSize(body: Buffer) {
  expect(body.subarray(1, 4).toString('latin1')).toBe('PNG');
  return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
}

test('the home page links a manifest named TipMe and an Apple touch icon', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);

  const response = await request.get('/manifest.webmanifest');
  expect(response.status()).toBe(200);
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    name: 'TipMe',
    short_name: 'TipMe',
    start_url: '/',
    display: 'browser',
    theme_color: '#7A32F9',
    background_color: '#FFFFFF',
  });
  expect(manifest.icons).toEqual([
    {
      src: '/icons/192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/icons/512-maskable.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ]);
});

test('each icon is a PNG of its stated size', async ({ page, request }) => {
  await page.goto('/');
  const apple = await page
    .locator('link[rel="apple-touch-icon"]')
    .getAttribute('href');
  expect(apple).toBe('/icons/apple-touch-icon.png');
  for (const [src, side] of [
    [apple!, 180],
    ['/icons/favicon-32.png', 32],
    ['/icons/favicon-48.png', 48],
    ['/icons/192.png', 192],
    ['/icons/512-maskable.png', 512],
  ] as const) {
    const response = await request.get(src);
    expect(response.status(), src).toBe(200);
    expect(response.headers()['content-type'], src).toBe('image/png');
    expect(pngSize(await response.body()), src).toEqual({
      width: side,
      height: side,
    });
  }
});

test('the tab icon is the heart on a white tile, at 32 and 48 px, Home included', async ({
  page,
  request,
}) => {
  const iconLinks = () =>
    page
      .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
      .evaluateAll((links) =>
        links.map((l) => [
          l.getAttribute('rel'),
          l.getAttribute('href'),
          l.getAttribute('sizes'),
          l.getAttribute('type'),
        ]),
      );
  await page.goto('/for-creators');
  const site = await iconLinks();
  expect(site.filter(([rel]) => rel === 'icon')).toEqual([
    ['icon', '/icons/favicon-32.png', '32x32', 'image/png'],
    ['icon', '/icons/favicon-48.png', '48x48', 'image/png'],
  ]);
  expect(site.some(([rel]) => rel === 'apple-touch-icon')).toBe(true);
  // The old drawn icon is gone.
  expect((await request.get('/icon.svg')).status()).toBe(404);
  // Home links the same set (owner, 12 Dec), not the prototype's purple heart.
  await page.goto('/');
  expect(await iconLinks()).toEqual(site);
  await expect(page.locator('link[href="/icons/heart.svg"]')).toHaveCount(0);
});

test('/favicon.ico is the heart tile, at 32 and 48 px', async ({ request }) => {
  const response = await request.get('/favicon.ico');
  expect(response.status()).toBe(200);
  const body = await response.body();
  // ICONDIR: reserved 0, type 1 (icon), two images.
  expect([
    body.readUInt16LE(0),
    body.readUInt16LE(2),
    body.readUInt16LE(4),
  ]).toEqual([0, 1, 2]);
  expect([body[6], body[22]]).toEqual([32, 48]);
});

test('the logo masks are preloaded, and each is fetched once', async ({
  page,
}) => {
  const fetched: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/brand/tipme-wordmark-'))
      fetched.push(new URL(r.url()).pathname);
  });
  // The shared header's logo (Home's nav carries its masks in its own sheet: home-menu.spec.ts).
  await page.goto('/for-creators');
  for (const part of ['ink', 'accent'])
    await expect(
      page.locator(
        `link[rel="preload"][as="image"][href="/brand/tipme-wordmark-${part}.png"]`,
      ),
    ).toHaveCount(1);
  await page.waitForLoadState('networkidle');
  // The preload and the CSS mask share one request (same CORS mode).
  expect(fetched.sort()).toEqual([
    '/brand/tipme-wordmark-accent.png',
    '/brand/tipme-wordmark-ink.png',
  ]);
});

test('Home asks for no logo files: its nav carries the logo in its own sheet, and the shared header is not there', async ({
  page,
}) => {
  const fetched: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/brand/tipme-wordmark-'))
      fetched.push(new URL(r.url()).pathname);
  });
  await page.goto('/');
  await expect(
    page.locator('link[rel="preload"][href^="/brand/tipme-wordmark-"]'),
  ).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  expect(fetched).toEqual([]);
});

test('an unknown icon file is 404', async ({ request }) => {
  expect((await request.get('/icons/64.png')).status()).toBe(404);
});
