import { expect, test, type Page } from '@playwright/test';
import {
  isOpen,
  longDate,
  mailtoHref,
} from '../../apps/web/src/lib/careers/careers.ts';
import type { Block, Inline } from '../../apps/web/src/lib/careers/markdown.ts';
import { plainText } from '../../apps/web/src/lib/careers/markdown.ts';
import { careerRoles } from '../../apps/web/src/lib/careers/roles.ts';
import { expectAccessible, look, lookOnly } from './helpers';

// The careers pages (owner request, 1 Dec 2026): /careers lists open roles, /careers/<role> is one
// role with an "Apply by email" link. No form and nothing stored about a candidate. Each role is a
// Markdown file the owner edits on GitHub (apps/web/content/careers), read by this production build.
//
// Ruling CM-2: the owner may reword, close, add or remove roles, and CI must stay green. So this
// spec reads the same files with the site's own loader and checks that the page shows what they
// say; it never holds a role's words itself. It relies only on what the README requires: the
// details at the top and a "How to apply" section.
const ROLES = careerRoles();
const NOW = new Date();
const OPEN = ROLES.filter((r) => isOpen(r, NOW));
// The role to look at: an open one if there is one, else any.
const role = OPEN[0] ?? ROLES[0];
// The server's clock can't move in a production build, so a test-copy page shows a role's own
// file on a chosen day with a chosen closing date (app/dev/careers-closed).
const onADay = (slug: string, query: string) =>
  `/dev/careers-closed/${slug}?${query}`;
const nextDay = (iso: string) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
// The role page, open: the real page while the role is open, else its file on the day it was posted.
const VIEW = role
  ? isOpen(role, NOW)
    ? `/careers/${role.slug}`
    : onADay(role.slug, `today=${role.datePosted}`)
  : '/careers';
const PAGES = ['/careers', VIEW];
// Pages with a button (View role or Apply by email): the list has one only while a role is open.
const BUTTON_PAGES = OPEN.length ? PAGES : [VIEW];
// 720 is 1440 at 200% zoom.
const WIDTHS = [320, 390, 720, 1440];

/** Every bold run's words in some blocks, in order. */
function bold(blocks: Block[]): string[] {
  const found: string[] = [];
  const walk = (nodes: Inline[]) => {
    for (const n of nodes)
      if (n.type === 'strong') found.push(plainText(n.children));
      else if (n.type === 'em' || n.type === 'link') walk(n.children);
  };
  for (const b of blocks)
    if (b.type === 'list') b.items.forEach(walk);
    else if (b.type === 'table') {
      b.head.forEach(walk);
      b.rows.forEach((r) => r.cells.forEach(walk));
    } else walk(b.text);
  return found;
}

test('home footer → Careers → each open role → Apply opens an email with the subject', async ({
  page,
}) => {
  // Lite Home (no 3D): on CI's software GL the 3D start-up can hold the page past the click.
  await page.goto('/?lite=1');
  // Home has its own footer (components/landing/footer.tsx), with the same links.
  const footer = page.getByRole('navigation', { name: 'Footer', exact: true });
  await footer.getByRole('link', { name: 'Careers' }).click();
  await expect(page).toHaveURL(/\/careers$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Work with us at TipMe' }),
  ).toBeVisible();
  if (!OPEN.length) {
    await expect(
      page.getByText('There are no open roles right now'),
    ).toBeVisible();
    return;
  }
  const list = page.getByRole('list', { name: 'Open roles' });
  await expect(list.getByRole('listitem')).toHaveCount(OPEN.length);
  for (const r of OPEN) {
    await page.goto('/careers');
    const card = list.getByRole('listitem').filter({
      has: page.getByRole('heading', { name: r.title, exact: true }),
    });
    await expect(card).toContainText(r.team);
    await expect(card).toContainText(r.location);
    await expect(card).toContainText(r.employmentType);
    await expect(card).toContainText(
      `Interviews begin ${longDate(r.interviewsBegin)}`,
    );
    await card.getByRole('link', { name: /View role/ }).click();
    await expect(page).toHaveURL(new RegExp(`/careers/${r.slug}$`));
    await expect(
      page.getByRole('heading', { level: 1, name: r.title, exact: true }),
    ).toBeVisible();
    const meta = page.locator('.role-meta');
    for (const value of [
      r.team,
      r.reportsTo,
      r.employmentType,
      r.location,
      longDate(r.interviewsBegin),
    ])
      await expect(meta).toContainText(value);
    for (const heading of [
      'About TipMe and the role',
      ...r.sections.map((s) => s.heading),
    ])
      await expect(
        page.getByRole('heading', { level: 2, name: heading, exact: true }),
      ).toBeVisible();
    // Nothing unsettled is shown: the checks refuse brackets in the files.
    await expect(page.locator('main')).not.toContainText(/[[\]]/);
    const apply = page.getByRole('link', { name: 'Apply by email' }).first();
    await expect(apply).toHaveAttribute('href', mailtoHref(r));
    // The address is text too, for a phone with no mail app.
    await expect(page.locator('.role-email').first()).toHaveText(r.applyEmail);
  }
});

