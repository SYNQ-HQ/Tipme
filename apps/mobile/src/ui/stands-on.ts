import { createContext } from 'react';

/**
 * What a page's parts stand on, on Android: a sheet over the page, a pane beside a list, or a task's box on a
 * tablet. Null: the page's own ground, which a task that fills a phone has too.
 */
export const StandsOn = createContext<'sheet' | 'pane' | 'box' | null>(null);
