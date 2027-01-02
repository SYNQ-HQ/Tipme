import { expect, type Page } from '@playwright/test';

// Used by the specs that look at the admin's pages: what fits, at every width they are made for.

/** Nothing scrolls sideways or is cut, and every control fits a finger. */
export async function fits(
  page: Page,
  name: string,
  root = 'main.opr',
  /** What a look does on purpose: `tables` may slide inside their card. */
  slides: { tables?: boolean } = {},
) {
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const found = await page.evaluate((within) => {
      const root = document.documentElement;
      const slides = (one: Element) => {
        for (let at = one.parentElement; at; at = at.parentElement)
          if (/auto|scroll/.test(getComputedStyle(at).overflowX)) return true;
        return false;
      };
      const shown = [...document.querySelectorAll(`${within} *`)].filter(
        (one) => one.checkVisibility() && !one.closest('.sr-only'),
      );
      const say = (one: Element) =>
        `${one.tagName}.${one.className} "${(one.textContent ?? '').slice(0, 40)}"`;
      return {
        sideways: root.scrollWidth - root.clientWidth,
        cut: shown
          .filter((one) => {
            const box = one.getBoundingClientRect();
            return (
              one.matches('h1, h2, h3, p, a, button, b, input, td') &&
              box.width > 0 &&
              box.right > root.clientWidth + 1 &&
              !slides(one)
            );
          })
          .map(say),
        // A table wider than its card hides its last columns. Only the roles' grid slides on purpose.
        hidden: shown
          .filter(
            (one) =>
              one.matches('.ops-ot') &&
              !one.querySelector('tbody th') &&
              one.scrollWidth > one.clientWidth + 1,
          )
          .map(
            (one) =>
              `${one.querySelector('table')?.getAttribute('aria-label')} +${one.scrollWidth - one.clientWidth}`,
          ),
        small: shown
          .filter((one) => {
            if (!one.matches('button, select, summary, input, .dp-pill'))
              return false;
            // A tick box is pressed by its label's row.
            const box = (
              one.matches('[type=checkbox], [type=radio]')
                ? (one.closest('label') ?? one)
                : one
            ).getBoundingClientRect();
            return box.width > 1 && box.height > 1 && box.height < 43.5;
          })
          .map(say),
        tiny: [
          ...new Set(
            shown
              .filter(
                (one) =>
                  [...one.childNodes].some(
                    (node) => node.nodeType === 3 && node.textContent?.trim(),
                  ) && parseFloat(getComputedStyle(one).fontSize) < 13,
              )
              .map(say),
          ),
        ],
      };
    }, root);
    if (slides.tables) found.hidden = [];
    expect.soft(found, `${name} at ${width}`).toEqual({
      sideways: 0,
      cut: [],
      hidden: [],
      small: [],
      tiny: [],
    });
  }
}
