import { createContext } from 'react';

/** Around a page that stands in the place of another with no address of its own: how it is left. */
export const Leaves = createContext<(() => void) | null>(null);
