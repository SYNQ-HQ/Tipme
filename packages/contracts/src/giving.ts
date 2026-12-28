import { z } from 'zod';
import {
  STUDIO_CURATED_ACCENT_IDS,
  STUDIO_STYLE_IDS,
  type StudioAccentId,
  type StudioStyleId,
} from './studio-styles.js';
import {
  tipPaymentRequestSchema,
  type TipPaymentOpened,
  type TipPaymentRequest,
  type TipPaymentView,
} from './checkout.js';
import type { ProPurchase } from './pro.js';
import { GIVING_SETTLEMENT_REPORT_KINDS } from './giving-settlement-copy.js';
import { cleanThanksLine } from './thanks.js';
import {
  GIVING_ROUTE_AUDIT_ACTIONS,
  GIVING_ROUTE_NOTIFICATION_KINDS,
} from './giving-route-copy.js';
import {
  GIVING_SETTLEMENT_AUDIT_ACTIONS,
  GIVING_SETTLEMENT_NOTIFICATION_KINDS,
} from './giving-settlement-copy.js';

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
  // Giving phase 2: each slice adds its actions in its own file, never in this list.
  ...GIVING_ROUTE_AUDIT_ACTIONS,
  ...GIVING_SETTLEMENT_AUDIT_ACTIONS,
] as const;
export type GivingAuditAction = (typeof GIVING_AUDIT_ACTIONS)[number];

/** Every Giving notice kind (the notifications table's kind check reads this). */
export const GIVING_NOTIFICATION_KINDS = [
  'giving_verified',
  'giving_more_needed',
  ...GIVING_ROUTE_NOTIFICATION_KINDS,
  ...GIVING_SETTLEMENT_NOTIFICATION_KINDS,
] as const;
export type GivingNotificationKind = (typeof GIVING_NOTIFICATION_KINDS)[number];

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
  /** The stored accent (Task 10); null is the style's own default. */
  studioAccent: string | null;
  role: GivingRole;
  links: { page: string };
}

/**
 * `PATCH /v1/me/giving/organisations/:id/look` (Task 10, spec §9a, ruling G-R11): one of the
 * curated Page Studio styles and accents, never a colour. Free stores Classic with its own purple
 * only; any other style or an accent is GIVING_PRO_REQUIRED. No photo accent: a giving page has no
 * person's photo to take one from.
 */
export const givingLookUpdateSchema = z
  .object({
    style: z.enum(STUDIO_STYLE_IDS),
    // Today's eight: the poster Studio's page colours are for tip pages only.
    accent: z.enum(STUDIO_CURATED_ACCENT_IDS).nullable(),
  })
  .strict();
export type GivingLookUpdate = z.infer<typeof givingLookUpdateSchema>;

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
  /** Whether the owner allowed this HQ admin to withdraw (spec §8); always false for other roles. */
  mayWithdraw: boolean;
  /**
   * Suspended by a Giving Pro lapse (Task 14): no access until a renewal, and no Free seat held.
   * The owner can remove it to bring someone else in.
   */
  paused?: true;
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

// ---- Task 5: verification and staff review (spec §6.2, §6.7, §9a) ----

/** What a verification document is (`giving_documents.kind`). */
export const GIVING_DOCUMENT_KINDS = [
  'registration_certificate',
  'proof_of_authority',
  'other',
] as const;
export type GivingDocumentKind = (typeof GIVING_DOCUMENT_KINDS)[number];

/** A document is a PDF or a photo of one, as uploaded: never re-encoded, so staff see what was sent. */
export const GIVING_DOCUMENT_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
] as const;
export type GivingDocumentType = (typeof GIVING_DOCUMENT_TYPES)[number];
export const GIVING_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
/** Documents on one submission, at most: room for a few re-sends, not a file store. */
export const GIVING_DOCUMENTS_PER_VERIFICATION = 10;

/** The first bytes each document type starts with. */
const DOCUMENT_SIGNATURES: Record<GivingDocumentType, readonly number[]> = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/jpeg': [0xff, 0xd8, 0xff],
};

