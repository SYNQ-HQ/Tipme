// The words of Home's one quiet suggestion, and when it waits (approved on the review board, 31 Dec
// 2026, batch 42), behind pro_suggestions. The API picks which one. Relative imports only: node --test
// reads this file.
import {
  STUDIO_STYLE_IDS,
  STUDIO_STYLES,
  type BusinessUsage,
  type HomeSuggestion,
  type StudioStyleId,
} from '@tipme/contracts';
import { BUSINESS_LIMITS } from '@tipme/domain';

/** Words, or an amount: `own` is this person's money, which hides with "Hide amounts"; `price` never does. */
export type SuggestionPart = string | { own: string } | { price: string };

export interface SuggestionWords {
  title: SuggestionPart[];
  body: SuggestionPart[];
  action: string;
  href: string;
}

const PRO = '/dashboard/pro';

/** Null when it needs Pro's price and there is none: a price is never made up. */
export function suggestionWords(
  suggestion: HomeSuggestion,
  priceMinor: string | null,
): SuggestionWords | null {
  if (suggestion.kind === 'first_code')
    return {
      title: [
        `You were tipped on ${suggestion.daysTipped} of the last ${suggestion.days} days`,
      ],
      body: [
        'Give a place its own code, and see what it brings. Your first one is free.',
      ],
      action: 'Make a code',
      href: '/dashboard/campaigns',
    };
  if (priceMinor === null) return null;
  const price = { price: priceMinor };
  switch (suggestion.kind) {
    case 'saving':
      return {
        title: [
          'On Pro you’d have kept ',
          { own: suggestion.savedMinor },
          ' more last month',
        ],
        body: [
          'That’s after paying ',
          price,
          ' for it. You got ',
          { own: suggestion.tipsMinor },
          ' in tips.',
        ],
        action: 'See Pro',
        href: PRO,
      };
    case 'more_codes':
      return {
        title: [
          `${suggestion.code} brought ${
            suggestion.tips === suggestion.of ? 'all' : suggestion.tips
          } of your last ${suggestion.of} tips`,
        ],
        body: [
          'Pro gives your other places their own codes too. ',
          price,
          ' a month.',
        ],
        action: 'See Pro',
        href: PRO,
      };
    case 'style':
      return {
        title: [
          `Still thinking about ${STUDIO_STYLES[suggestion.style].name}?`,
        ],
        body: [
          `You’ve tried it ${suggestion.times} times. It comes with Pro, `,
          price,
          ' a month.',
        ],
        action: 'See it on my page',
        href: `/dashboard/studio?style=${suggestion.style}`,
      };
  }
}

/** Never beside something that matters more: a notice, setting up, a check, a question, a page that is off. */
export const suggestionMayShow = (home: {
  notices: number;
  setup: boolean;
  needsCheck: boolean;
  /** The dashboard trial is asking them something. */
  asked: boolean;
  suspended: boolean;
  pageOffline: boolean;
}): boolean =>
  home.notices === 0 &&
  !home.setup &&
  !home.needsCheck &&
  !home.asked &&
  !home.suspended &&
  !home.pageOffline;

/** The Studio's `?style=`, from "See it on my page": a style there is, else null. */
export const styleFromQuery = (value: string | null): StudioStyleId | null =>
  STUDIO_STYLE_IDS.find((id) => id === value) ?? null;

/** An owner whose free team is full, where Business Pro is on sale; else null. */
export function teamFull(team: {
  /** The API says it may be suggested now. */
  open: boolean;
  owner: boolean;
  /** TipMe paused the business, or some of its team already can't take tips. */
  paused: boolean;
  usage: Pick<BusinessUsage, 'plan' | 'staff'> | undefined;
  canBuy: boolean;
  priceMinor: string | null;
}): { title: string; room: string; priceMinor: string } | null {
  const { usage, priceMinor } = team;
  if (!team.open || !team.owner || team.paused || !team.canBuy) return null;
  if (!usage || usage.plan !== 'free' || priceMinor === null) return null;
  if (usage.staff.used < usage.staff.limit) return null;
  const { staff, locations } = BUSINESS_LIMITS.pro;
  return {
    title: `All ${usage.staff.limit} of your staff spots are used`,
    room: `Business Pro has room for ${staff} staff and ${locations} places.`,
    priceMinor,
  };
}
