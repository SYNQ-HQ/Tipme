// How far the 3D hero's canvas reaches past each side of its stage. The scene is framed for the
// stage (its camera never changes); the canvas is only made wider, by the same amount on both
// sides, so the objects draw at the same place and size but are no longer cut off at the stage's
// left or right edge when they swing out (a drag, or the pointer far across a wide window). It
// never reaches past the window, so the page gets no sideways scroll.

/** At most this share of the stage's width on each side (the objects' furthest swing is less). */
export const MAX_BLEED = 0.5;

/**
 * The bleed in CSS pixels for a stage at `left` that is `width` wide, in a window whose content
 * box is `viewport` wide (documentElement.clientWidth): the room to the nearer window edge,
 * capped at MAX_BLEED of the stage's width, never negative.
 */
export function heroBleed(
  left: number,
  width: number,
  viewport: number,
): number {
  const room = Math.min(left, viewport - (left + width));
  return Math.max(0, Math.floor(Math.min(room, width * MAX_BLEED)));
}