/**
 * Whether the bytes start as the type says: a PDF, a PNG or a JPEG. Shared by the API (on upload)
 * and the browser (before it shows a preview), so it takes a plain `Uint8Array`, never a Node `Buffer`.
 */
export function documentBytesMatch(
  type: GivingDocumentType,
  bytes: Uint8Array,
): boolean {
  return DOCUMENT_SIGNATURES[type].every((byte, i) => bytes[i] === byte);
}

/**
 * The details an owner sends with the documents (§6.2's default list for option B: the registered
 * name, a contact person, and the registration number and proof of authority). A PUT replaces them
 * all; a field left out is cleared. Submitting needs the registered name and the contact person.
 */
export const givingVerificationInputSchema = z
  .object({
    registeredName: plain(120).optional(),
    registrationNumber: plain(40).optional(),
    contactPerson: plain(80).optional(),
    authorityNote: plain(500).optional(),
  })
  .strict();
export type GivingVerificationInput = z.infer<
  typeof givingVerificationInputSchema
>;

/** `POST .../verification/documents?kind=`: the body is the file itself. */
export const givingDocumentUploadQuerySchema = z
  .object({ kind: z.enum(GIVING_DOCUMENT_KINDS) })
  .strict();

export interface GivingVerificationDocument {
  id: string;
  kind: GivingDocumentKind;
  contentType: GivingDocumentType;
  sizeBytes: number;
  uploadedAt: string;
}

/** The organisation's verification as its owner, and TipMe staff, see it. */
export interface GivingVerificationView {
  state: GivingVerificationState;
  registeredName: string | null;
  registrationNumber: string | null;
  contactPerson: string | null;
  authorityNote: string | null;
  /** What TipMe asked for when it needed more; null until then. */
  staffNote: string | null;
  submittedAt: string | null;
  documents: GivingVerificationDocument[];
  /** The documents the settings in force ask for, and those still missing from this submission. */
  requiredDocuments: GivingDocumentKind[];
  missing: GivingDocumentKind[];
}

export const opsGivingQueueQuerySchema = z
  .object({
    state: z.enum(['submitted', 'more_needed']).optional(),
    /** The `verificationId` of the last row already shown. */
    cursor: z.uuid().optional(),
  })
  .strict();
export type OpsGivingQueueQuery = z.infer<typeof opsGivingQueueQuerySchema>;

/** How many queue rows one page holds; a full page means there may be more (Task 16's paging). */
export const OPS_GIVING_QUEUE_PAGE = 100;

/** One organisation waiting on staff (or on itself, `more_needed`). Oldest submission first. */
export interface OpsGivingQueueRow {
  organisationId: string;
  verificationId: string;
  slug: string;
  name: string;
  type: GivingOrgType;
  state: 'submitted' | 'more_needed';
  submittedAt: string | null;
  /** Masked (access-control rule 6), as `listOpsBusinesses` does. */
  contactEmailMasked: string;
  documents: number;
}

/** One organisation as staff see it: contacts masked; the verification as sent. */
export interface OpsGivingOrganisationDetail {
  /** How its gifts' money reaches it: through TipMe's account (collect) or its own (direct). */
  route: 'direct' | 'collect';
  /** Whether this copy takes gifts for it now, and if not, why (staff only). */
  takingGifts: boolean;
  notTakingReason:
    | 'not_verified'
    | 'collect_off'
    | 'route_unavailable'
    | 'owner_closed'
    | 'account_not_ready'
    | null;
  id: string;
  slug: string;
  name: string;
  type: GivingOrgType;
  status: GivingOrganisationStatus;
  plan: 'free' | 'pro';
  createdAt: string;
  verifiedAt?: string;
  suspendedReason?: string;
  contactEmailMasked: string;
  contactPhoneLast4?: string;
  branches: {
    id: string;
    slug: string;
    name: string;
    city: string;
    closed: boolean;
  }[];
  /** Open seats; a masked email or a phone's last 4 digits, never more. */
  admins: { adminId: string; role: GivingRole; userHint: string }[];
  /**
   * The submission as sent, without the contact person and the authority note: those are a
   * person's details, behind the `private.view` reveal (ruling G-R28, as `revealBusinessContact`).
   * The registered name and number are the organisation's own facts and stay.
   */
  verification:
    | (Omit<GivingVerificationView, 'contactPerson' | 'authorityNote'> & {
        id: string;
      })
    | null;
}

