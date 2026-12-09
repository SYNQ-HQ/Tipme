// TEMPORARY (fix/safari-bugs): diagnostics for the soft-navigation header in WebKit on GitHub's
// Linux runners (it does not happen in WebKit on a Mac). Prints, never fails. Removed before the
// pull request.
import { expect, test, type Page } from '@playwright/test';

const NOT_HIDDEN = `:not([style*='display: none'],[style*='display:none'],[style*='display: none'] *,[style*='display:none'] *)`;

async function watch(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __log: string[]; __first?: boolean };
    w.__log = [];
    const t0 = performance.now();
    const hidden = `:not([style*='display: none'],[style*='display:none'],[style*='display: none'] *,[style*='display:none'] *)`;
    const snap = () =>
      `profileShown=${document.body.matches(`:has(.profile-page${hidden})`)} studioShown=${document.body.matches(`:has(.studio[data-style]${hidden})`)} url=${location.pathname} kids=${[
        ...document.body.children,
      ]
        .filter((e) => /MAIN|DIV/.test(e.tagName))
        .map(
          (e) =>
            `${e.tagName}.${e.className.toString().slice(0, 14)}[${e.getAttribute('style') ?? ''}](${e.querySelectorAll('main,.studio').length})`,
        )
        .join(',')}`;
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
      if (
        !w.__first &&
        ms.some((m) =>
          [...m.addedNodes].some(
            (n) => n instanceof HTMLElement && n.tagName === 'MAIN',
          ),
        )
      ) {
        w.__first = true;
        const h = document.querySelector('.site-header')!;
        w.__log.push(
          `AT COMMIT logo=${getComputedStyle(h.querySelector('.brand__mark')!).height} bg=${getComputedStyle(h).backgroundColor} ${snap()} anims=${document
            .getAnimations()
            .map(
              (a) =>
                `${(a as CSSTransition).transitionProperty ?? (a as CSSAnimation).animationName ?? a.constructor.name}@${((a.effect as KeyframeEffect | null)?.target as Element | null)?.className?.toString().slice(0, 20)}${(a.effect as KeyframeEffect | null)?.pseudoElement ?? ''}`,
            )
            .join(
              ',',
            )} vt=${'activeViewTransition' in document ? String((document as unknown as { activeViewTransition: unknown }).activeViewTransition) : 'n/a'} markTransition=${getComputedStyle(h.querySelector('.brand__mark')!).transition}`,
        );
        let n = 0;
        let last = '';
        const tick = () => {
          const v = `logo=${getComputedStyle(h.querySelector('.brand__mark')!).height} bg=${getComputedStyle(h).backgroundColor}`;
          if (v !== last) w.__log.push(`FRAME ${n} (rAF) ${v} ${snap()}`);
          last = v;
          if (++n < 40) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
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

const SYN_CSS = `<style>
.brand__mark{display:block;width:10px;height:40px}
.nav-shell{width:900px}
body:has(.profile-page${NOT_HIDDEN}) .brand__mark{height:30px}
body:has(.profile-page${NOT_HIDDEN}) .nav-shell{width:800px}
</style>`;
const SYN_BODY = `<div></div><a class="skip-link" href="#m">skip</a><header class="site-header"><div class="nav-shell"><a class="brand" href="/"><span class="wordmark brand__mark"></span></a><nav class="site-nav"><a href="/x">x</a></nav></div></header>`;

for (const [name, leave] of [
  ['profile → marketing (setProperty)', 'prop'],
  ['profile → marketing (setAttribute)', 'attr'],
  ['marketing → profile (setProperty)', 'propIn'],
] as const)
  test(`probe synthetic: ${name}`, async ({ page }) => {
    const first =
      leave === 'propIn'
        ? '<main class="home-page marketing-page">home</main>'
        : '<main class="profile-page">ada</main>';
    await page.setContent(
      `<!doctype html><html><head>${SYN_CSS}</head><body>${SYN_BODY}${first}<footer class="site-footer">f</footer></body></html>`,
    );
    const out = await page.evaluate(async (leave) => {
      const read = () => {
        const m = document.querySelector('.brand__mark')!;
        return `logo=${getComputedStyle(m).height} shell=${getComputedStyle(document.querySelector('.nav-shell')!).width}`;
      };
      const log = [`before ${read()}`];
      const old = document.querySelector('main')!;
      const next = document.createElement('main');
      next.className =
        leave === 'propIn' ? 'profile-page' : 'pro-sell marketing-page';
      next.textContent = 'next';
      old.before(next);
      if (leave === 'attr')
        old.setAttribute('style', 'display: none !important;');
      else old.style.setProperty('display', 'none', 'important');
      log.push(`same task ${read()}`);
      await new Promise((r) => requestAnimationFrame(r));
      log.push(`rAF ${read()}`);
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
      log.push(`2 rAF ${read()}`);
      return log.join(' | ');
    }, leave);
    console.log(`SYNTH ${name}: ${out}`);
  });
