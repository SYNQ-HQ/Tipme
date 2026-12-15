import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { signUpRecipient, violationLines, withAxe } from './helpers';
import { accountOf } from './business-fixtures';
import { seedOrganisation } from './giving-fixtures';
import { setPosterSwitch } from './poster-switch';
import { WEB_ORIGIN } from './stack';

// The poster Print your codes behind the dashboard_poster switch (the Giving board's G10, approved 15
// Dec 2026, on the lilac scene like My QR): /dashboard/giving/codes/print picks it on the server
// while the switch is on, and today's page otherwise. The reads, the format and colour, `?code=`
// and printing are today's (useGivingCodesPrint), and so are the printed sheets (Sheet). Behaviour
// only: how it looks is checked by eye on the PR's photos (GIVING_POSTER_SCREENS names a folder).
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. The file runs in order in one worker: the switch-off test first, then the rest with
// the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

type Decode = (
  data: Uint8ClampedArray,
  w: number,
  h: number,
) => { data: string } | null;
const jsQR = createRequire(resolve('apps/web/package.json'))('jsqr') as Decode;
const sharp = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
) => {
  ensureAlpha(): {
    raw(): {
      toBuffer(o: { resolveWithObject: true }): Promise<{
        data: Buffer;
        info: { width: number; height: number };
      }>;
    };
  };
};

/** What a scanner reads from a PNG. */
async function decodePng(png: Buffer): Promise<string | undefined> {
  const { data, info } = await sharp(png)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
}

/** What a scanner reads from a drawn canvas. */
async function scan(canvas: Locator): Promise<string | undefined> {
  const png = await canvas.evaluate((element) => {
    const target = element as HTMLCanvasElement;
    return target.width === 0 ? null : target.toDataURL('image/png');
  });
  if (!png) return undefined;
  return decodePng(
    Buffer.from(png.replace(/^data:image\/png;base64,/, ''), 'base64'),
  );
}

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
type Theme = 'light' | 'dark';

/** The frame's theme, as its button sets it (the saved choice), without reloading the page. */
async function setTheme(page: Page, theme: Theme) {
  await page.evaluate((value) => {
    localStorage.setItem('tm-theme', value);
    window.dispatchEvent(new StorageEvent('storage'));
  }, theme);
  const frame = page.locator('main.dps');
  await expect(frame).toHaveAttribute('data-theme', theme);
  // The frame eases its colour over 0.7 s: measured and photographed once it has landed.
  await expect(frame).toHaveCSS(
    'background-color',
    // The lilac scene, the same in either theme.
    'rgb(233, 221, 255)',
  );
}

/** No sideways scroll: the table reflows on a phone, it never scrolls the page. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * No axe violations (WCAG 2.2 AA, colour contrast included) in this page's own content, the root
 * .dpgc, when TIPME_UI_CHECKS=enforce. The frame around it (top row, footer) is shared by every
 * poster page and checked with them.
 */
async function pageAccessible(page: Page) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include('.dpgc')
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });
}

/**
 * At each width, in light and (while photos or UI checks are wanted) dark: no sideways scroll, no
 * axe violations in the page's content (UI checks only), and a photo when GIVING_POSTER_SCREENS
 * names a folder (never a baseline, never in CI). Ends on the phone, light.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.GIVING_POSTER_SCREENS;
  // The lilac scene looks the same in light and dark (board Q1): one theme is enough.
  const themes: Theme[] = ['light'];
  for (const theme of themes) {
    await setTheme(page, theme);
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => fits(page)).toBe(true);
      if (viewport === PHONE) await pageAccessible(page);
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      // No focus ring left over from a click (the skip link once took it).
      await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.blur(),
      );
      await page.screenshot({
        // A full-page photo draws the phone's fixed tab bar partway down, over the page, and can
        // catch the skip link mid-way: both left out of the photo, never out of the page.
        style:
          viewport === PHONE
            ? '.dps-tabbar, .skip-link { visibility: hidden; }'
            : '.skip-link { visibility: hidden; }',
        path: `${dir}/${name}-${theme}-${viewport.width}.png`,
        fullPage: true,
        animations: 'disabled',
        caret: 'hide',
      });
    }
  }
  await setTheme(page, 'light');
  await page.setViewportSize(PHONE);
}

/** The live-events stream answers at once (its long poll holds pages). */
async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

/** Counts window.print() calls instead of opening the print dialog. */
async function stubPrint(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => {
      (window as unknown as { printed: number }).printed += 1;
    };
  });
}
const printed = (page: Page) =>
  page.evaluate(() => (window as unknown as { printed: number }).printed);

/** A signed-in owner of a fresh organisation (verified unless said), Free: no branches. */
async function ownerOf(
  page: Page,
  testInfo: TestInfo,
  status: 'pending' | 'verified' | 'suspended' = 'verified',
) {
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  return { userId, ...(await seedOrganisation({ owner: userId, status })) };
}

