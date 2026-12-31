import { createContext, useContext } from 'react';
import { Platform } from 'react-native';

/** How much space the page itself leaves between its parts, so a group can add only what is missing. */
export const Spaced = createContext(0);
/** What to leave under something for `whole` to stand between it and the next. */
export const useSpaceTo = (whole: number) =>
  Math.max(0, whole - useContext(Spaced));
/** Under a card with a group after it: Google's groups stand 24 apart; on an iPhone the page's own space is enough. */
export const useUnderCard = () =>
  useSpaceTo(Platform.OS === 'android' ? 24 : 0);
/** In a group, which leaves the space under itself: what is in it adds none. */
export const InGroup = createContext(false);