test('the role page shows its Markdown file: bold, lists, tables, the button and the sign-off', async ({
  page,
}) => {
  test.skip(!role, 'There are no role files in apps/web/content/careers.');
  await page.goto(VIEW);
  const regions = [
    { name: 'About TipMe and the role', blocks: role!.summary },
    ...role!.sections.map((s) => ({ name: s.heading, blocks: s.blocks })),
  ];
  for (const { name, blocks } of regions) {
    const region = page.getByRole('region', { name, exact: true });
    await expect(region.locator('strong')).toHaveText(bold(blocks));
    const lists = blocks.filter((b) => b.type === 'list');
    await expect(region.locator('ul')).toHaveCount(
      lists.filter((b) => !b.ordered).length,
    );
    await expect(region.locator('ol')).toHaveCount(
      lists.filter((b) => b.ordered).length,
    );
    const tables = blocks.flatMap((b) => (b.type === 'table' ? [b] : []));
    await expect(region.getByRole('table')).toHaveCount(tables.length);
    for (const [i, t] of tables.entries()) {
      const table = region.getByRole('table').nth(i);
      await expect(table.getByRole('columnheader')).toHaveText(
        t.head.map((c) => plainText(c)),
      );
      await expect(table.getByRole('rowheader')).toHaveText(
        t.rows.map((r) => plainText(r.cells[0] ?? [])),
      );
    }
  }
  const apply = page.getByRole('region', { name: 'How to apply', exact: true });
  await expect(apply.locator('.role-apply a.tm-button')).toHaveText(
    'Apply by email',
  );
  if (
    role!.sections
      .find((s) => s.apply)!
      .blocks.some((b) => b.type === 'list' && b.ordered)
  )
    await expect(apply.locator('ol + .role-apply')).toHaveCount(1);
  if (role!.signOff)
    await expect(page.locator('.role-sign')).toHaveText(
      plainText(role!.signOff),
    );
});

// The owner asked for bullet points (1 Dec 2026): the site-wide reset drops list markers, so the
// role page puts them back (bullets, numbers) and spaces its paragraphs, on the role page only.
test('the role page shows bullets, numbers and a gap between paragraphs', async ({
  page,
}) => {
  test.skip(!role, 'There are no role files in apps/web/content/careers.');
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
  const check = async (forced: boolean) => {
    for (const [selector, type] of [
      ['.role-column ul > li', 'disc'],
      ['.role-column ol > li', 'decimal'],
    ] as const) {
      const items = page.locator(selector);
      for (let i = 0; i < (await items.count()); i++) {
        const m = await items.nth(i).evaluate(marker);
        expect(m.type, `${selector} ${i}`).toBe(type);
        if (forced) expect(parse(m.colour)[3]).toBeGreaterThan(0);
        else
          await look(() =>
            expect(
              ratio(parse(m.colour), parse(m.ground)),
            ).toBeGreaterThanOrEqual(4.5),
          );
      }
    }
  };
  await page.goto(VIEW);
  await check(false);
  const following = page.locator('.role-column p + p');
  for (let i = 0; i < (await following.count()); i++)
    expect(
      await following
        .nth(i)
        .evaluate((el) => parseFloat(getComputedStyle(el).marginTop)),
    ).toBeGreaterThan(0);
  // Forced colours: the markers are still drawn, in a real colour.
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto(VIEW);
  await check(true);
});