/** The full contacts, from the reveal: `private.view`, a fresh code and a reason, audited. */
export interface OpsGivingContact {
  contactName: string;
  contactEmail: string;
  contactPhone?: string;
  /** The submission's, as sent; null before one is saved. */
  contactPerson: string | null;
  authorityNote: string | null;
}

/** Asking an organisation for more: the note is what it reads; the reason is the audit's. */
export const opsGivingRequestMoreSchema = z
  .object({
    reason: z.string().trim().min(10).max(500),
    note: z.string().trim().min(1).max(500),
  })
  .strict();
export type OpsGivingRequestMore = z.infer<typeof opsGivingRequestMoreSchema>;

// ---- Task 6: categories (spec §6.3, §6.4, §7.1) ----

/**
 * A category's address part, `/give/<organisation>/<slug>`: 1 to 30 long, the database's charset.
 * One namespace with branches. Locked once the organisation is verified (ruling G-R9).
 */
export const givingCategorySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/, {
    message: '1 to 30 lower-case letters, numbers and hyphens inside.',
  });

/** A branch id makes the category branch-only (Pro, branches on); without it, it shows everywhere. */
export const givingCategoryInputSchema = z
  .object({
    name: plain(40),
    slug: givingCategorySlugSchema,
    icon: z.enum(GIVING_ICONS),
    branchId: z.uuid().optional(),
  })
  .strict();
export type GivingCategoryInput = z.infer<typeof givingCategoryInputSchema>;

/** Name, icon and hiding always change; the slug only before verification. Archiving is its own act. */
export const givingCategoryUpdateSchema = z
  .object({
    name: plain(40).optional(),
    slug: givingCategorySlugSchema.optional(),
    icon: z.enum(GIVING_ICONS).optional(),
    hidden: z.boolean().optional(),
  })
  .strict()
  .refine(
    (patch) => Object.values(patch).some((value) => value !== undefined),
    {
      message: 'Change at least one thing.',
    },
  );
export type GivingCategoryUpdate = z.infer<typeof givingCategoryUpdateSchema>;

/** The categories in their new order; the ones named swap among the places they hold. */
export const givingCategoryReorderSchema = z
  .object({ ids: z.array(z.uuid()).min(1).max(200) })
  .strict()
  .refine((body) => new Set(body.ids).size === body.ids.length, {
    message: 'Each category once.',
    path: ['ids'],
  });
export type GivingCategoryReorder = z.infer<typeof givingCategoryReorderSchema>;

/** One category as the organisation's admins see it, hidden and archived ones included. */
export interface GivingCategoryRow {
  id: string;
  slug: string;
  name: string;
  icon: GivingIcon;
  position: number;
  hidden: boolean;
  /** Archived by an admin or by a Pro lapse; either way givers no longer see it. */
  archived: boolean;
  /** Set for a branch-only category. */
  branchId?: string;
}

export const givingCategoryListQuerySchema = z
  .object({ branchId: z.uuid().optional() })
  .strict();
export type GivingCategoryListQuery = z.infer<
  typeof givingCategoryListQuerySchema
>;

// ---- Task 7: branches (Pro; spec §6.4, §7.1) ----

/** A branch's address part shares the category charset and the organisation's one namespace. */
export const givingBranchInputSchema = z
  .object({
    name: plain(60),
    slug: givingCategorySlugSchema,
    city: plain(60),
  })
  .strict();
export type GivingBranchInput = z.infer<typeof givingBranchInputSchema>;

/** Name and city always change; the slug only before verification. Closing is its own act. */
export const givingBranchUpdateSchema = z
  .object({
    name: plain(60).optional(),
    slug: givingCategorySlugSchema.optional(),
    city: plain(60).optional(),
  })
  .strict()
  .refine(
    (patch) => Object.values(patch).some((value) => value !== undefined),
    {
      message: 'Change at least one thing.',
    },
  );
