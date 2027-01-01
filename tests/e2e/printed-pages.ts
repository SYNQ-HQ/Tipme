import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The printed pages' sizes in whole points ("WxH"), from Chromium's PDF of the page at the paper
 * its CSS asks for (@page size), as Chrome's "Save as PDF" prints it. A size Chromium can't read
 * falls back to Letter (612x792), so a wrong page size shows here as Letter pages.
 */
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

/**
 * The page prints on exactly these sheets. Only Chromium can hand a test its PDF, so the WebKit run
 * leaves this one question to the Chromium run and still checks the rest of the test.
 */
export async function expectPrinted(page: Page, sheets: string[], name = '') {
  if (page.context().browser()?.browserType().name() !== 'chromium') return;
  expect(await printedPages(page), name).toEqual(sheets);
}

/** Paper sizes in points (1 mm = 72 / 25.4 pt), as expectPrinted() rounds them. */
export const PAPER = {
  /** 148 × 210 mm: a sign (globals.css @page business-sign). */
  A5: '420x595',
  /** 105 × 148 mm: a table tent (@page business-tent). */
  A6: '298x420',
  /** 210 × 297 mm: a folding card, or six stickers (@page business-a4). */
  A4: '595x842',
  /** 85 × 55 mm: a staff badge (@page business-badge). */
  badge: '241x156',
  /** 90 × 55 mm: My QR's Business card (@page business). */
  card: '255x156',
  /** 80 × 80 mm: My QR's Round sticker (@page sticker). */
  sticker: '227x227',
} as const;

/**
 * Each sheet's gap to the left and right edge of the paper, in whole CSS pixels, under print media.
 * A sheet printed edge to edge is [0, 0]; one inside the page's side padding is not.
 */
export async function sideGaps(sheets: Locator): Promise<[number, number][]> {
  const page = sheets.page();
  await page.emulateMedia({ media: 'print' });
  const gaps = await sheets.evaluateAll((all) =>
    all.map((sheet): [number, number] => {
      const box = sheet.getBoundingClientRect();
      const paper = document.documentElement.clientWidth;
      return [Math.round(box.left), Math.round(paper - box.right)];
    }),
  );
  await page.emulateMedia({ media: null });
  return gaps;
}