const codes = (organisationId: string, extra = '') =>
  `/dashboard/giving/codes/print?org=${organisationId}${extra}`;

const sheets = (page: Page) =>
  page
    .locator('.dpgc')
    .getByRole('img', { name: /^Code for Grace Assembly · / });

// The printed pages' sizes in points, from Chromium's PDF of the page at the sheets' own paper.
async function printedPages(page: Page): Promise<string[]> {
  // A PDF follows emulated media, so paper is asked for by name, then the default comes back.
  await page.emulateMedia({ media: 'print' });
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  await page.emulateMedia({ media: null });
  return (pdf.match(/\/MediaBox\s*\[[^\]]*\]/g) ?? []).map((box) =>
    box
      .replace(/^\/MediaBox\s*\[\s*0 0 /, '')
      .replace(/\s*\]$/, '')
      .split(/\s+/)
      .map((n) => Math.round(Number(n)))
      .join('x'),
  );
}
// A5 in points (148 × 210 mm), the sign's page (globals.css @page business-sign).
const A5 = '420x595';

test("@alone with the switch off, Print your codes is today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { organisationId } = await ownerOf(page, testInfo);
  await page.goto(codes(organisationId));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Print your codes' }),
  ).toBeVisible();
  await expect(page.locator('.print-card.business-print')).toBeVisible();
  await expect(
    page.getByRole('img', { name: /^Code for Grace Assembly · / }),
  ).toHaveCount(7);
  await expect(page.locator('.dpgc')).toHaveCount(0);
  await expect(page.locator('main.dps')).toHaveCount(0);
  // Today's paper: one A5 page per code (the poster's paper is held to the same).
  expect(await printedPages(page)).toEqual(Array(7).fill(A5));
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's page again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone the lilac scene: every code as today’s sheet, Sign and Table tent, Black and Purple, printed alone', async ({
    page,
  }, testInfo) => {
    const { organisationId, slug } = await ownerOf(page, testInfo);
    await page.goto(codes(organisationId));
    await expect(page.locator('main.dps')).toHaveAttribute(
      'data-scene',
      'lilac',
    );
    const head = page.getByRole('region', { name: 'Print your codes' });
    await expect(head.locator('.dp-chip')).toHaveText('Codes');
    await expect(head).toContainText(
      'One code per printed page. Each one leads to Grace Assembly on TipMe.',
    );
    await expect(head.locator('em')).toHaveText('Grace Assembly');
    await expect(head.getByRole('link', { name: 'Back' })).toHaveAttribute(
      'href',
      `/dashboard/giving?org=${organisationId}#codes`,
    );
    // The organisation's code, then each category's: today's sheets, each one a scannable QR.
    await expect(sheets(page)).toHaveCount(7);
    await expect
      .poll(() => scan(sheets(page).nth(0)))
      .toBe(`${WEB_ORIGIN}/give/${slug}?src=qr`);
    await expect
      .poll(() => scan(sheets(page).nth(1)))
      .toBe(`${WEB_ORIGIN}/give/${slug}/tithe?src=qr`);
    const format = page.getByRole('group', { name: 'Format' });
    const colour = page.getByRole('group', { name: 'Colour' });
    await expect(format.getByRole('radio', { name: /^Sign/ })).toBeChecked();
    await expect(format).toContainText('Prints on A5');
    await expect(colour.getByRole('radio', { name: 'Black' })).toBeChecked();
    await expect(
      page.locator('.dpgc figure.business-print__sheet--sign'),
    ).toHaveCount(7);
    // The board's lean, on screen only.
    await expect(sheets(page).nth(1)).not.toHaveCSS('transform', 'none');
    await atBothWidths(page, 'g10-1-sign');

    await format.getByRole('radio', { name: /^Table tent/ }).check();
    await colour.getByRole('radio', { name: 'Purple' }).check();
    await expect(
      page.locator('.dpgc figure.business-print__sheet--tent'),
    ).toHaveCount(7);
    await expect
      .poll(() => scan(sheets(page).nth(1)))
      .toBe(`${WEB_ORIGIN}/give/${slug}/tithe?src=qr`);
    await atBothWidths(page, 'g10-2-tent');
    // The lilac scene looks the same in the dark theme: the frame stays light.
    await page.evaluate(() => {
      localStorage.setItem('tm-theme', 'dark');
      window.dispatchEvent(new StorageEvent('storage'));
    });
    await expect(page.locator('main.dps')).toHaveAttribute(
      'data-theme',
      'light',
    );
    await page.evaluate(() => localStorage.setItem('tm-theme', 'light'));

    // Print, reached with the keyboard, prints (as today's, window.print()).
    await stubPrint(page);
    await page.setViewportSize(DESKTOP);
    const print = head.getByRole('button', { name: 'Print' });
    expect((await print.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await page.locator('body').focus();
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press('Tab');
      if (await print.evaluate((el) => el === document.activeElement)) break;
    }
    await expect(print).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => printed(page)).toBe(1);

    // On paper: today's sheets alone, flat, one per page, without the frame, the head or the choices.
    await page.emulateMedia({ media: 'print' });
    await expect(sheets(page).nth(0)).toBeVisible();
    for (const away of [
      '.dps-wrap',
      '.dps-tabbar',
      '.dps-foot',
      '.dpgc-hd',
      '.dpgc-opts',
    ])
      await expect(page.locator(away)).toBeHidden();
    await expect(page.locator('.dpgc figcaption').first()).toBeHidden();
    await expect(sheets(page).nth(1)).toHaveCSS('transform', 'none');
    const figure = page.locator('.dpgc figure').first();
    await expect(figure).toHaveCSS('break-after', 'page');
    await expect(page.locator('.dpgc-sheets')).toHaveCSS('display', 'block');
    // The frame's notes (here "Your page is offline") stay off the paper too.
    await expect(page.getByText('Your page is offline')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    // As today's: a Sign prints one A5 page per code, no blank page after the last.
    await format.getByRole('radio', { name: /^Sign/ }).check();
    expect(await printedPages(page)).toEqual(Array(7).fill(A5));
  });

  test('@alone one code only, and none to print', async ({
    page,
  }, testInfo) => {
    const { organisationId, slug } = await ownerOf(page, testInfo);
    // `?code=` is the code's path, as the Codes section's own Print link sends it.
    await page.goto(
      codes(
        organisationId,
        `&code=${encodeURIComponent(`/give/${slug}/tithe`)}`,
      ),
    );
    await expect(sheets(page)).toHaveCount(1);
    await expect(sheets(page)).toHaveAttribute(
      'aria-label',
      /Grace Assembly · Tithe/,
    );
    await page.goto(codes(organisationId, '&code=not-a-code'));
    const head = page.getByRole('region', { name: 'Print your codes' });
    await expect(head).toContainText('No codes to print.');
    await expect(head.getByRole('button', { name: 'Print' })).toBeDisabled();
    await expect(head.getByRole('link', { name: 'Back' })).toBeVisible();
    await expect(sheets(page)).toHaveCount(0);
    await atBothWidths(page, 'g10-6-empty');
  });

  test('@alone not verified yet, and paused by TipMe: no code goes up', async ({
    page,
  }, testInfo) => {
    const pending = await ownerOf(page, testInfo, 'pending');
    await page.goto(codes(pending.organisationId));
    const head = page.getByRole('region', { name: 'Print your codes' });
    await expect(head).toContainText(
      'Your codes can be printed once TipMe has verified Grace Assembly, so no code goes up that leads nowhere.',
    );
    await expect(head.locator('em')).toHaveText('no code goes up');
    await expect(head.getByRole('button', { name: 'Print' })).toHaveCount(0);
    await expect(head.getByRole('link', { name: 'Back' })).toBeVisible();
    await expect(sheets(page)).toHaveCount(0);
    await atBothWidths(page, 'g10-3-unverified');

    // Another organisation this person runs, paused by TipMe: today's paused words.
    const paused = await seedOrganisation({
      owner: pending.userId,
      status: 'suspended',
    });
    await page.goto(codes(paused.organisationId));
    await expect(head).toContainText(
      'TipMe has paused Grace Assembly, so its codes can’t be printed right now.',
    );
    await expect(head.locator('em')).toHaveText('can’t be printed');
    await expect(head.getByRole('button', { name: 'Print' })).toHaveCount(0);
    await expect(sheets(page)).toHaveCount(0);
    await atBothWidths(page, 'g10-4-paused');
  });

  test('@alone loading, then codes that didn’t load', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await ownerOf(page, testInfo);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = false;
    const detail = (url: URL) =>
      url.pathname === `/v1/me/giving/organisations/${organisationId}`;
    await page.route(detail, async (route) => {
      if (fail) return route.fulfill({ status: 500, body: '{}' });
      await held;
      return route.continue();
    });
    await page.goto(codes(organisationId));
    await expect(
      page.locator('.dpgc').getByText('Loading your codes'),
    ).toBeAttached();
    await atBothWidths(page, 'g10-7-loading');
    release();
    await expect(sheets(page)).toHaveCount(7);

    fail = true;
    await page.goto(codes(organisationId));
    const head = page.getByRole('region', { name: 'Print your codes' });
    await expect(head.getByRole('alert')).toHaveText('Your codes didn’t load.');
    await expect(head.locator('em')).toHaveText('didn’t load');
    await expect(head.getByRole('link', { name: 'Back' })).toBeVisible();
    await expect(sheets(page)).toHaveCount(0);
    await atBothWidths(page, 'g10-5-failed');
  });
});
