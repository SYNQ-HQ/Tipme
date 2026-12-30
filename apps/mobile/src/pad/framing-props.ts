import type { ReactNode } from 'react';
import type { Place, Places } from './places';

/** Whose places these are: at the foot of the sidebar. */
export interface Who {
  name: string;
  small: string;
  mark: ReactNode;
}
/** What a sidebar says, and what it does. */
export interface Side {
  places: Places;
  /** The place that is open; null in the account. */
  at: Place | null;
  who: Who;
  needsFix: ReadonlySet<string>;
  onPlace: (place: Place) => void;
  onAccount: () => void;
}
/** What is drawn around the pages of a set of places: pad/framing.ios.tsx on an iPad, framing.tsx on Android. */
export interface FramingProps extends Side {
  /** The first page of someone's place is what is open. */
  first: boolean;
  /** These are the person's own places: what happened is behind a bell on Home. */
  bell: boolean;
  /** The address that is open. */
  path: string;
  children: ReactNode;
}
/** Whether a place has something that needs a look, itself or a page it leads to. */
export const fixes = (needsFix: ReadonlySet<string>, place: Place): boolean =>
  needsFix.has(place.href) ||
  (place.href === '/dashboard' && needsFix.has('/dashboard/withdraw'));
