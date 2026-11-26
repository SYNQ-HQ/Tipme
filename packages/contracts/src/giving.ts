/**
 * TipMe Giving's shared tuples (plan 2026-11-26-tipme-giving-phase1, ruling G-R6). Contracts can't
 * import `@tipme/domain`, so the string lists schema checks and DTOs need live here, and domain keeps
 * its own copies (as `SHARE_OPTIONS_BPS` is kept). The API package's giving-contract-agree test fails
 * if the two drift. Later tasks extend this file rather than create it.
 */

export const GIVING_ORG_TYPES = [
  'church',
  'mosque',
  'other_religious',
  'ngo_charity',
  'other',
] as const;
export type GivingOrgType = (typeof GIVING_ORG_TYPES)[number];

export const GIVING_ROLES = [
  'owner',
  'hq_admin',
  'branch_admin',
  'finance',
  'viewer',
] as const;
export type GivingRole = (typeof GIVING_ROLES)[number];

/** Category icons (spec §10 left the exact set to the builder). Names, not artwork. */
export const GIVING_ICONS = [
  'coins',
  'gift',
  'sparkles',
  'building',
  'heart',
  'dots',
  'book',
  'users',
  'home',
  'sun',
  'star',
  'leaf',
] as const;
export type GivingIcon = (typeof GIVING_ICONS)[number];

/**
 * Every change an organisation's audit trail records (`giving_audit_events.action`). `category.delete`
 * is the one the spec's list lacked: deleting a category with no gifts needs an action (G-R6).
 */
export const GIVING_AUDIT_ACTIONS = [
  'category.add',
  'category.change',
  'category.archive',
  'category.delete',
  'branch.add',
  'branch.change',
  'branch.close',
  'branches.on',
  'branches.off',
  'admin.invite',
  'admin.join',
  'admin.remove',
  'profile.change',
  'verification.submit',
  'verification.decided',
  'plan.change',
  'export.csv',
  'export.report',
  'look.change',
  'settings.change',
] as const;
export type GivingAuditAction = (typeof GIVING_AUDIT_ACTIONS)[number];

/**
 * Where an organisation's verification stands, as its own admins see it: `not_started` before any
 * submission row exists, then the row's states (spec §6.2).
 */
// Suspension is NOT a verification state: ops suspend/restore (a later task) change the
// organisation's status, so don't add it here.
export const GIVING_VERIFICATION_STATES = [
  'not_started',
  'draft',
  'submitted',
  'more_needed',
  'approved',
] as const;
export type GivingVerificationState =
  (typeof GIVING_VERIFICATION_STATES)[number];
