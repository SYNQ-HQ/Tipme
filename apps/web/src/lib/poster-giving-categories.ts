import { emphasis } from './poster-giving-settlement.ts';

// The poster Categories' decisions as pure functions (the Giving board's G16, 15 Dec 2026: L1 calm
// list under the Giving home's "Set up."). Relative imports only: node --test reads this file.
// Every word is today's (GIVING_COPY.setup.categories).

/** Today's lead, with the board's highlight (G16's say: "Givers choose one"). */
export const categoriesSay = (lead: string) =>
  emphasis(lead, 'Givers choose one');

/** The confirm step's slip: Archive is unsure, Delete is an error (board G16.4, G16.5). */
export const confirmTone = (kind: 'archive' | 'delete'): 'unsure' | 'error' =>
  kind === 'archive' ? 'unsure' : 'error';
