/**
 * The marks' pure parts (design 2026-12-01-studio-check-spots; fix pass 1 of PR #362): which spot
 * is which, and where each mark's numbers go. Plain TypeScript, so its unit test runs in Node
 * (test/studio-check-spots.test.mjs).
 */
import type { PreviewSpot } from './preview-message';

/** What a spot is (its block, photo or area), whatever number the check gives it today. */
export const spotKey = (spot: PreviewSpot): string =>
  spot.area
    ? `area:${spot.area}`
    : `block:${spot.block ?? ''}${spot.image ? `/image:${spot.image}` : ''}`;

export const sameSpot = (a: PreviewSpot, b: PreviewSpot) =>
  spotKey(a) === spotKey(b);

export interface MarkRect {
  key: string;
  ns: number[];
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BadgePlace {
  /** From the mark's top left corner. */
  badgeX: number;
  badgeY: number;
  width: number;
  height: number;
}

/** A badge is 24 px high and at least 24 wide, 7 px either side of its digits (spot-marks.css). */
const badgeWidth = (n: number) => Math.max(24, 14 + 8.5 * String(n).length);
const GAP = 6;
/** Room kept around each badge: its 2 px white edge and a little air. */
const AIR = 4;

/**
 * Where each mark's numbers sit: over its top left corner (12 px out), kept on the page, and
 * never over another mark's numbers. Marks are placed in the order given (the editor's numbers,
 * lowest first), so a gallery block keeps its corner and the photo inside it that starts at the
 * same corner moves its number to the right (or below, at the page's edge). `k` is 1 ÷ the
 * frame's scale.
 */
export function placeBadges(
  marks: MarkRect[],
  page: { k: number; pageLeft: number; pageTop: number; pageRight: number },
): BadgePlace[] {
  const { k, pageLeft, pageTop, pageRight } = page;
  const placed: { left: number; top: number; right: number; bottom: number }[] =
    [];
  return marks.map((m) => {
    const width =
      (m.ns.reduce((sum, n) => sum + badgeWidth(n), 0) +
        GAP * (m.ns.length - 1)) *
      k;
    const height = 24 * k;
    const air = AIR * k;
    const homeX = Math.max(m.left - 12 * k, pageLeft + air);
    let x = homeX;
    let y = Math.max(m.top - 12 * k, pageTop + air);
    for (let tries = 0; tries < 64; tries += 1) {
      const hit = placed.find(
        (p) =>
          x < p.right + air &&
          p.left < x + width + air &&
          y < p.bottom + air &&
          p.top < y + height + air,
      );
      if (!hit) break;
      x = hit.right + air;
      if (x + width > pageRight - air) {
        x = homeX;
        y = hit.bottom + air;
      }
    }
    placed.push({ left: x, top: y, right: x + width, bottom: y + height });
    return { badgeX: x - m.left, badgeY: y - m.top, width, height };
  });
}
