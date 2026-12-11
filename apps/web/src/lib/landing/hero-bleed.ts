// How far the 3D hero's canvas reaches past each side of its stage. The scene is framed for the
// stage (its camera never changes its framing); the canvas is only made wider, so the objects draw
// at the same place and size but are no longer cut off at the stage's left or right edge when they
// swing out (a drag, or the pointer far across a wide window). Each side takes its own room: next
// to the copy column there is much more room on one side than the other. It never reaches past the
// window, so the page gets no sideways scroll.

/** At most this share of the stage's width on each side (the objects' furthest swing is less). */
export const MAX_BLEED = 0.5;

export interface Bleed {
  left: number;
  right: number;
}

/**
 * The bleed in CSS pixels on each side of a stage at `left` that is `width` wide, in a window whose
 * content box is `viewport` wide (documentElement.clientWidth): each side's room to its window
 * edge, capped at MAX_BLEED of the stage's width, never negative.
 */
export function heroBleed(
  left: number,
  width: number,
  viewport: number,
): Bleed {
  const side = (room: number) =>
    Math.max(0, Math.floor(Math.min(room, width * MAX_BLEED)));
  return { left: side(left), right: side(viewport - (left + width)) };
}