export type GivingBranchUpdate = z.infer<typeof givingBranchUpdateSchema>;

/** Branches on or off. Off keeps every branch and branch admin. */
export const givingBranchesSwitchSchema = z
  .object({ on: z.boolean() })
  .strict();
export type GivingBranchesSwitch = z.infer<typeof givingBranchesSwitchSchema>;

/** One branch as the organisation's admins see it, closed ones included. */
export interface GivingBranchRow {
  id: string;
  slug: string;
  name: string;
  city: string;
  closed: boolean;
}

/** A category as a giver sees it: nothing about gifts, admins or visibility. */
export interface PublicGivingCategory {
  slug: string;
  name: string;
  icon: GivingIcon;
}

/**
 * `GET /v1/give/:org[/:a[/:b]]` (Task 8, spec §6.1, §6.3). No contact, admin or gift data. A path
 * that no longer resolves answers the organisation's page, with `canonicalPath` naming what was kept.
 */
export interface PublicGivingPage {
  organisation: {
    slug: string;
    name: string;
    /** Public image addresses; null until TipMe has verified the organisation (ruling G-R14). */
    logoPath: string | null;
    coverPath: string | null;
    /** Verified and in good standing: a suspended organisation reads false (no badge). */
    verified: boolean;
    /** Verified, this copy can collect gifts, and the route's account is ready (§5). */
    takingGifts: boolean;
    /**
     * Present while the live payments hold is on (spec 2026-12-14): takingGifts is false for every
     * organisation, and the page says paying opens soon, never that this organisation isn't taking
     * gifts. An older API never sends it.
     */
    paymentsHeld?: true;
    /** Its gifts are paid on TipMe's own page (`own_checkout_gifts`), so the form says so. */
    ownPage?: true;
    look: { style: StudioStyleId; accent: StudioAccentId | null };
  };
  branch: { slug: string; name: string; city: string } | null;
  /** The picker's branches; null when there is no picker (no branches in force, or one is chosen). */
  branches: { slug: string; name: string; city: string }[] | null;
  category: PublicGivingCategory | null;
  categories: PublicGivingCategory[];
  askName: boolean;
  asksPurpose: boolean;
  /** Kobo, as integer strings. */
  quickPicksMinor: string[];
  minMinor: string;
  maxMinor: string | null;
  /** `/give/<org>[/<a>[/<b>]]` as resolved. */
  canonicalPath: string;
}

/** Where a gift stands. Only `successful` is a gift TipMe has read back from the payment (§8). */
export type GiftReceiptStatus =
  'pending' | 'successful' | 'failed' | 'refunded';

/**
 * `GET /v1/gifts/:giftId/receipt` (Task 12, spec §6.1 "Receipts"), read with the gift's status token.
 * Nothing about the giver: no name, email, note or purpose (§8). `logoPath` follows the public page's
 * rule (null until TipMe has verified the organisation, G-R14).
 */
export interface GiftReceipt {
  /** The whole reference: a giver quotes it, and the token already proves it is theirs. */
  reference: string;
  organisation: { name: string; slug: string; logoPath: string | null };
  /** The branch's name, when the gift was made at one. */
  branch: string | null;
  /** The category's name, as it is now. */
  category: string;
  /** Kobo, an integer string. The currency is always NGN. */
  amountMinor: string;
  /** When the gift was made, an ISO time. */
  createdAt: string;
  status: GiftReceiptStatus;
  /** `GIVING_COPY.paidVia(organisation name)`. */
  paidVia: string;
}

// ---- Task 11: the organisation's dashboard (spec §6.5, §8) ----

/** Where a gift stands, as the organisation's admins filter it. */
export const GIFT_STATUSES = [
  'pending',
  'successful',
  'failed',
  'refunded',
] as const;
export type GiftStatus = (typeof GIFT_STATUSES)[number];

