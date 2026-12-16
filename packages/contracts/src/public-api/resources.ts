import type { ApiKeyKind, ApiKeyMode } from './keys.js';
import type { DeveloperPlan } from './limits.js';
import type { PublicApiScope } from './scopes.js';

/**
 * Response shapes of the public API (spec "First public routes", "Conventions"): snake_case, money
 * as integer minor units in strings with an ISO currency, ids opaque and prefixed. Never an internal
 * UUID, email, phone or card detail.
 */

/** `GET /v1/me`: the key in use, its account and its limits. */
export interface PublicApiMe {
  object: 'me';
  mode: ApiKeyMode;
  key: {
    /** `key_…` */
    id: string;
    name: string;
    kind: ApiKeyKind;
    scopes: PublicApiScope[];
    last4: string;
  };
  account: {
    /** The account's own tip page, if it has one. */
    handle: string | null;
    plan: DeveloperPlan;
  };
  limits: {
    requests_per_minute: number;
    /** Null in test mode, which has a per-minute limit only. */
    requests_per_day: number | null;
  };
}

/** `GET /v1/pages/{handle}`: enough public data to draw a custom tip button. */
export interface PublicApiPage {
  object: 'page';
  handle: string;
  name: string;
  photo_url: string | null;
  /** The page on usetipme.xyz. */
  url: string;
  currency: 'NGN';
  /** Minor units. */
  preset_amounts: string[];
  minimum_amount: string;
  /** Whether the page can take a tip right now. */
  tipping_open: boolean;
}

export interface PublicApiData<T> {
  data: T;
}
