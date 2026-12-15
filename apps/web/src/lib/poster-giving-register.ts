import { emphasis } from './poster-giving-settlement.ts';

// The poster Register an organisation's decisions as pure functions (the Giving board's G8, 15 Dec
// 2026: L1 calm form on the base scene, light and dark). Relative imports only: node --test reads
// this file. Every word is today's (GIVING_COPY.setup.register).

/** The register page itself. Next keeps a hidden earlier route mounted (cacheComponents). */
export const isGivingRegisterPath = (pathname: string): boolean =>
  pathname === '/dashboard/giving/register' ||
  pathname === '/dashboard/giving/register/';

/** Today's lead, with the board's highlight (G8's say: "TipMe has verified it"). */
export const registerSay = (lead: string) =>
  emphasis(lead, 'TipMe has verified it');
