/*
 * The Professional pill rule's arithmetic (templates design 2026-11-28 §8.1): "label · amount"
 * shows only when it fits the 320 px pill on one line, decided by arithmetic so the server and
 * the client agree and the page reads no layout. The one piece of the templates the public tip
 * form ships (ruling T4-c): no imports and no words. The server hands the form the chosen
 * wording as a `TipWords` (`tipWords` in studio-templates.ts); the form recomputes the fit as the
 * amount changes. Exported on its own as `@tipme/contracts/tip-pill`; the barrel re-exports it.
 *
 * The glyph widths are MEASURED (Studio Inter 600 17px, tabular-nums, letter-spacing -0.01em,
 * ruling P-9); verify with node scripts/measure-template-copy.mjs --check (tolerance 0.5 px).
 */

/** A template's Tip wording as the tip form needs it (serialisable: server to client). */
export interface TipWords {
  /** The label alone: Creator's line 1, and the pill when the amount doesn't fit. */
  line: string;
  /** The pill with an amount reads `${before}${amount}${after}` ("Tip the artist · ", ""). */
  before: string;
  after: string;
  /** The px the words beside the amount take in the pill (§8.1). */
  frame: number;
}

/** One glyph each of the amount: the naira sign, a tabular digit, a comma or a point. */
export const AMOUNT_GLYPH = { naira: 12.78, digit: 10.83, mark: 4.4 } as const;

/**
 * The pill's text width at 320 px, less 4 px for platform differences (ruling P-10, plan T12),
 * read from the built professional.css in Chromium at a 320 px page:
 *   264 pill - 2 x 20 padding - 2 x 1 border - 18 heart - 8 gap = 196 text, less 4 = 192.
 * tests/e2e/studio-templates.spec.ts ("PILL_TEXT_MAX is the 320 px pill's text width less 4")
 * re-reads it from the page; the spec's 190/186 came from the boards, before the pill was built.
 */
export const PILL_TEXT_MAX = 192;

/**
 * The width of a formatted amount ("₦2,000"): the figures are tabular, so only the characters count.
 * A dollar sign is as wide as a figure.
 */
export function amountWidth(formatted: string): number {
  let width = 0;
  for (const ch of formatted)
    width +=
      ch === '₦'
        ? AMOUNT_GLYPH.naira
        : ch === ',' || ch === '.'
          ? AMOUNT_GLYPH.mark
          : AMOUNT_GLYPH.digit;
  return width;
}

/** §8.1: whether words taking `frame` px fit beside the amount in Professional's pill. */
export function pillFits(frame: number, formatted: string): boolean {
  return frame + amountWidth(formatted) <= PILL_TEXT_MAX;
}
