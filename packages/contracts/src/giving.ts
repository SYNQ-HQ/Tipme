import { z } from 'zod';
import { cleanThanksLine } from './thanks.js';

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

// ---- Task 3: registering an organisation, its profile, logo and cover ----

export const GIVING_ORGANISATION_STATUSES = [
  'pending',
  'verified',
  'suspended',
] as const;
export type GivingOrganisationStatus =
  (typeof GIVING_ORGANISATION_STATUSES)[number];

const codePoints = (text: string) => Array.from(text).length;
// Invisible format and control characters out, spaces collapsed (Business's rule).
const plain = (max: number) =>
  z
    .string()
    .max(max * 8)
    .transform(cleanThanksLine)
    .refine((text) => text.length > 0 && codePoints(text) <= max, {
      message: `1 to ${max} characters.`,
    });
const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const phoneSchema = z
  .string()
  .trim()
  .max(32)
  .regex(/^\+?[\d\s\-()]{7,}$/);

/**
 * `/give/<slug>` (ruling G-R4, provisional): Business's charset, 3 to 40 long. Reserved words and
 * staff reservations are refused by the API (`GIVING_SLUG_RESERVED`); locked once verified.
 */
export const givingOrganisationSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, {
    message: 'Lower-case letters, numbers and hyphens inside.',
  });

/** A quick-pick amount in kobo: an integer string, never a float. The minimum is the API's. */
const quickPickSchema = z.string().regex(/^[1-9]\d{0,11}$/);

/** Signed in with a proven email (spec §6.2). Country is Nigeria; the logo is its own upload. */
export const givingRegistrationSchema = z
  .object({
    name: plain(80),
    slug: givingOrganisationSlugSchema,
    type: z.enum(GIVING_ORG_TYPES),
    contactName: plain(80),
    contactEmail: emailSchema,
    contactPhone: phoneSchema.optional(),
    description: plain(500).optional(),
  })
  .strict();
export type GivingRegistration = z.infer<typeof givingRegistrationSchema>;

export const givingOrganisationUpdateSchema = z
  .object({
    name: plain(80).optional(),
    slug: givingOrganisationSlugSchema.optional(),
    type: z.enum(GIVING_ORG_TYPES).optional(),
    contactName: plain(80).optional(),
    contactEmail: emailSchema.optional(),
    contactPhone: phoneSchema.nullable().optional(),
    description: plain(500).nullable().optional(),
    askName: z.boolean().optional(),
    otherAsksPurpose: z.boolean().optional(),
    quickPicksMinor: z
      .tuple([quickPickSchema, quickPickSchema, quickPickSchema])
      .optional(),
    weeklySummary: z.boolean().optional(),
  })
  .strict();
export type GivingOrganisationUpdate = z.infer<
  typeof givingOrganisationUpdateSchema
>;

/** The organisation as one of its admins sees it. */
export interface GivingOrganisationDetail {
  id: string;
  slug: string;
  name: string;
  type: GivingOrgType;
  status: GivingOrganisationStatus;
  verification: GivingVerificationState;
  plan: 'free' | 'pro';
  branchesOn: boolean;
  askName: boolean;
  otherAsksPurpose: boolean;
  weeklySummary: boolean;
  /** Kobo, as integer strings. */
  quickPicksMinor: string[];
  description: string | null;
  /**
   * The organisation's contact person, email and phone: profile data, so only roles that edit the
   * profile (owner, HQ admin) see it (spec §3). Null for branch admins, Finance and Viewers.
   */
  contact: { name: string; email: string; phone?: string } | null;
  /**
   * The public addresses (`/v1/giving-images/<id>/<kind>/<n>.webp`), which serve only once the
   * organisation is verified; the dashboard previews through `/v1/me/giving/organisations/<id>/<kind>`.
   */
  logoPath: string | null;
  coverPath: string | null;
  studioStyle: string;
  role: GivingRole;
  links: { page: string };
}

/** What the account menu needs to show the Giving entry: open, unsuspended seats only. */
export interface MyGivingRoles {
  organisations: {
    id: string;
    slug: string;
    name: string;
    role: GivingRole;
    /** The public logo address while verified and set; null otherwise (the menu shows the initial). */
    logoPath: string | null;
  }[];
}

// ---- Task 4: admins, roles and invitations (spec §3, §7) ----

/** Every role but the owner's: ownership is the founder's and is never invited. */
export const GIVING_INVITED_ROLES = [
  'hq_admin',
  'branch_admin',
  'finance',
  'viewer',
] as const satisfies readonly Exclude<GivingRole, 'owner'>[];

/**
 * Inviting someone to help run an organisation: by email (the code goes only to that address) or by
 * a one-time link shown once. A branch admin always names their branch; no other role does.
 */
export const givingInvitationRequestSchema = z
  .object({
    role: z.enum(GIVING_INVITED_ROLES),
    branchId: z.uuid().optional(),
    target: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('email'), email: emailSchema }).strict(),
      z.object({ kind: z.literal('link') }).strict(),
    ]),
  })
  .strict()
  .refine(
    (input) =>
      (input.role === 'branch_admin') === (input.branchId !== undefined),
    {
      message: 'A branch admin needs a branch; no other role takes one.',
      path: ['branchId'],
    },
  );
export type GivingInvitationRequest = z.infer<
  typeof givingInvitationRequestSchema
>;

/** The link is in this answer only (link invitations): just the code's hash is kept. */
export interface GivingInvitationCreated {
  invitationId: string;
  link: string | null;
}

export interface GivingInvitationAccepted {
  organisationId: string;
  role: GivingRole;
}

/** One of an organisation's open seats. Never a phone or an email: the name their page shows. */
export interface GivingAdminRow {
  adminId: string;
  role: GivingRole;
  branchId?: string;
  name: string;
  you: boolean;
  joinedAt: string;
}

export type GivingInvitationState =
  'open' | 'accepted' | 'declined' | 'revoked' | 'expired';

/** An invitation as its organisation's managers see it; the address is the one they typed. */
export interface GivingInvitationRow {
  id: string;
  role: Exclude<GivingRole, 'owner'>;
  branchId?: string;
  target: 'email' | 'link';
  email?: string;
  state: GivingInvitationState;
  expiresAt: string;
}
