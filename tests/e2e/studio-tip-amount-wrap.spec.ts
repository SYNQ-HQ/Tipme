import { expect, test, type Page } from '@playwright/test';
import { fitsViewport } from './helpers';
import { geometryProblems } from './studio-probes';

// 200% zoom on a 390 phone is a 195 px page (owner's visibility rule, 28 Nov). On the payment
// button the amount is the one thing a supporter must read right, so where it wraps it breaks only
// after a thousands separator or between words, never inside a digit group ("₦100,00" / "0 tip").
// Final review A, Minor 1, re-graded Important by the coordinator.

const ready = async (page: Page) => {
  await page.locator('[data-style]').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
};

/**
 * Every place the Tip's visible words move to a new line, as the two characters either side of
 * the break, read from each character's line box (a Range per character).
 */
const lineBreaks = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((button) => {
      const chars: { ch: string; top: number }[] = [];
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent ?? '';
        for (let i = 0; i < text.length; i += 1) {
          if (/\s/.test(text[i]!)) {
            chars.push({ ch: ' ', top: NaN });
            continue;
          }
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rect = range.getClientRects()[0];
          if (rect) chars.push({ ch: text[i]!, top: rect.top });
        }
      }
      const out: string[] = [];
      let last: { ch: string; top: number } | null = null;
      let gap = false;
      for (const c of chars) {
        if (c.ch === ' ') {
          gap = true;
          continue;
        }
        if (last && c.top > last.top + 2)
          out.push(`${last.ch}${gap ? ' ' : ''}|${c.ch}`);
        last = c;
        gap = false;
      }
      return out;
    });

for (const [style, name] of [
  ['creator', (a: string) => `Support my work Give, tip or appreciate ${a}`],
  ['professional', (a: string) => `Send a ${a} tip`],
] as const)
  test(`${style}'s Tip breaks an amount only after a thousands separator at a 195 px page`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 195, height: 422 });
    for (const mode of ['light', 'dark'] as const)
      for (const amount of ['9,999,999,999.99', '100,000']) {
        const at = `${mode} ${amount}`;
        await page.goto(`/dev/studio-lab?style=${style}&mode=${mode}`);
        await ready(page);
        const form = page.locator(`form[data-skin="${style}"]`);
        await form.locator('label', { hasText: 'Custom' }).click();
        // The largest amount the form takes (12 digits of kobo), and a six-digit one.
        await page.getByLabel(/^Other amount/).fill(amount);
        await page.getByLabel(/^Other amount/).blur();
        const selector = `form[data-skin="${style}"] .composer-action .composer-submit`;
        const tip = page.locator(selector);
        // The accessible name carries the whole amount.
        await expect(tip, at).toHaveAccessibleName(name(`₦${amount}`));
        const breaks = await lineBreaks(page, selector);
        // A break inside the amount comes only after a comma; nothing breaks between two figures,
        // or between ₦ and a figure.
        for (const b of breaks)
          expect(b, `${at}: ${breaks.join(' · ')}`).not.toMatch(
            /^[₦\d.]\|[\d.,]$|^[\d]\|[\d.]$/,
          );
        // Nothing is clipped or runs off.
        const clipped = await tip.evaluate((button) => {
          const box = button.getBoundingClientRect();
          const width = document.documentElement.clientWidth;
          return [button, ...button.querySelectorAll('*')]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.width > 0 &&
                (r.left < box.left - 0.5 ||
                  r.right > box.right + 0.5 ||
                  r.right > width + 0.5 ||
                  el.scrollWidth > el.clientWidth + 1)
              );
            })
            .map((el) => el.getAttribute('class') ?? el.tagName);
        });
        expect(clipped, at).toEqual([]);
        expect(await geometryProblems(page), at).toEqual([]);
        expect(await fitsViewport(page), at).toBe(true);
      }
  });
