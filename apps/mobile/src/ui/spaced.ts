import { createContext, useContext } from 'react';

/** How much space the page itself leaves between its parts, so a group can add only what is missing. */
export const Spaced = createContext(0);
/** What to leave under something for `whole` to stand between it and the next. */
export const useSpaceTo = (whole: number) =>
  Math.max(0, whole - useContext(Spaced));
/** In a group, which leaves the space under itself: what is in it adds none. */
export const InGroup = createContext(false);
