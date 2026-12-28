import { expect, test } from '@playwright/test';
import { expectAccessible, fitsViewport, tabKey } from './helpers';
import {
  HOST,
  allowedFromEmbed,
  developerApiOn,
  developerApiTo,
  hostPage,
  spyOnStorage,
  writes,
} from './embed-host';
import { sql } from './ops-helpers';
import { WEB_ORIGIN } from './stack';

// The /embed/<handle> page (public API step 7, board B3, plan Task 4): the only page any website
// may frame. One button, badge or card; no cookies, no storage, no outside requests; a tap opens
// the normal tip page. Behaviour and accessibility only: how it looks is on the PR's screenshots.

test.describe('the /embed page', () => {
  test.beforeEach(async () => {
    await developerApiOn();
  });

  test('another site can frame it; nothing is stored and nothing else is asked', async ({
    context,
    page,
  }) => {
    await spyOnStorage(context);
    const asked: string[] = [];
    context.on('request', (r) => {
      if (!r.url().startsWith(HOST)) asked.push(r.url());
    });
    await hostPage(
      context,
      `<h1>Ada's Kitchen Notes</h1><iframe src="${WEB_ORIGIN}/embed/ada?style=card" title="Tip Ada on TipMe" style="border:0;width:100%;max-width:380px;height:330px"></iframe>`,
    );
    const answered = page.waitForResponse((r) =>
      r.url().startsWith(`${WEB_ORIGIN}/embed/ada`),
    );
    await page.goto(HOST);
    const response = await answered;
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers['content-security-policy']).toContain('frame-ancestors *');
    expect(headers['x-frame-options']).toBeUndefined();
    expect(headers['set-cookie']).toBeUndefined();
    // Decision 10: the same answer for everyone, so caches may keep it a little while. The router's
    // own data requests get their own copy (Vary).
    expect(headers['cache-control']).toBe('public, max-age=60, s-maxage=300');
    expect(headers['vary']?.toLowerCase()).toContain('rsc');

    const frame = page.frameLocator('iframe[title="Tip Ada on TipMe"]');
    await expect(frame.getByText('Ada Okafor')).toBeVisible();
    await expect(
      frame.getByText('Liked this? Say thanks with a tip.'),
    ).toBeVisible();
    await expect(frame.getByRole('button', { name: '₦2,000' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(
      frame.getByRole('link', { name: 'Tip ₦2,000' }),
    ).toHaveAttribute('href', '/@ada?amount=2000');
    // Framed, the footer is left out: the card alone.
    await expect(
      frame.getByRole('link', { name: 'How TipMe handles your data' }),
    ).toBeHidden();

    await page.waitForLoadState('networkidle');
    expect(asked.filter((url) => !allowedFromEmbed(url))).toEqual([]);
    expect(await writes(page)).toEqual([]);
    expect(await context.cookies(WEB_ORIGIN)).toEqual([]);
  });

  test('every other page still refuses frames', async ({
    context,
    page,
    request,
  }) => {
    for (const path of ['/@ada', '/dashboard', '/embed', '/embed/ada/x', '/']) {
      const response = await request.get(path, { maxRedirects: 0 });
      const csp = response.headers()['content-security-policy'] ?? '';
      expect(csp, path).toContain("frame-ancestors 'none'");
      expect(response.headers()['x-frame-options'], path).toBe('DENY');
    }
    await hostPage(
      context,
      `<iframe src="${WEB_ORIGIN}/@ada" title="Framed page"></iframe>`,
    );
    await page.goto(HOST);
    // The browser refuses to draw it: none of the page reaches the frame.
    await page.waitForTimeout(1000);
    await expect(
      page.frameLocator('iframe[title="Framed page"]').getByText('Ada Okafor'),
    ).toHaveCount(0);
  });

  test('another casing of /embed/ is sent to the lower-case page, and the redirect refuses frames', async ({
    request,
  }) => {
    for (const [path, to] of [
      ['/Embed/ada?style=card', '/embed/ada?style=card'],
      ['/EMBED/v1.js', '/embed/v1.js'],
      ['/eMbed/x/y', '/embed/x/y'],
      ['/EMBED/%2F%2Fevil.com', '/embed/%2f%2fevil.com'],
    ] as [string, string][]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(308);
      const location = new URL(
        response.headers()['location'] ?? '',
        WEB_ORIGIN,
      );
      expect(location.origin, path).toBe(WEB_ORIGIN);
      expect(`${location.pathname}${location.search}`, path).toBe(to);
      expect(response.headers()['x-frame-options'], path).toBe('DENY');
      expect(response.headers()['content-security-policy'], path).toBe(
        "frame-ancestors 'none'",
      );
    }
    // A doubled slash: Next first folds it (its own 308, no content), then ours. Every hop stays
    // on this site.
    const folded = await request.get('/Embed//evil.com', { maxRedirects: 0 });
    expect(folded.status()).toBe(308);
    expect(folded.headers()['location']).toBe('/Embed/evil.com');
    const ours = await request.get('/Embed/evil.com', { maxRedirects: 0 });
    expect(ours.status()).toBe(308);
    expect(new URL(ours.headers()['location'] ?? '', WEB_ORIGIN).href).toBe(
      `${WEB_ORIGIN}/embed/evil.com`,
    );
    expect(ours.headers()['x-frame-options']).toBe('DENY');
    // Followed, it is the real page with the real page's headers.
    const page = await request.get('/Embed/ada?style=card');
    expect(page.status()).toBe(200);
    expect(page.url()).toBe(`${WEB_ORIGIN}/embed/ada?style=card`);
    expect(page.headers()['content-security-policy']).toContain(
      'frame-ancestors *',
    );
    expect(page.headers()['cache-control']).toBe(
      'public, max-age=60, s-maxage=300',
    );
  });

  test('the script is open to every site and cached for a year', async ({
    request,
  }) => {
    const response = await request.get('/embed/v1.js');
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers['cache-control']).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(headers['access-control-allow-origin']).toBe('*');
    expect(headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(headers['set-cookie']).toBeUndefined();
  });

  test('on its own: the card, the footer and the board’s words', async ({
    page,
  }) => {
    await page.goto('/embed/ada?style=card&amounts=5000,10000,7000&src=menu');
    await expect(page.getByRole('banner')).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'How TipMe handles your data' }),
    ).toHaveAttribute('href', '/legal/privacy');
    // Only the page's own amounts; 7,000 isn't one. The start is the first one shown.
    const chips = page
      .getByRole('group', { name: 'Amount' })
      .getByRole('button');
    await expect(chips).toHaveText(['₦5,000', '₦10,000']);
    await expect(
      page.getByRole('link', { name: 'Tip ₦5,000' }),
    ).toHaveAttribute('href', '/@ada?amount=5000&src=menu');
    await chips.nth(1).click();
    await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByRole('link', { name: 'Tip ₦10,000' }),
    ).toHaveAttribute('href', '/@ada?amount=10000&src=menu');
    const robots = await page
      .locator('meta[name="robots"]')
      .getAttribute('content');
    expect(robots).toContain('noindex');
    await expectAccessible(page);
  });

  test('keyboard: the amounts and the button take focus, visibly', async ({
    page,
  }) => {
    await page.goto('/embed/ada?style=card');
    const chip = page.getByRole('button', { name: '₦5,000' });
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press(tabKey(page));
      if (await chip.evaluate((el) => el === document.activeElement)) break;
    }
    await expect(chip).toBeFocused();
    expect(await chip.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe(
      'solid',
    );
    await page.keyboard.press('Enter');
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    // ₦10,000, then the button.
    await page.keyboard.press(tabKey(page));
    await page.keyboard.press(tabKey(page));
    await expect(page.getByRole('link', { name: 'Tip ₦5,000' })).toBeFocused();
  });

  test('button, badge, colours and the dark theme', async ({ page }) => {
    await page.goto('/embed/ada?label=Buy%20me%20jollof&colour=black');
    await expect(page.getByRole('link', { name: 'Buy me jollof' })).toHaveClass(
      'tmb k',
    );
    await page.goto('/embed/ada?style=badge&colour=white');
    await expect(
      page.getByRole('link', { name: 'Tip ada on TipMe' }),
    ).toHaveClass('tmg w');
    // Bad values fall back to the defaults, never an error page.
    await page.goto(
      '/embed/ada?style=huge&colour=pink&label=%3Cb%3Ehi%3C%2Fb%3E&theme=blue',
    );
    await expect(page.getByRole('link', { name: 'Tip Ada' })).toHaveClass(
      'tmb',
    );
    await page.goto('/embed/ada?style=card&theme=dark');
    await expect(page.locator('.bemb.dk .tmc.dk')).toBeVisible();
    await expectAccessible(page);
  });

  test('an unknown handle says there is none', async ({ page }) => {
    await page.goto('/embed/nobody_here_9?style=card');
    await expect(page.getByText('No tip page here.')).toBeVisible();
    await expect(
      page.getByText(
        'This TipMe page isn’t live. If you own this site, check the handle in your snippet.',
      ),
    ).toBeVisible();
    await expectAccessible(page);
  });

  test('no sideways scroll at 360 px @mobile', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/embed/ada?style=card');
    await expect(page.getByText('Ada Okafor')).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
  });
});

