import { expect, test, type Page } from '@playwright/test';
import { STUDIO_STYLE_IDS } from '../../packages/contracts/src/studio-styles';
import { geometryProblems } from './studio-probes';

// The layout probe itself (Creator plan Task 5, from Task 4's finding): Professional's card rules
// once reached its text blocks, which then lay over the photos and were one word wide, and the
// probe passed. It now reports blocks that overlap, text drawn over other text, and a text block
// set one word to a line in a column narrower than its words need.

const sheet = (body: string, css = '') => `<!doctype html>
<html><head><meta name="viewport" content="width=device-width">
<style>
  body { margin: 0; font: 16px/1.5 sans-serif; }
  .studio { padding: 16px; }
  ${css}
</style></head>
<body><div class="studio">${body}</div></body></html>`;

const BIO = 'Fades, line-ups and good conversation every single day.';

const at = async (page: Page, width: number, html: string) => {
  await page.setViewportSize({ width, height: 800 });
  await page.setContent(html);
};

test('the probe passes a page whose blocks stack and whose text wraps across the column', async ({
  page,
}) => {
  for (const width of [320, 1440]) {
    await at(
      page,
      width,
      sheet(
        `<h1 class="studio-name">Ɗanlami Ƙwairanga Ɓello</h1>
         <section class="studio-block" data-kind="text"><p>${BIO} ${BIO}</p></section>
         <section class="studio-block" data-kind="quote"><blockquote>${BIO}</blockquote></section>
         <div style="width:288px"><div class="studio-blocks">
           <section class="studio-block" data-kind="events"><span>Ọlápéjú Adébáyọ̀ WWWWWWWWWWWWWWW</span></section>
         </div></div>
         <div style="width:1000px;max-width:100%"><div class="studio-blocks">
           <figure class="studio-block" data-kind="photo" style="width:440px;max-width:100%;margin:0"><figcaption style="overflow-wrap:anywhere">W S WWWWWWWWWWWWWWWWWWWWWWWWWWWW</figcaption></figure>
         </div></div>
         <div class="studio-blocks">
           <section class="studio-block" data-kind="services"><span style="display:inline-block;width:98px">W W WWWW</span></section>
         </div>
         <div style="width:1000px;max-width:100%"><div class="studio-blocks">
           <section class="studio-block" data-kind="text" style="width:300px;max-width:100%"><p>${'W'.repeat(17)} a ${'W'.repeat(17)} b ${'W'.repeat(17)}</p></section>
         </div></div>`,
        // A display name set tight, one huge word to a line: the words fill the column, so it is
        // not a one-word column, and its lines' glyph boxes touching is not text over text. Nor is
        // a long word filling its section's column (fast-check seed 1899664508, an event note), or a
        // long word wrapping in a box under half its room (seed -602735424, a photo caption), or a
        // service's short detail in its narrow cell (a services sub, Task 5 run 30 Nov), or a text
        // block's long words two to a line in a 300 px box under half its room (the 200 px rule).
        '.studio-name { font-size: 48px; line-height: 0.9; margin: 0; }',
      ),
    );
    expect(await geometryProblems(page), `${width}`).toEqual([]);
  }
});

test('the probe reports two blocks that overlap', async ({ page }) => {
  await at(
    page,
    390,
    sheet(
      `<section class="studio-block" data-kind="photo"><div style="height:200px;background:#ccc"></div></section>
       <section class="studio-block" data-kind="text" style="margin-top:-120px"><p>${BIO}</p></section>`,
    ),
  );
  const problems = await geometryProblems(page);
  expect(problems).toContainEqual(
    expect.stringMatching(
      /^section\.studio-block\[photo\] overlaps section\.studio-block\[text\]/,
    ),
  );
});

test('the probe reports text drawn over other text', async ({ page }) => {
  await at(
    page,
    390,
    sheet(
      `<p class="studio-role">Singer, Lagos and Abuja</p>
       <p class="studio-bio" style="margin-top:-30px">${BIO}</p>`,
    ),
  );
  expect(await geometryProblems(page)).toContainEqual(
    expect.stringMatching(
      /^text “Singer, Lagos.*” overlaps text “Fades, line-ups/,
    ),
  );
});

test('the probe reports a text block one word wide', async ({ page }) => {
  await at(
    page,
    1440,
    sheet(
      `<div style="display:grid;grid-template-columns:min-content 1fr">
         <section class="studio-block" data-kind="text"><p>${BIO}</p></section>
         <div></div>
       </div>`,
    ),
  );
  expect(await geometryProblems(page)).toContainEqual(
    expect.stringMatching(/^p is one word wide \(8 words on \d+ lines/),
  );
});

// Every style: the same two faults put into its own lab page are reported, so the probe that the
// style tests run sees them there.
for (const style of STUDIO_STYLE_IDS) {
  const root = style === 'classic' ? '.profile-page' : '.studio';
  test(`the probe sees overlapping blocks and a one-word column on ${style}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/dev/studio-lab?style=${style}`);
    await page.locator('[data-style]').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    expect(await geometryProblems(page, root), 'as drawn').toEqual([]);
    // The quote block moved onto the block before it.
    await page.evaluate(() => {
      const blocks = [...document.querySelectorAll('.studio-block')];
      const quote = blocks.find((b) => b.getAttribute('data-kind') === 'quote');
      const before = quote && blocks[blocks.indexOf(quote) - 1];
      if (!quote || !before) throw new Error('no quote after a block');
      // Both ways: Horizon sets a section's heading beside its blocks, at the same height.
      const [from, to] = [
        quote.getBoundingClientRect(),
        before.getBoundingClientRect(),
      ];
      (quote as HTMLElement).style.transform =
        `translate(${to.left - from.left + 8}px, ${to.top - from.top + 8}px)`;
    });
    expect(await geometryProblems(page, root), 'overlap').toContainEqual(
      expect.stringMatching(/ overlaps div\.studio-block\[quote\]/),
    );
    // The text block squeezed to its widest word.
    await page.evaluate(() => {
      for (const b of document.querySelectorAll<HTMLElement>('.studio-block'))
        b.style.transform = '';
      // The paragraph, not a heading: a heading's two words are no column.
      const text = [
        ...document.querySelectorAll<HTMLElement>(
          '.studio-block[data-kind="text"]',
        ),
      ].find((b) => (b.textContent ?? '').split(/\s+/).length > 5);
      if (!text) throw new Error('no paragraph block');
      text.style.width = 'min-content';
    });
    expect(await geometryProblems(page, root), 'one word wide').toContainEqual(
      expect.stringMatching(/ is one word wide /),
    );
  });
}
