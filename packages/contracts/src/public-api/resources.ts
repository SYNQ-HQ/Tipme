import { z } from 'zod';
import { API_KEY_KINDS, API_KEY_MODES } from './keys.js';
import { DEVELOPER_PLANS } from './limits.js';
import { PUBLIC_API_SCOPES } from './scopes.js';

/**
 * Response shapes of the public API (spec "First public routes", "Conventions"): snake_case, money
 * as integer minor units in strings with an ISO currency, ids opaque and prefixed. Never an internal
 * UUID, email, phone or card detail. Written as schemas so the public OpenAPI file documents them.
 */

const minor = z.string().regex(/^\d{1,12}$/);

/**
 * `GET /v1/me`: the key in use, its account and its limits. Called with an OAuth app's token (step
 * 8), `key` is null and `app` names the app, its grant and the grant's scopes; `account.id` is the
 * connected account's `acct_…` id.
 */
export const publicApiMeSchema = z.object({
  object: z.literal('me'),
  mode: z.enum(API_KEY_MODES),
  key: z
    .object({
      id: z.string().regex(/^key_[0-9A-Za-z]{24}$/),
      name: z.string(),
      kind: z.enum(API_KEY_KINDS),
      scopes: z.array(z.enum(PUBLIC_API_SCOPES)),
      last4: z.string().length(4),
    })
    .nullable(),
  app: z
    .object({
      id: z.string().regex(/^app_[0-9A-Za-z]{24}$/),
      name: z.string(),
      grant: z.string().regex(/^grant_[0-9A-Za-z]{24}$/),
      scopes: z.array(z.enum(PUBLIC_API_SCOPES)),
    })
    .optional(),
  account: z.object({
    /** The account's own tip page, if it has one. */
    handle: z.string().nullable(),
    plan: z.enum(DEVELOPER_PLANS),
    id: z
      .string()
      .regex(/^acct_[0-9A-Za-z]{24}$/)
      .optional(),
  }),
  limits: z.object({
    requests_per_minute: z.number().int(),
    /** Null in test mode, which has a per-minute limit only. */
    requests_per_day: z.number().int().nullable(),
  }),
});
export type PublicApiMe = z.infer<typeof publicApiMeSchema>;

/** `GET /v1/pages/{handle}`: enough public data to draw a custom tip button. */
export const publicApiPageSchema = z.object({
  object: z.literal('page'),
  handle: z.string(),
  name: z.string(),
  photo_url: z.url().nullable(),
  /** The page on usetipme.xyz. */
  url: z.url(),
  currency: z.literal('NGN'),
  preset_amounts: z.array(minor),
  minimum_amount: minor,
  /** Whether the page can take a tip right now. */
  tipping_open: z.boolean(),
});
export type PublicApiPage = z.infer<typeof publicApiPageSchema>;

export interface PublicApiData<T> {
  data: T;
}