const lagosDay = z.iso.date();

/**
 * A period of Lagos days, both ends included. Longer than `GIVING_FREE_RANGE_DAYS` on Free is
 * `GIVING_PRO_REQUIRED` (G7); the operation checks it, since it knows the plan.
 */
export const givingPeriodQuerySchema = z
  .object({
    from: lagosDay,
    to: lagosDay,
    branchId: z.uuid().optional(),
  })
  .strict();
export type GivingPeriodQuery = z.infer<typeof givingPeriodQuerySchema>;

/**
 * Giving Pro's reports (Task 15, spec §6.5), each as PDF or Excel. The settlement report (slice 3b)
 * is for the owner, HQ admins and Finance only.
 */
export const GIVING_REPORT_KINDS = [
  'summary',
  'category',
  'branch',
  ...GIVING_SETTLEMENT_REPORT_KINDS,
] as const;
export type GivingReportKind = (typeof GIVING_REPORT_KINDS)[number];
export const GIVING_REPORT_FORMATS = ['pdf', 'xlsx'] as const;
export type GivingReportFormat = (typeof GIVING_REPORT_FORMATS)[number];

/** Transactions' search and filters. `q` is (part of) a reference; `cursor` is the last row's id. */
export const giftListQuerySchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(20)
      .transform((text) => text || undefined)
      .optional(),
    categoryId: z.uuid().optional(),
    branchId: z.uuid().optional(),
    status: z.enum(GIFT_STATUSES).optional(),
    from: lagosDay.optional(),
    to: lagosDay.optional(),
    cursor: z.uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();
export type GiftListQuery = z.infer<typeof giftListQuerySchema>;

export const givingAuditQuerySchema = z
  .object({ cursor: z.uuid().optional() })
  .strict();

/** Kobo, as integer strings, with how many gifts made them. */
export interface GiftTally {
  count: number;
  totalMinor: string;
}

/** One gift in a list. `giver` is the name the giver chose to give, or "Guest". Never a contact. */
export interface GiftRow {
  id: string;
  reference: string;
  createdAt: string;
  category: string;
  /** The branch's name, when the gift was made at one. */
  branch: string | null;
  amountMinor: string;
  status: GiftStatus;
  giver: 'Guest' | (string & {});
}

/**
 * `GET .../overview`: successful gifts only, in the period. Paid out is read apart
 * (`GET .../settlement/paid-out`) and never mixes with these totals (§6.5, §11).
 */
export interface GivingOverview {
  totalMinor: string;
  count: number;
  /** Whole kobo, rounded down; "0" with no gifts. */
  averageMinor: string;
  /** Every Lagos day of the period, oldest first, zero days included. */
  trend: { day: string; totalMinor: string }[];
  byCategory: {
    categoryId: string;
    name: string;
    totalMinor: string;
    count: number;
  }[];
  /** HQ's view of branches in force; null on Free, with branches off, or for one branch. */
  byBranch:
    | { branchId: string; name: string; totalMinor: string; count: number }[]
    | null;
  bySource: { qr: GiftTally; link: GiftTally };
  /** How people paid: Pro analytics; null on Free. */
  byMethod: { card: GiftTally; bank_transfer: GiftTally } | null;
  recent: GiftRow[];
}

/**
 * `GET .../gifts/:giftId`. `contact` is the giver's email only when they ticked "Share my contact
 * with {Organisation}" and this role may export; otherwise null. The Paid out step comes with the
 * settlement part (`GiftDetailWithSettlement`). The refund action: TODO(slice 4).
 */
export interface GiftDetail extends GiftRow {
  method: 'card' | 'bank_transfer' | null;
  source: 'qr' | 'link';
  note: string | null;
  purposeNote: string | null;
  contact: string | null;
  /**
   * Whether this role sees shared contacts at all (it may `export`, as for the CSV). False for a
   * Viewer: the page leaves the contact out rather than say none was shared.
   */
  contactVisible: boolean;
  timeline: { received: string; verified: string | null };
}

