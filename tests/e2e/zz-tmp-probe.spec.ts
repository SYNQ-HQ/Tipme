// TEMPORARY (fix/safari-bugs): diagnostics for the soft-navigation header in WebKit on GitHub's
// Linux runners (it does not happen in WebKit on a Mac). Prints, never fails. Removed before the
// pull request.
import { expect, test, type Page } from '@playwright/test';

const NOT_HIDDEN = `:not([style*='display: none'],[style*='display:none'],[style*='display: none'] *,[style*='display:none'] *)`;

async function watch(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __log: string[] };
    w.__log = [];
    const t0 = performance.now();
    const name = (e: Element) =>
      `${e.tagName}.${(e.className?.toString() ?? '').slice(0, 24)}`;
    new MutationObserver((ms) => {
      for (const m of ms) {
        const at = Math.round(performance.now() - t0);
        const target = m.target as Element;
        if (m.type === 'attributes')
          w.__log.push(
            `${at} attr ${name(target)} ${m.attributeName}=${JSON.stringify(target.getAttribute(m.attributeName!))}`,
          );
        else {
          for (const n of m.addedNodes)
            if (
              n instanceof Element &&
              !/SCRIPT|LINK|META|TITLE/.test(n.tagName)
            )
              w.__log.push(
                `${at} add ${name(n)} [${JSON.stringify(n.getAttribute('style'))}] to ${name(target)}`,
              );
          for (const n of m.removedNodes)
            if (
              n instanceof Element &&
              !/SCRIPT|LINK|META|TITLE/.test(n.tagName)
            )
              w.__log.push(`${at} remove ${name(n)} from ${name(target)}`);
        }
      }
    }).observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'data-header', 'data-style'],
    });
  });
}

async function state(page: Page, label: string) {
  const read = () =>
    page.evaluate((NOT_HIDDEN) => {
      const h = document.querySelector('.site-header')!;
      const mark = h.querySelector('.brand__mark')!;
      const nav = h.querySelector('.site-nav');
      const shell = h.querySelector('.nav-shell');
      return [
        `logo=${getComputedStyle(mark).height}`,
        `bg=${getComputedStyle(h).backgroundColor}`,
        `nav=${nav ? getComputedStyle(nav).display : '-'}`,
        `shellW=${shell ? getComputedStyle(shell).width : '-'}`,
        `profileShown=${document.body.matches(`:has(.profile-page${NOT_HIDDEN})`)}`,
        `studioShown=${document.documentElement.matches(`:has(.studio[data-style]${NOT_HIDDEN})`)}`,
        `marketingShown=${document.body.matches(`:has(.marketing-page${NOT_HIDDEN})`)}`,
      ].join(' ');
    }, NOT_HIDDEN);
  const out = [`${label}:`, `  now       ${await read()}`];
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  out.push(`  2 frames  ${await read()}`);
  await page.waitForTimeout(1000);
  out.push(`  1s        ${await read()}`);
  await page.evaluate(() =>
    document.querySelector('.site-header .brand__mark')!.classList.add('zz-a'),
  );
  out.push(`  mark cls  ${await read()}`);
  await page.evaluate(() =>
    document.querySelector('.site-header')!.classList.add('zz-b'),
  );
  out.push(`  hdr cls   ${await read()}`);
  await page.evaluate(() =>
    document.head.append(document.createElement('style')),
  );
  out.push(`  new sheet ${await read()}`);
  const kids = await page.evaluate(() =>
    [...document.body.children]
      .filter((e) => !/SCRIPT/.test(e.tagName))
      .map(
        (e) =>
          `${e.tagName}.${e.className.toString().slice(0, 24)}[${JSON.stringify(e.getAttribute('style'))}]`,
      )
      .join(' | '),
  );
  out.push(`  body: ${kids}`);
  const log = await page.evaluate(() =>
    (window as unknown as { __log: string[] }).__log.slice(0, 60),
  );
  out.push(...log.map((l) => `    ${l}`));
  console.log(out.join('\n'));
}

const push = async (page: Page, href: string) => {
  await page.evaluate(
    (to) =>
      (
        window as unknown as { next: { router: { push(h: string): void } } }
      ).next.router.push(to),
    href,
  );
  await page.waitForURL((url) => url.pathname === href);
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('probe: / → /@ada by the footer link', async ({ page }) => {
  await page.goto('/');
  await expect(
    page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'How it works' }),
  ).toBeVisible();
  await watch(page);
  await page
    .locator('.site-footer')
    .getByRole('link', { name: 'Try the demo' })
    .click();
  await page.waitForURL((url) => url.pathname === '/@ada');
  await page.locator('main.profile-page:not([style])').waitFor();
  await state(page, '/ → /@ada');
});

test('probe: /@ada → /pro by router.push', async ({ page }) => {
  await page.goto('/@ada');
  await page.getByRole('main').waitFor();
  await watch(page);
  await push(page, '/pro');
  await expect(
    page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'How it works' }),
  ).toBeVisible();
  await state(page, '/@ada → /pro');
});

test('probe: lab → / by the logo', async ({ page }) => {
  await page.goto('/dev/studio-lab?style=stage&mode=light');
  await page.locator('main:not([style]) .studio[data-header="over"]').waitFor();
  await watch(page);
  await page
    .locator('.site-header')
    .getByRole('link', { name: 'TipMe home' })
    .click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(
    page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'How it works' }),
  ).toBeVisible();
  await state(page, 'lab → /');
});
