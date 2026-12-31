import { z } from 'zod';
import {
  STUDIO_FREE_STYLES,
  STUDIO_STYLE_IDS,
  type StudioStyleId,
} from './studio-styles.js';

/*
 * One quiet suggestion at a time (approved 31 Dec 2026, board batch 42), behind `pro_suggestions`. The
 * server picks it, so the website and the app say the same thing.
 */

export type HomeSuggestion =
  /** A free code for a place: they have never made one. */
  | { kind: 'first_code'; daysTipped: number; days: number }
  /**
   * What Pro would have left them last month, after `priceMinor`, and what they were tipped. The app
   * sells at its store's price, so it works out the saving again from the two.
   */
  | { kind: 'saving'; savedMinor: string; tipsMinor: string }
  /** One code brings tips, and their plan has no room for another. */
  | { kind: 'more_codes'; code: string; tips: number; of: number }
  /** A Pro style they keep trying on their page. */
  | { kind: 'style'; style: StudioStyleId; times: number };

/** `GET /v1/me/suggestions`. */
export interface MySuggestions {
  home: HomeSuggestion | null;
  /** Pro's monthly price, for the card's words; null while it has none. */
  priceMinor: string | null;
  /** Whether a business owner with a full free team may be told so now. The page knows if it is full. */
  team: boolean;
}

/**
 * Where Pro would be bought: on the website (the default), in the phone app, or nowhere (the app while
 * its store doesn't sell it), and then none is suggested.
 */
export const suggestionsQuerySchema = z
  .object({ pro: z.enum(['web', 'phone', 'no']).optional() })
  .strict();
export type SuggestionsQuery = z.infer<typeof suggestionsQuerySchema>;

/** `POST /v1/me/suggestions/not-now`: hidden for a month. */
export const suggestionNotNowSchema = z
  .object({
    kind: z.enum(['first_code', 'saving', 'more_codes', 'style', 'team']),
  })
  .strict();
export type SuggestionNotNowRequest = z.infer<typeof suggestionNotNowSchema>;

const PRO_STYLES = STUDIO_STYLE_IDS.filter(
  (id) => !STUDIO_FREE_STYLES.includes(id),
);

/** `POST /v1/me/suggestions/style-tries`: a Free page's person looked at a Pro style on their page. */
export const styleTrySchema = z
  .object({
    style: z.enum(STUDIO_STYLE_IDS).refine((id) => PRO_STYLES.includes(id)),
  })
  .strict();
export type StyleTryRequest = z.infer<typeof styleTrySchema>;

/** On `GET /v1/me/pro`: whether Pro is worth it for this person, in real numbers and never a forecast. */
export interface ProWorth {
  /** What they were tipped in the last 30 days. */
  tips30Minor: string;
  /** Last month, when Pro would have saved more than it costs; null otherwise. */
  lastMonth: { savedMinor: string; tipsMinor: string } | null;
}