/** One row of the organisation's own audit log: ids only, never the values changed. */
export interface GivingAuditRow {
  id: string;
  action: GivingAuditAction;
  at: string;
  /** The admin's name; null for TipMe staff or the system. */
  actor: string | null;
  you: boolean;
  subjectId: string | null;
}

export interface GivingPage<T> {
  rows: T[];
  next: string | null;
}

// ---- Giving Pro (Task 13, spec §7) ----

/**
 * `GET /v1/me/giving/organisations/:id/pro`, for the owner only: the plan, the price (null while
 * staff haven't set one, so it isn't for sale, O3), the month covering now and its grace, and an
 * open purchase to continue. Times are ISO strings; money is kobo as integer strings.
 */
export interface GivingPro {
  plan: 'free' | 'pro';
  priceMinor: string | null;
  period: {
    startsAt: string;
    endsAt: string;
    graceEndsAt: string;
    status: 'ACTIVE' | 'GRACE';
  } | null;
  next: { startsAt: string; endsAt: string } | null;
  openPurchase: ProPurchase | null;
  lapsedAt: string | null;
  /**
   * Whether this copy sells it: only through the pretend provider, never the real partner or its
   * sandbox, while Giving is pretend money only (ruling G-R40).
   */
  billingOn: boolean;
}

/**
 * `GET /v1/me/giving/organisations/:id/pro/keep` (Task 14, spec §7.1), owner only: what stays when
 * Giving Pro's grace ends. Up to `limit` (6) organisation categories and one HQ admin stay; every
 * other admin, Finance, Viewer and branch admin loses access until a renewal, and branch-only
 * categories are archived. Without a choice, the categories with the most gifts in the last 90
 * days and the longest-serving HQ admin stay (§10).
 */
export interface GivingLapseKeep {
  limit: number;
  categories: {
    id: string;
    name: string;
    icon: GivingIcon;
    position: number;
    giftsLast90Days: number;
  }[];
  admins: { adminId: string; name: string; joinedAt: string }[];
  chosen: boolean;
  /** Whether the saved choice names categories; without, the default applies at the lapse. */
  categoriesChosen: boolean;
  keep: { categoryIds: string[]; adminId: string | null };
  paused: { categories: number; admins: number };
}

/**
 * `POST /v1/me/giving/organisations/:id/pro/keep`: the owner's choice. Up to 6 organisation-wide
 * categories (an empty list means the default) and one open HQ admin, or null for the
 * longest-serving. Anything else is VALIDATION_FAILED (ruling G-R13).
 */
export const givingLapseKeepRequestSchema = z
  .object({
    // GIVING_FREE_CATEGORY_LIMIT (domain); setLapseKeep checks the constant itself too.
    categoryIds: z.array(z.uuid()).max(6),
    adminId: z.uuid().nullable(),
  })
  .strict();
export type GivingLapseKeepRequest = z.infer<
  typeof givingLapseKeepRequestSchema
>;

/**
 * `POST /v1/me/giving/organisations/:id/pro/purchases` (with an `Idempotency-Key`): the price the
 * owner saw, to refuse a changed one. Card only: the partner's checkout takes card or bank
 * transfer; never gifts or a TipMe balance (§9a). TODO(giving-auto-renew): no auto-renew (G-R23).
 */
export const givingProPurchaseRequestSchema = z
  .object({
    expectedAmountMinor: z.string().regex(/^[1-9][0-9]{0,11}$/),
    method: z.literal('card'),
  })
  .strict();
export type GivingProPurchaseRequest = z.infer<
  typeof givingProPurchaseRequestSchema
>;

// ---- Task 16: the staff (ops) screens (spec §6.7) ----

/** `GET /v1/ops/giving/organisations`: newest first. `q` matches the name or slug only. */
export const opsGivingListQuerySchema = z
  .object({
    status: z.enum(GIVING_ORGANISATION_STATUSES).optional(),
    q: z.string().trim().min(2).max(80).optional(),
  })
  .strict();
export type OpsGivingListQuery = z.infer<typeof opsGivingListQuerySchema>;

