import { emphasis } from './poster-giving-settlement.ts';

// The poster Look's decisions as pure functions (the Giving board's G20, 15 Dec 2026: a quiet L2
// tool on the base scene under "Set up.", the live preview in a phone frame). Relative imports
// only: node --test reads this file. The styles, accents, plan lock and preview are today's
// (useGivingLook, LookPreview).

/** Today's lead with the board's highlight. */
export const lookSay = (lead: string) =>
  emphasis(lead, 'Giving Pro unlocks the others');

/** On Free every style but Classic is Giving Pro's, as today's section locks it. */
export const styleLocked = (pro: boolean, style: string): boolean =>
  !pro && style !== 'classic';
