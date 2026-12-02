import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './helpers';

// The careers pages (owner request, 1 Dec 2026): /careers lists open roles, /careers/<role> is one
// role with an "Apply by email" link. No form and nothing stored about a candidate. Each role is a
// Markdown file the owner edits on GitHub (apps/web/content/careers), read by this production build.
const SLUG = 'business-relationship-manager';
const ROLE = `/careers/${SLUG}`;
const PAGES = ['/careers', ROLE];
// 720 is 1440 at 200% zoom.
const WIDTHS = [320, 390, 430, 720, 1440];

test('home footer → Careers → the role → Apply opens an email to hr@ with the subject', async ({
  page,
}) => {
  await page.goto('/');
  const footer = page.getByRole('navigation', { name: 'Footer navigation' });
  await footer.getByRole('link', { name: 'Careers' }).click();
  await expect(page).toHaveURL(/\/careers$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Work with us at TipMe' }),
  ).toBeVisible();
  const list = page.getByRole('list', { name: 'Open roles' });
  const card = list.getByRole('listitem').filter({
    hasText: 'Business Relationship Manager',
  });
  await expect(card).toContainText('Growth and Partnerships');
  await expect(card).toContainText('Uyo, Nigeria / Remote');
  await expect(card).toContainText('Contract, renewable every 3 months');
  await expect(card).toContainText('Interviews begin Monday, 7 December 2026');
  await card.getByRole('link', { name: /View role/ }).click();
  await expect(page).toHaveURL(new RegExp(`${ROLE}$`));
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Business Relationship Manager (BRM)',
    }),
  ).toBeVisible();
  await expect(page.locator('.role-meta')).toContainText(
    'Interviews beginMonday, 7 December 2026',
  );
  for (const heading of [
    'About TipMe and the role',
    'What you will do',
    'Who you are',
    'Nice to have',
    'What success looks like',
    'What we offer',
    'How to apply',
  ])
    await expect(
      page.getByRole('heading', { level: 2, name: heading }),
    ).toBeVisible();
  // Nothing unsettled is shown: no brackets, no closing date.
  await expect(page.locator('main')).not.toContainText(/[[\]]/);
  await expect(page.locator('main')).not.toContainText('Applications close');
  const apply = page.getByRole('link', { name: 'Apply by email' }).first();
  await expect(apply).toHaveAttribute(
    'href',
    'mailto:hr@usetipme.xyz?subject=BRM%20Application%20%E2%80%93%20',
  );
  // The address is text too, for a phone with no mail app.
  await expect(page.locator('.role-email').first()).toHaveText(
    'hr@usetipme.xyz',
  );
  await expect(
    page.getByRole('link', { name: 'www.usetipme.xyz' }),
  ).toHaveAttribute('href', '/');
});

test('the role page shows the Markdown file: bold labels, the table and the KPI line', async ({
  page,
}) => {
  await page.goto(ROLE);
  const doing = page.getByRole('region', { name: 'What you will do' });
  const labels = doing.getByRole('listitem').locator('strong');
  await expect(labels).toHaveText([
    'Find and win.',
    'Onboard.',
    'Build relationships.',
    'Drive activation and growth.',
    'Retain.',
    'Report and forecast.',
    'Represent the market.',
    'Show up for TipMe.',
  ]);
  await expect(doing.getByRole('listitem').first()).toHaveText(
    'Find and win. Identify and approach creators, businesses, communities, churches, NGOs and institutions that fit TipMe, and pitch the platform with confidence.',
  );
  const success = page.getByRole('region', { name: 'What success looks like' });
  const table = success.getByRole('table');
  await expect(table.getByRole('columnheader')).toHaveText([
    'When',
    'What we expect',
  ]);
  await expect(table.getByRole('rowheader')).toHaveText([
    'First 7 days',
    'By day 15',
    'By day 30',
  ]);
  await expect(success.locator('table + p')).toHaveText(
    'KPIs for your role will be agreed with you in your first week.',
  );
  // The numbered steps, then the button, then the sign-off.
  const apply = page.getByRole('region', { name: 'How to apply' });
  await expect(apply.locator('ol > li')).toHaveCount(4);
  await expect(apply.locator('ol + .role-apply a.tm-button')).toHaveText(
    'Apply by email',
  );
  await expect(apply.locator('.role-sign')).toHaveText(
    'Together, we build bigger.',
  );
});