/** One organisation in the staff list: contacts masked, as `OpsBusinessRow`. */
export interface OpsGivingOrganisationRow {
  id: string;
  slug: string;
  name: string;
  type: GivingOrgType;
  status: GivingOrganisationStatus;
  plan: 'free' | 'pro';
  createdAt: string;
  /** Masked (access-control rule 6). */
  contactEmailMasked: string;
  branches: number;
  /** Where its verification stands; `not_started` before anything was saved. */
  verification: GivingVerificationState;
  /** When the open submission was sent; null if none is waiting. */
  submittedAt: string | null;
}

/** `GET /v1/ops/giving/overview`: organisations by status, and submissions waiting on staff. */
export interface OpsGivingOverview {
  pending: number;
  verified: number;
  suspended: number;
  /** Submissions sent and waiting on staff (`submitted`). */
  waiting: number;
}

/** A gift's reference, `TMG-XXXX-XXXX` in Crockford base32 (no I, L, O, U); any case on input. */
export const GIFT_REFERENCE_PATTERN =
  /^TMG-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

/** `GET /v1/ops/giving/gifts?reference=`: the whole reference, as the giver's receipt shows it. */
export const opsGiftLookupQuerySchema = z
  .object({
    reference: z.string().trim().toUpperCase().regex(GIFT_REFERENCE_PATTERN),
  })
  .strict();
export type OpsGiftLookupQuery = z.infer<typeof opsGiftLookupQuerySchema>;

/**
 * One gift as staff look it up (§8): never the giver's name, email or note. `emailHint` is the
 * masked receipt address stored with the gift (null once deleted, or when none was given).
 */
export interface OpsGiftRow {
  reference: string;
  organisation: { id: string; slug: string; name: string };
  branch: string | null;
  category: string;
  /** Kobo, an integer string. */
  amountMinor: string;
  currency: 'NGN';
  status: GiftStatus;
  method: 'card' | 'bank_transfer' | null;
  createdAt: string;
  /** When TipMe read the payment back; null until then. */
  verifiedAt: string | null;
  emailHint: string | null;
  /** The route the gift was made on (never the organisation's route now). */
  route: 'direct' | 'collect';
  /** The fee taken from the organisation, kobo; null for a gift with no price snapshot. */
  feeMinor: string | null;
  /** What the organisation gets, kobo; null for a gift with no price snapshot. */
  organisationMinor: string | null;
  /** Whether the gift's money is booked in TipMe's ledger (a `gift_payment` transaction exists). */
  booked: boolean;
}

/**
 * `GET /v1/ops/giving/settings` (`fees.manage`, no fresh code: days, amounts, reasons and staff
 * ids). TODO(O1): the documents an organisation sends join these once O1 decides how verification
 * happens (ruling G-R41).
 */
export interface OpsGivingSettings {
  current: {
    graceDays: number;
    /** Kobo; null: no largest gift. */
    maxGiftMinor: string | null;
    /** Null while the coded defaults apply. */
    effectiveFrom: string | null;
  };
  history: {
    id: string;
    graceDays: number;
    maxGiftMinor: string | null;
    effectiveFrom: string;
    setBy: string | null;
    reason: string;
  }[];
  /** The platform minimum gift, kobo: the largest gift can't be below it. */
  minGiftMinor: string;
  graceDaysMin: number;
  graceDaysMax: number;
}

/** `POST /v1/ops/giving/settings`: in force at once, with a reason (`fees.manage`, a fresh code). */
export const opsGivingSettingsChangeSchema = z
  .object({
    reason: z.string().trim().min(10).max(500),
    graceDays: z.number().int().min(1).max(60),
    maxGiftMinor: z
      .string()
      .regex(/^[1-9][0-9]{0,11}$/)
      .nullable(),
  })
  .strict();
export type OpsGivingSettingsChange = z.infer<
  typeof opsGivingSettingsChangeSchema
>;

// ---- Task 18: starting a gift (spec §6.1 step 5, §8, §9a) ----

/**
 * The longest each thing a giver types may be, in characters, as the database's checks hold them
 * (`giving_gifts_words`). One list for the give form's fields and the API's checks.
 */
