// What Pro includes, as /pro lists it (the ProPage board, approved 11 Nov 2026). One list for every
// screen that names Pro's features, so their names can't drift apart: /pro draws all of it, and the
// poster Settings' Pro tile shows the items marked `onPlanTile` (owner, 13 Dec 2026). Relative
// imports (and workspace packages) only: node --test reads this file.

import { STUDIO_FREE_STYLES, STUDIO_STYLE_IDS } from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';

export type ProFeature = {
  name: string;
  detail: string;
  /** Not shipped to everyone on Pro yet: /pro says "Coming". */
  coming?: true;
  /** One of the four bullets on the Plan tile (poster Settings), in this list's order. */
  onPlanTile?: true;
};

export type ProFeatureGroup = {
  title: string;
  line: string;
  items: ProFeature[];
};

// Only what is built is listed. An item still being built may be listed with `coming`, and loses it
// when it ships to everyone on Pro.
/** /pro's groups; `minTip` is the caller's read of the minimum tip (CURRENT_FEE_POLICY). */
export function proFeatureGroups(minTip: string): ProFeatureGroup[] {
  return [
    {
      title: 'Personalise',
      line: 'Make your page and QR unmistakably yours.',
      items: [
        {
          name: 'Every animated cover, in any colour',
          onPlanTile: true,
          detail: 'Choose Slow loop or Plays once.',
        },
        {
          // Owner, 13 Dec 2026: Page Studio itself is free; Pro opens every style in it (#462).
          name: 'Every Page Studio style',
          detail: `All ${STUDIO_STYLE_IDS.length} page styles. Free has ${STUDIO_FREE_STYLES.length}.`,
        },
        {
          name: 'QR studio',
          onPlanTile: true,
          detail:
            '30 Pro QR designs, and print formats like a counter card, poster or sticker.',
        },
        {
          name: 'Up to 8 links, one featured',
          detail:
            'In your order, with more sites such as your website, Telegram and LinkedIn.',
        },
        {
          name: 'Three username changes',
          detail: 'Your old username keeps leading to your page.',
        },
        {
          name: 'Your own tip amounts',
          onPlanTile: true,
          detail: `1 to 4 amounts, your minimum (from ${minTip}) and the one your page starts on.`,
        },
        {
          name: 'Your thank-you',
          detail:
            'Card styles and your signature, and no TipMe invitation at the foot of your page.',
        },
      ],
    },
    {
      title: 'Understand',
      line: 'See how your appreciation is growing.',
      items: [
        {
          name: 'Earnings analytics',
          onPlanTile: true,
          detail: 'Week, month and year, your average tip, your best day.',
        },
        {
          name: 'Monthly recap',
          detail:
            'Your month in one card, ready to share. The naira total is off unless you switch it on.',
        },
        {
          name: 'Repeat supporters',
          detail:
            'How many people tipped you more than once. Only those who chose to be recognised, never who they are.',
        },
      ],
    },
    {
      title: 'Grow',
      line: 'Find out what brings tips.',
      items: [
        {
          name: 'Campaign links',
          detail:
            'A named link for each place you share, like “New single” or “Saturday gig”, with its own QR code.',
        },
        {
          name: 'Results per link',
          detail:
            'Visits, tips and total for each link. Counts only, never who.',
        },
      ],
    },
    {
      title: 'Support',
      line: 'Help first.',
      items: [
        {
          name: 'Priority support',
          detail: 'Your requests are answered first.',
        },
      ],
    },
  ];
}

/** The same list with the minimum tip given in minor units (kobo), written as /pro writes it. */
export function proFeatureGroupsFor(
  minTipMinor: number | bigint,
): ProFeatureGroup[] {
  return proFeatureGroups(formatNaira(minTipMinor));
}
