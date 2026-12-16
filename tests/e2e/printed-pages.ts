import type { Page } from '@playwright/test';

/**
 * The printed pages' sizes in whole points ("WxH"), from Chromium's PDF of the page at the paper
 * its CSS asks for (@page size), as Chrome's "Save as PDF" prints it. A size Chromium can't read
 * falls back to Letter (612x792), so a wrong page size shows here as Letter pages.
 */
export async function printedPages(page: Page): Promise<string[]> {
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

/** Paper sizes in points (1 mm = 72 / 25.4 pt), as printedPages() rounds them. */
export const PAPER = {
  /** 148 × 210 mm: a sign (globals.css @page business-sign). */
  A5: '420x595',
  /** 105 × 148 mm: a table tent (@page business-tent). */
  A6: '298x420',
  /** 85 × 55 mm: a staff badge (@page business-badge). */
  badge: '241x156',
} as const;
