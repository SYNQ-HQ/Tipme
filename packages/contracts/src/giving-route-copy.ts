/*
 * Slice 2's home for Giving list values and words (Giving phase 2 foundation). Slice 2 adds its
 * values here and nowhere else, so the shared lists (`SERIOUS_ACTIONS`, `GIVING_AUDIT_ACTIONS`,
 * `GIVING_NOTIFICATION_KINDS`, `ISSUE_KINDS`) are never edited by two slices. No zod: this file is
 * re-exported from copy.ts, which client pages import on its own.
 *
 * Each record is typed against its list, so a value added without its words or permission fails
 * typecheck.
 */
import type { OpsPermission } from './ops-catalogue.js';

// SEAM(slice 2): add this slice's serious actions here, with their words and permissions below.
export const GIVING_ROUTE_SERIOUS_ACTIONS = ['giving_route.switch'] as const;
export const GIVING_ROUTE_SERIOUS_ACTION_WORDS = {
  'giving_route.switch':
    'Switch a Giving organisation between the direct route and You collect',
} as const satisfies Record<
  (typeof GIVING_ROUTE_SERIOUS_ACTIONS)[number],
  string
>;
export const GIVING_ROUTE_SERIOUS_ACTION_PERMISSIONS = {
  'giving_route.switch': 'giving.route',
} as const satisfies Record<
  (typeof GIVING_ROUTE_SERIOUS_ACTIONS)[number],
  OpsPermission
>;

// SEAM(slice 2): audit actions for an organisation's trail, with the words staff and admins read.
export const GIVING_ROUTE_AUDIT_ACTIONS = [
  'route.switched',
  'direct_account.started',
] as const;
export const GIVING_ROUTE_AUDIT_WORDS = {
  'route.switched': 'TipMe changed how gifts reach the organisation',
  'direct_account.started':
    'Started setting up the organisation’s account with our payment partner',
} as const satisfies Record<
  (typeof GIVING_ROUTE_AUDIT_ACTIONS)[number],
  string
>;

// SEAM(slice 2): notification kinds (these join the notifications table's kind check).
export const GIVING_ROUTE_NOTIFICATION_KINDS = [
  'giving_route_switched',
  'giving_direct_account_ready',
  'giving_direct_account_action_needed',
] as const;

// SEAM(slice 2): ops issue kinds (their severities live in the database package).
export const GIVING_ROUTE_ISSUE_KINDS = [] as const;
// SEAM(slice 2): the inbox label for each issue kind above. Web spreads this into
// ISSUE_KIND_LABELS; a kind without a label fails typecheck. Plain words only: no names, messages or numbers.
export const GIVING_ROUTE_ISSUE_LABELS = {} as const satisfies Record<
  (typeof GIVING_ROUTE_ISSUE_KINDS)[number],
  string
>;

// SEAM(slice 2): this slice's other words. Covered by giving-copy.test.mjs's ban.
export const GIVING_ROUTE_COPY = {
  dashboard: {
    title: 'How gifts reach you',
    line: {
      direct:
        'Gifts go into your organisation’s account with our payment partner.',
      collect: 'TipMe collects your gifts and pays them out to you.',
    },
    setByTipme: 'TipMe sets this. Contact TipMe if you think it should change.',
    account: {
      none: 'Set up your organisation’s account with our payment partner to start taking gifts.',
      settingUp: 'Your account with our payment partner isn’t finished yet.',
      needsAction:
        'Our payment partner needs more from you before gifts can be taken.',
      ready: 'Your account with our payment partner is ready.',
      unavailable: 'Setting up your own account isn’t open here yet.',
      ownerOnly: 'Your organisation’s owner sets this up.',
      setUp: 'Set up account',
      continue: 'Continue setting up',
      checkAgain: 'Check again',
    },
  },
  notices: {
    switchedTitle: (name: string, route: 'direct' | 'collect') =>
      route === 'direct'
        ? `${name} now receives gifts into its own account with our payment partner`
        : `${name} now receives gifts through TipMe`,
    switchedBody:
      'New gifts go this way from now. Gifts already started finish the way they began.',
    accountReadyTitle: (name: string) =>
      `${name}’s account with our payment partner is ready`,
    accountActionTitle: (name: string) =>
      `Our payment partner needs more from ${name}`,
    accountActionBody:
      'Open How gifts reach you on your Giving page to continue.',
  },
  errors: {
    routeUnavailable: 'Setting up your own account isn’t open here yet.',
  },
} as const;
