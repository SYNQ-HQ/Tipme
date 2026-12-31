import { createContext } from 'react';

// An Android tablet's own number pad has the width of the screen and stays under the box a page is in: nothing is
// drawn in its place (pad/keys.ios.tsx says why an iPad's is).

export interface KeyField {
  say: (key: string | null) => void;
  point: boolean;
}
export const KeysContext = createContext<
  ((field: KeyField | null) => void) | null
>(null);
/** Whether a field's keys are drawn on the page, so the phone's own must stay away: never. */
export const useKeys = (
  _said: (key: string | null) => void,
  _point = false,
): boolean => false;
export const Keys = (_: { field: KeyField }) => null;
