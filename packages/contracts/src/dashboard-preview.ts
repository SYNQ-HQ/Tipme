import { z } from 'zod';
import type { MyDashboardTrial } from './dashboard-trial.js';
import type { TrialCard } from './dashboard-trial-feedback.js';
import { opsReasonSchema } from './ops.js';

/*
 * Preview emails for the new dashboard (owner, 13 Dec 2026): "a couple of emails that will have
 * access to the new UI while it's being built". Staff keep the list on the dashboard_poster switch;
 * a signed-in person whose verified account email is on it may flip between the new dashboard and
 * today's while the switch is off. With the switch on everyone sees the new one, as before.
 *
 * The web server can't read the API's session cookie (it lives on the API's own address), so the
 * API hands a listed person a signed ticket; the web keeps it in its own cookie and sends it back to
 * the API on each dashboard page load, which answers from the list and the choice as they are then.
 * /health/release is unchanged and never carries the list.
 */

/** The web's own cookie holding the ticket, set only while a listed person uses the new dashboard. */
export const DASHBOARD_PREVIEW_COOKIE = 'tipme_dashboard_preview';
/** The header the web server sends the ticket in (never a URL, where access logs would keep it). */
export const DASHBOARD_PREVIEW_HEADER = 'x-tipme-dashboard-preview';

/** `GET`/`PUT /v1/me/dashboard-preview`: what this person sees, and whether they may choose. */
export interface MyDashboardPreview {
  /** On the preview list while the switch is off: the "Try the new dashboard" toggle shows. */
  canChoose: boolean;
  /** Their choice (the new dashboard unless they turned it off). Only meaningful with canChoose. */
  useNew: boolean;
  /** Whether this person sees the new dashboard: the switch on, or canChoose and useNew. */
  on: boolean;
  /** For the web's cookie while canChoose and useNew; null otherwise (the cookie is then cleared). */
  ticket: string | null;
  /**
   * The redesigned dashboard's trial (dashboard-trial.ts), on the one read every dashboard load
   * already makes. Only for someone in its `new` group while dashboard_redesign is off. Everyone else,
   * the `old` group included, gets no such field, so nothing tells them a trial exists.
   */
  trial?: MyDashboardTrial;
  /**
   * The trial's question card due on Home (dashboard-trial-feedback.ts), for either group while
   * dashboard_redesign is off. Absent when none is due, and for everyone outside the trial.
   */
  feedback?: TrialCard;
}

/** `PUT /v1/me/dashboard-preview`: a listed person's choice. */
export const myDashboardPreviewSetSchema = z
  .object({ useNew: z.boolean() })
  .strict();
export type MyDashboardPreviewSetRequest = z.infer<
  typeof myDashboardPreviewSetSchema
>;

/** `GET /v1/dashboard-preview` (the web server, with the ticket in its header). */
export interface DashboardPreviewCheck {
  /** The ticket's person is on the list and chose the new dashboard. Anything else is false. */
  on: boolean;
}

/** One preview email on the admin screen. Masked, as Ops shows every contact. */
export interface OpsDashboardPreviewEmail {
  id: string;
  /** `t•••@example.com`: enough to recognise, never the whole address. */
  email: string;
  addedBy: string;
  addedAt: string;
  reason: string;
}

/** `POST /v1/ops/switches/dashboard-preview/emails`: add one, with a reason. */
export const opsDashboardPreviewAddSchema = opsReasonSchema
  .extend({ email: z.string().trim().min(3).max(254) })
  .strict();
export type OpsDashboardPreviewAddRequest = z.infer<
  typeof opsDashboardPreviewAddSchema
>;

/** `POST /v1/ops/switches/dashboard-preview/emails/{id}/remove`: with a reason. */
export const opsDashboardPreviewRemoveSchema = opsReasonSchema;
export type OpsDashboardPreviewRemoveRequest = z.infer<
  typeof opsDashboardPreviewRemoveSchema
>;