// The owner asked for bullet points (1 Dec 2026): the site-wide reset drops list markers, so the
// role page puts them back (bullets, numbers) and spaces its paragraphs, on the role page only.
test('the role page shows bullets, numbers and a gap between paragraphs', async ({
  page,
}) => {
  await page.goto(ROLE);
  const marker = (el: Element) => {
    const li = getComputedStyle(el);
    const m = getComputedStyle(el, '::marker');
    let ground = 'rgb(255, 254, 250)';
    for (let p = el.parentElement; p; p = p.parentElement) {
      const bg = getComputedStyle(p).backgroundColor;
      if (/^rgb\(/.test(bg)) {
        ground = bg;
        break;
      }
    }
    return { type: li.listStyleType, colour: m.color, ground };
  };
  const bullet = await page
    .getByRole('region', { name: 'What you will do' })
    .locator('ul > li')
    .first()
    .evaluate(marker);
  expect(bullet.type).toBe('disc');
  expect(
    ratio(parse(bullet.colour), parse(bullet.ground)),
  ).toBeGreaterThanOrEqual(4.5);
  const step = await page
    .getByRole('region', { name: 'How to apply' })
    .locator('ol > li')
    .first()
    .evaluate(marker);
  expect(step.type).toBe('decimal');
  expect(ratio(parse(step.colour), parse(step.ground))).toBeGreaterThanOrEqual(
    4.5,
  );
  const about = page
    .getByRole('region', { name: 'About TipMe and the role' })
    .locator('p');
  const gap = await about
    .nth(1)
    .evaluate((el) => parseFloat(getComputedStyle(el).marginTop));
  expect(gap).toBeGreaterThan(0);
  // Only the role page: the careers list keeps its plain cards.
  await page.goto('/careers');
  expect(
    await page
      .getByRole('list', { name: 'Open roles' })
      .evaluate((el) => getComputedStyle(el).listStyleType),
  ).toBe('none');
  // Forced colours: the markers are still drawn, in a real colour.
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto(ROLE);
  const forced = await page
    .getByRole('region', { name: 'What you will do' })
    .locator('ul > li')
    .first()
    .evaluate(marker);
  expect(forced.type).toBe('disc');
  expect(parse(forced.colour)[3]).toBeGreaterThan(0);
});

// The server's clock can't move in a production build, so a test-copy page shows the role's own
// Markdown file on a chosen day with a chosen closing date (app/dev/careers-closed).
const ON_A_DAY = `/dev/careers-closed/${SLUG}`;

test('a closed role (the day after its closing date) hides How to apply and the button', async ({
  page,
}) => {
  await page.goto(`${ON_A_DAY}?closesOn=2026-12-20&today=2026-12-21`);
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Business Relationship Manager (BRM)',
    }),
  ).toBeVisible();
  await expect(page.locator('.role-closed')).toHaveText(
    'Applications for this role have closed.',
  );
  const apply = page.getByRole('region', { name: 'How to apply' });
  await expect(apply.locator('p').first()).toHaveText(
    'Applications for this role have closed.',
  );
  await expect(apply.locator('ol')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Apply by email' })).toHaveCount(
    0,
  );
  await expect(page.locator('main')).not.toContainText(
    /hr@usetipme|Email your resume|Send your resume/,
  );
  // The rest of the role stays.
  await expect(
    page.getByRole('region', { name: 'What you will do' }).locator('strong'),
  ).toHaveCount(8);

  // On its last day it is still open.
  await page.goto(`${ON_A_DAY}?closesOn=2026-12-20&today=2026-12-20`);
  await expect(page.locator('.role-closed')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Apply by email' }).first(),
  ).toBeVisible();
});

test('an unknown role is the not-found page', async ({ page }) => {
  // As with an unknown handle, the page streams after its first bytes, so the status is 200; what
  // matters is the not-found page and that search engines are told to keep it out.
  await page.goto('/careers/no-such-role');
  await expect(page.getByText('We can’t find that page.')).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    /noindex/,
  );
});

test('the pages say what they are: titles, canonical links, and a JobPosting on the role only', async ({
  page,
}) => {
  await page.goto('/careers');
  await expect(page).toHaveTitle(/Careers/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    /\/careers$/,
  );
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    'Careers',
  );
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(
    0,
  );

  await page.goto(ROLE);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    new RegExp(`${ROLE}$`),
  );
  const scripts = page.locator('script[type="application/ld+json"]');
  await expect(scripts).toHaveCount(1);
  const posting = JSON.parse((await scripts.textContent()) ?? '');
  expect(posting['@type']).toBe('JobPosting');
  expect(posting.employmentType).toBe('CONTRACTOR');
  expect(posting.datePosted).toBe('2026-12-01');
  expect(posting.baseSalary).toBeUndefined();
  expect(posting.validThrough).toBeUndefined();
});

test('the site footer links to Careers on marketing pages only', async ({
  page,
}) => {
  const link = page
    .getByRole('navigation', { name: 'Footer navigation', includeHidden: true })
    .getByRole('link', { name: 'Careers', includeHidden: true });
  for (const path of ['/', '/for-creators', '/legal/privacy']) {
    await page.goto(path);
    await expect(link, path).toBeVisible();
  }
  // Pages that are not marketing pages (a tip page, receipt or business page shows this same footer
  // in places) keep the links they had: the link is there in the markup but never shown.
  for (const path of ['/sign-in', '/no-such-page-careers']) {
    await page.goto(path);
    await expect(link, path).toBeHidden();
  }
});