test('closed: /embed answers 404 while the developer API is off @alone', async ({
  page,
}) => {
  // The API keeps the switch up to 15 s, on each side.
  test.setTimeout(90_000);
  await developerApiTo(false);
  try {
    // Partial Prerendering sends the root shell first, so the answer is 200 (as for an unknown
    // /@handle): pin what shows, and that search engines are told not to keep it.
    const response = await page.goto('/embed/ada?style=card');
    await expect(page.getByText('Not found.')).toBeVisible();
    expect(response?.headers()['cache-control']).toBe(
      'public, max-age=60, s-maxage=300',
    );
    expect(response?.headers()['set-cookie']).toBeUndefined();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
      'content',
      /noindex/,
    );
    await expect(page.getByText('Ada Okafor')).toHaveCount(0);
  } finally {
    await developerApiOn();
  }
});

// A page not taking tips (board B3 "paused"). The live payments hold closes every page at once, so
// it stands in for one page's pause here. @alone: the switch is global, and the API keeps it 15 s.
test('a page not taking tips says so, with no way to tip @alone', async ({
  page,
}) => {
  // The API keeps the switch up to 15 s, on each side of the wait.
  test.setTimeout(90_000);
  const holdTo = (enabled: boolean) =>
    sql(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
         VALUES ('live_payments', $1, 'staff', now(), 'e2e: tip button paused')
         ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff'`,
      [enabled],
    );
  await developerApiOn();
  await holdTo(false);
  try {
    // The browser may keep each answer a minute (decision 10): a new address each try.
    let attempt = 0;
    await expect(async () => {
      attempt += 1;
      await page.goto(`/embed/ada?style=card&try=${attempt}`);
      await expect(page.getByText('Tips are paused here.')).toBeVisible({
        timeout: 3_000,
      });
    }).toPass({ timeout: 60_000 });
    await expect(
      page.getByText('Ada isn’t taking tips right now. Try again later.'),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /^Tip/ })).toHaveCount(0);
    await expectAccessible(page);
    await page.goto('/embed/ada');
    await expect(page.getByRole('status')).toHaveText('Tips are paused here.');
  } finally {
    await holdTo(true);
  }
});
