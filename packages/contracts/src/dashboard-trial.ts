import { z } from 'zod';
import { opsReasonSchema } from './ops.js';

/*
 * The side-by-side trial of the redesigned dashboard (25 Dec 2026). Staff put a verified account
 * email in one of two groups on the dashboard_redesign switch. `new`: signed-in dashboard pages draw
 * the redesign while that switch is off, and the person can go back to the old one and return. `old`:
 * today's dashboard; the record is kept so both groups can be asked the same questions later. With
 * the switch on everyone sees the redesign and the choice is gone.
 *
 * It works as the poster's preview emails do (dashboard-preview.ts: a sealed ticket in the website's
 * own cookie, checked with the API on each load), but with its own list, choice, key and cookie. The
 * poster's cookie is read by public pages; this one never is.
 */

export const DASHBOARD_TRIAL_GROUPS = ['new', 'old'] as const;
export type DashboardTrialGroup = (typeof DASHBOARD_TRIAL_GROUPS)[number];

/** The website's own cookie holding the ticket, sent only on /dashboard addresses. */
export const DASHBOARD_TRIAL_COOKIE = 'tipme_dashboard_trial';
/** The header the web server sends the ticket in (never a URL, where access logs would keep it). */
export const DASHBOARD_TRIAL_HEADER = 'x-tipme-dashboard-trial';

/** `trial` on `GET /v1/me/dashboard-preview`: the choice of someone in the `new` group. */
export interface MyDashboardTrial {
  /** The redesigned dashboard, unless they went back to the old one. */
  useNew: boolean;
  /** For the web's cookie while useNew; null otherwise (the cookie is then cleared). */
  ticket: string | null;
}

/** `PUT /v1/me/dashboard-trial`: their choice. Anyone else gets 404. */
export const myDashboardTrialSetSchema = z
  .object({ useNew: z.boolean() })
  .strict();
export type MyDashboardTrialSetRequest = z.infer<
  typeof myDashboardTrialSetSchema
>;

/** `GET /v1/dashboard-trial` (the web server, with the ticket in its header). */
export interface DashboardTrialCheck {
  /** The ticket's person is in the `new` group and uses the new one. Anything else is false. */
  on: boolean;
}

/** One person on the admin screen. Masked, as Ops shows every contact. */
export interface OpsDashboardTrialPerson {
  id: string;
  /** `t•••@example.com`: enough to recognise, never the whole address. */
  email: string;
  /** Whether a verified account signs in with it. */
  account: boolean;
  /** That account's page name, to tell two masked addresses apart; null without a page. */
  handle: string | null;
  group: DashboardTrialGroup;
  /** New group only: the dashboard they are choosing now. Null for the old group, or with no account. */
  useNew: boolean | null;
  /** Who put them in this group, and when (a move is a new entry). */
  addedBy: string;
  addedAt: string;
  reason: string;
}

/** `POST /v1/ops/switches/dashboard-trial/people`: add one to a group, with a reason. */
export const opsDashboardTrialAddSchema = opsReasonSchema
  .extend({
    email: z.string().trim().min(3).max(254),
    group: z.enum(DASHBOARD_TRIAL_GROUPS),
  })
  .strict();
export type OpsDashboardTrialAddRequest = z.infer<
  typeof opsDashboardTrialAddSchema
>;

/**
 * `POST /v1/ops/switches/dashboard-trial/people/{id}/move`: the group to move to, with a reason. Named
 * rather than "the other one", so a second press can't send them back.
 */
export const opsDashboardTrialMoveSchema = opsReasonSchema
  .extend({ group: z.enum(DASHBOARD_TRIAL_GROUPS) })
  .strict();
export type OpsDashboardTrialMoveRequest = z.infer<
  typeof opsDashboardTrialMoveSchema
>;

/** `POST /v1/ops/switches/dashboard-trial/people/{id}/remove`: with a reason. */
export const opsDashboardTrialRemoveSchema = opsReasonSchema;
export type OpsDashboardTrialRemoveRequest = z.infer<
  typeof opsDashboardTrialRemoveSchema
>;