export const GIFT_FIELD_LIMITS = {
  name: 60,
  email: 254,
  note: 140,
  purposeNote: 80,
} as const;

/** The category whose purpose question an organisation can turn on (spec §6.3, "Other"). */
export const GIVING_OTHER_CATEGORY_SLUG = 'other';

/**
 * Whether a gift may carry a purpose: only to "Other", with the organisation's purpose question on.
 * The give form shows the field by this rule and the API refuses a purpose by the same one.
 */
export const purposeAsked = (input: {
  asksPurpose: boolean;
  categorySlug: string | null;
}): boolean =>
  input.asksPurpose && input.categorySlug === GIVING_OTHER_CATEGORY_SLUG;

/**
 * `POST /v1/gifts` (Task 18): a guest's gift, no session. Everything the giver typed is optional; an
 * empty field is left out, never sent empty. The name is refused unless the organisation asks for it,
 * and the purpose unless `purposeAsked` (the API checks both against the organisation). Sharing is the
 * email: ticking it with none is refused. The amount is kobo as an integer string; the server checks
 * it against the platform minimum and the staff maximum. The same `idempotencyKey` is the same gift.
 * `totalMinor` is the total the summary showed the giver (Task 19, as Ruling R6's `feePaidBy`): when
 * the server prices the gift otherwise (a fee waiver started or ended since) it is refused
 * `GIVING_TOTAL_CHANGED`, so nobody pays a total they did not see. Until O2 gives the giver a fee it
 * is always the amount.
 */
export const giftStartSchema = z
  .object({
    organisation: givingOrganisationSlugSchema,
    branch: givingCategorySlugSchema.optional(),
    category: givingCategorySlugSchema,
    amountMinor: z.string().regex(/^\d{1,12}$/),
    totalMinor: z.string().regex(/^\d{1,12}$/),
    name: plain(GIFT_FIELD_LIMITS.name).optional(),
    email: emailSchema.optional(),
    shareContact: z.boolean(),
    note: plain(GIFT_FIELD_LIMITS.note).optional(),
    purposeNote: plain(GIFT_FIELD_LIMITS.purposeNote).optional(),
    source: z.enum(['qr', 'link']),
    idempotencyKey: z.uuid(),
  })
  .strict()
  .refine((gift) => !gift.shareContact || gift.email !== undefined, {
    path: ['email'],
    message: 'Sharing your contact needs an email.',
  });
export type GiftStart = z.infer<typeof giftStartSchema>;

/**
 * The gift started: where to pay, and the receipt's token (kept in the giver's tab, never in a URL a
 * server logs). The same answer for the same `idempotencyKey`.
 */
export interface GiftStarted {
  giftId: string;
  receiptToken: string;
  checkoutUrl: string;
}

// ---- Paying a gift on TipMe's own page (owner, 28 Dec 2026), /give/pay/<gift> ----

/** `POST /v1/gifts/:giftId/payment`: what is asked and answered is as for a tip's payment. */
export const giftPaymentRequestSchema = tipPaymentRequestSchema;
export type GiftPaymentRequest = TipPaymentRequest;
export type GiftPaymentOpened = TipPaymentOpened;

/**
 * `GET /v1/gifts/:giftId/payment`: what the page shows before it opens anything, read with the gift's
 * receipt token. No secret, and nothing about the giver, their email included.
 */
export interface GiftPaymentView {
  status: GiftReceiptStatus;
  organisation: GiftReceipt['organisation'];
  /** The branch's name, when the gift was made at one. */
  branch: string | null;
  /** The category's name, as it is now. */
  category: string;
  currency: string;
  /** The gift, which is all the giver pays. */
  amountMinor: string;
  /** The ways to pay this amount, in order. */
  methods: TipPaymentView['methods'];
  /** The API's clock, so the page's time left is right on a phone whose clock is not. */
  now: string;
  payment: TipPaymentView['payment'];
  /** As a tip's: the partner's browser script, or null for the partner's own page. */
  scriptUrl: string | null;
}