test('the role page CSS gives lists markers, on the role page only', async ({
  page,
}) => {
  // Whatever the files hold, the rules are there: a list in .role-column gets markers; the
  // careers list keeps its plain cards.
  await page.goto('/careers');
  const types = await page.evaluate(() => {
    const column = document.createElement('div');
    column.className = 'role-column';
    column.innerHTML = '<ul><li>a</li></ul><ol><li>b</li></ol><p>c</p><p>d</p>';
    document.querySelector('main')!.append(column);
    const [ul, ol] = [...column.querySelectorAll('li')];
    const p = column.querySelectorAll('p')[1]!;
    const result = {
      ul: getComputedStyle(ul!).listStyleType,
      ol: getComputedStyle(ol!).listStyleType,
      gap: parseFloat(getComputedStyle(p).marginTop),
      list: getComputedStyle(
        document.querySelector('.careers-list, .careers-empty')!,
      ).listStyleType,
    };
    column.remove();
    return result;
  });
  expect(types.ul).toBe('disc');
  expect(types.ol).toBe('decimal');
  expect(types.gap).toBeGreaterThan(0);
  if (OPEN.length) expect(types.list).toBe('none');
});

test('a closed role (the day after its closing date) hides How to apply and the button', async ({
  page,
}) => {
  test.skip(!role, 'There are no role files in apps/web/content/careers.');
  const r = role!;
  const day = r.datePosted;
  await page.goto(onADay(r.slug, `closesOn=${day}&today=${nextDay(day)}`));
  await expect(
    page.getByRole('heading', { level: 1, name: r.title, exact: true }),
  ).toBeVisible();
  await expect(page.locator('.role-closed')).toHaveText(
    'Applications for this role have closed.',
  );
  const apply = page.getByRole('region', { name: 'How to apply', exact: true });
  // Only its heading, the closed line and (if the file has one) the sign-off are left.
  await expect(apply.locator(':scope > *')).toHaveCount(r.signOff ? 3 : 2);
  await expect(apply.locator('p').first()).toHaveText(
    'Applications for this role have closed.',
  );
  await expect(page.getByRole('link', { name: 'Apply by email' })).toHaveCount(
    0,
  );
  await expect(page.locator(`a[href="${mailtoHref(r)}"]`)).toHaveCount(0);
  await expect(page.locator('.role-email')).toHaveCount(0);
  // The rest of the role stays.
  for (const s of r.sections)
    await expect(
      page.getByRole('heading', { level: 2, name: s.heading, exact: true }),
    ).toBeVisible();

  // On its last day it is still open.
  await page.goto(onADay(r.slug, `closesOn=${day}&today=${day}`));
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

test('the pages say what they are: titles, canonical links, and a JobPosting on an open role only', async ({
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

  for (const r of ROLES) {
    const path = `/careers/${r.slug}`;
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      new RegExp(`${path}$`),
    );
    const scripts = page.locator('script[type="application/ld+json"]');
    if (!isOpen(r, NOW)) {
      await expect(scripts).toHaveCount(0);
      continue;
    }
    await expect(scripts).toHaveCount(1);
    const posting = JSON.parse((await scripts.textContent()) ?? '');
    expect(posting['@type']).toBe('JobPosting');
    expect(posting.title).toBe(r.title);
    expect(posting.employmentType).toBe('CONTRACTOR');
    expect(posting.datePosted).toBe(r.datePosted);
    expect(posting.description).toBe(r.description);
    expect(posting.baseSalary).toBeUndefined();
    expect(posting.validThrough).toBe(
      r.closesOn ? `${r.closesOn}T23:59:59+01:00` : undefined,
    );
  }
});

test('the site footer links to Careers on marketing pages only', async ({
  page,
}) => {
  const link = page
    .getByRole('navigation', { name: 'Footer navigation', includeHidden: true })
    .getByRole('link', { name: 'Careers', includeHidden: true });
  for (const path of ['/for-creators', '/legal/privacy']) {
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

for (const path of BUTTON_PAGES)
  test(`${path}: text is at least 4.5:1 (3:1 large) and the Apply or View button stands out 3:1`, async ({
    page,
  }) => {
    // Contrast measured from colours: the same family as axe's colour checks, off with them.
    lookOnly();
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

for (const path of BUTTON_PAGES)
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