for (const path of PAGES)
  for (const width of WIDTHS)
    test(`${path} fits at ${width}px with no sideways scroll and 44px targets`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.locator('main h1')).toBeVisible();
      const over = await page.evaluate(() => {
        const root = document.documentElement;
        const wide = [...document.querySelectorAll('main *')]
          .filter(
            (el) => el.getBoundingClientRect().right > root.clientWidth + 0.5,
          )
          .map((el) => el.tagName + '.' + el.className);
        return { scroll: root.scrollWidth - root.clientWidth, wide };
      });
      expect(over.scroll).toBeLessThanOrEqual(0);
      expect(over.wide).toEqual([]);
      // Buttons and stand-alone links are at least 44 x 44 (links inside a sentence are exempt).
      const small = await page
        .locator('main a.tm-button, main a.text-link')
        .evaluateAll((els) =>
          els
            .filter((el) => el.getClientRects().length > 0)
            .map((el) => {
              const r = el.getBoundingClientRect();
              return { name: el.textContent, w: r.width, h: r.height };
            })
            .filter((r) => r.w < 44 || r.h < 44),
        );
      expect(small).toEqual([]);
    });

for (const path of PAGES)
  test(`${path} has no axe violations`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    await expectAccessible(page);
  });

type Rgba = [number, number, number, number];
const parse = (css: string): Rgba => {
  const n = (css.match(/[\d.]+/g) ?? []).map(Number);
  return [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0, n[3] ?? 1];
};
const lum = ([r, g, b]: Rgba) => {
  const f = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: Rgba, b: Rgba) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

/** Each visible text node's colour, size, and the first opaque background behind it. */
async function textColours(page: Page) {
  return page.evaluate(() => {
    const out: {
      name: string;
      colour: string;
      ground: string;
      large: boolean;
    }[] = [];
    const walker = document.createTreeWalker(
      document.querySelector('main')!,
      NodeFilter.SHOW_TEXT,
    );
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim()) continue;
      const el = n.parentElement!;
      if (el.getClientRects().length === 0) continue;
      const style = getComputedStyle(el);
      let ground = 'rgb(243, 242, 238)';
      for (let p: Element | null = el; p; p = p.parentElement) {
        const bg = getComputedStyle(p).backgroundColor;
        if (/^rgb\(/.test(bg) || /, 1\)$/.test(bg)) {
          ground = bg;
          break;
        }
      }
      const size = parseFloat(style.fontSize);
      out.push({
        name: n.textContent.trim().slice(0, 30),
        colour: style.color,
        ground,
        large: size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700),
      });
    }
    return out;
  });
}

for (const path of PAGES)
  test(`${path}: text is at least 4.5:1 (3:1 large) and the Apply or View button stands out 3:1`, async ({
    page,
  }) => {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    const items = await textColours(page);
    expect(items.length).toBeGreaterThan(5);
    const weak = items
      .map((i) => ({ ...i, r: ratio(parse(i.colour), parse(i.ground)) }))
      .filter((i) => i.r < (i.large ? 3 : 4.5))
      .map((i) => `${i.name}: ${i.r.toFixed(2)}`);
    expect(weak).toEqual([]);
    // The button's fill against the paper beside it (non-text, 3:1), and its words on the fill.
    const button = page.locator('main a.tm-button').first();
    const facts = await button.evaluate((el) => {
      const style = getComputedStyle(el);
      let ground = 'rgb(255, 254, 250)';
      for (let p = el.parentElement; p; p = p.parentElement) {
        const bg = getComputedStyle(p).backgroundColor;
        if (/^rgb\(/.test(bg)) {
          ground = bg;
          break;
        }
      }
      return { fill: style.backgroundColor, words: style.color, ground };
    });
    expect(
      ratio(parse(facts.fill), parse(facts.ground)),
    ).toBeGreaterThanOrEqual(3);
    expect(ratio(parse(facts.words), parse(facts.fill))).toBeGreaterThanOrEqual(
      4.5,
    );
  });

for (const path of PAGES)
  test(`${path}: forced colours keep the button visible with an edge`, async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto(path);
    const button = page.locator('main a.tm-button').first();
    await expect(button).toBeVisible();
    const edge = await button.evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.borderTopStyle, width: parseFloat(s.borderTopWidth) };
    });
    expect(edge.style).not.toBe('none');
    expect(edge.width).toBeGreaterThan(0);
    const box = await button.boundingBox();
    expect(box!.width).toBeGreaterThan(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

for (const path of PAGES)
  test(`${path}: with reduced motion nothing is animating`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    const running = await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((a) => a.playState === 'running' && a.effect !== null)
          .map((a) => (a as CSSAnimation).animationName ?? 'transition').length,
    );
    expect(running).toBe(0);
  });
