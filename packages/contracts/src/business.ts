import { z } from 'zod';
import { opsReasonSchema } from './ops.js';
import type { PublicProfile } from './profiles.js';
import { cleanThanksLine, hasLink } from './thanks.js';
import type { BusinessColour, PublicLook, WeekHours } from './business-look.js';
import type {
  BusinessNameState,
  OpsBusinessNameChange,
} from './business-name.js';
import { hasContactDetails } from './text-rules.js';

/**
 * TipMe for businesses (plan `docs/superpowers/plans/2026-11-06-business.md`, PR B0): every shape
 * the business lanes share. Release 1 moves no money: a tip made at a business still credits the
 * person tipped, and carries only a label of where it was made.
 */

/** One-tap positive tags only, no ratings (owner item O3, the default list). */
export const BUSINESS_NOTE_TAGS = [
  { id: 'friendly', label: 'Friendly' },
  { id: 'fast', label: 'Fast' },
  { id: 'extra_mile', label: 'Went the extra mile' },
  { id: 'great_advice', label: 'Great advice' },
  { id: 'made_my_day', label: 'Made my day' },
] as const;
export type BusinessNoteTag = (typeof BUSINESS_NOTE_TAGS)[number]['id'];
const TAG_IDS = BUSINESS_NOTE_TAGS.map((tag) => tag.id) as [
  BusinessNoteTag,
  ...BusinessNoteTag[],
];
/** Code points, as Postgres char_length counts them. */
export const BUSINESS_NOTE_LIMIT = 280;
export const BUSINESS_NOTE_MAX_TAGS = 5;
/** Spec goal 6: a group smaller than this is never shown to a business as a number. */
export const MIN_GROUP = 3;

export const BUSINESS_STATUSES = ['pending', 'verified', 'suspended'] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];
export const MANAGER_ROLES = ['owner', 'location_manager'] as const;
export type ManagerRole = (typeof MANAGER_ROLES)[number];
export const INVITATION_KINDS = ['staff', 'manager'] as const;
export type InvitationKind = (typeof INVITATION_KINDS)[number];
/**
 * How an invitation reaches the person (owner's answer, 6 Nov 2026): an email, a one-time link the
 * manager sends themselves, or a TipMe username found by search (an in-app notification).
 */
export const INVITATION_TARGETS = ['email', 'link', 'user'] as const;
export type InvitationTarget = (typeof INVITATION_TARGETS)[number];
export const INVITATION_STATES = [
  'open',
  'accepted',
  'declined',
  'revoked',
  'expired',
] as const;
export type InvitationState = (typeof INVITATION_STATES)[number];
/** Who ended a membership. */
export const MEMBER_LEFT_BY = [
  'self',
  'manager',
  'tipme',
  'account_deleted',
] as const;
export const SHIFT_STARTED_BY = ['self', 'manager'] as const;
export const SHIFT_ENDED_BY = ['self', 'manager', 'expired', 'left'] as const;
/** What a check-in or check-out answers (PR B6): the member's shift as it now stands. */
export interface ShiftState {
  onShift: boolean;
  /** ISO time the open shift started; present only while on shift. */
  startedAt?: string;
}
export const NOTE_REPORT_REASONS = ['abusive', 'spam', 'other'] as const;
export const NOTE_REPORTED_BY = ['member', 'manager'] as const;
export const NOTE_REVIEW_OUTCOMES = ['restored', 'removed'] as const;
/** In-app notifications the business lanes write (B3 invitations, B2 verification). */
export const BUSINESS_NOTIFICATION_KINDS = [
  'business_invitation',
  'business_verified',
  // Release 2, option B: a refunded tip's share was already withdrawn, so it is held back.
  'business_share_held_back',
  // Business Pro (22 Dec 2026), to its owners beside the mail of each: the month ends soon, the
  // saved card was refused, the business is on Free.
  'business_pro_ending',
  'business_pro_renewal_failed',
  'business_pro_ended',
  // The bank-name check (27 Dec 2026), to its owners: staff approved or refused the business's bank.
  'business_bank_approved',
  'business_bank_refused',
  // A new name (1 Jan 2027), to its owners: staff approved or refused it.
  'business_name_approved',
  'business_name_refused',
] as const;

/** What staff decided about a business's bank account, to each of its owners. */
export const BUSINESS_BANK_NOTICES = {
  approved: (businessName: string) => ({
    title: `${businessName}’s bank account is approved`,
    body: 'We’ve checked the name on it. A bank account you just changed still waits out its 24 hours.',
  }),
  refused: (businessName: string) => ({
    title: `${businessName}’s bank account wasn’t approved`,
    body: 'We removed it. Add one in the business’s name. Questions: support@usetipme.xyz',
  }),
} as const;

/** Those notices' words. The dates and the business's name are put in already formatted. */
export const BUSINESS_PRO_NOTICES = {
  ending: (businessName: string, endsOn: string) => ({
    title: 'Your Business Pro month ends soon',
    body: `Business Pro for ${businessName} ends on ${endsOn}. Renew to keep it, with no gap.`,
  }),
  renewalFailed: (businessName: string, graceEndsOn: string) => ({
    title: 'Your Business Pro didn’t renew',
    body: `The payment for ${businessName} didn’t go through on the saved card. Renew by ${graceEndsOn} to keep Business Pro.`,
  }),
  ended: (businessName: string) => ({
    title: 'Business Pro has ended',
    body: `${businessName} is on Free now. Nobody is removed, and your staff and places keep taking tips.`,
  }),
  // With the business_free_limits switch on, for a business over Business Free's limits.
  endedOverFree: (businessName: string, startsOn: string | null) => ({
    title: 'Business Pro has ended',
    body: `${businessName} is on Free now. Nobody is removed. ${startsOn ? `From ${startsOn}, not everyone can take tips there. Choose who can.` : 'Not everyone can take tips there now. See who can.'}`,
  }),
  freeLimitStarting: (businessName: string, startsOn: string) => ({
    title: 'Choose who takes tips',
    body: `${businessName} is on Free. From ${startsOn}, not everyone can take tips there. Choose who can.`,
  }),
} as const;

/** A number the business may see, or "fewer than 3". Never a raw count below MIN_GROUP. */
export type Shown = { n: number } | { fewerThan: 3 };
/**
 * A person's tip count withheld so it can't be worked out by subtraction from the location total
 * and the counts shown (complementary suppression, PR B7). Shown as "Hidden to protect a colleague's
 * privacy".
 */
export type ShownOrHidden = Shown | { hidden: true };
/** 0 is shown as 0: there is nobody to protect. 1 and 2 never leave the server as numbers. */
export function shownCount(n: number): Shown {
  if (n === 0) return { n: 0 };
  return n < MIN_GROUP ? { fewerThan: 3 } : { n };
}

const codePoints = (text: string) => Array.from(text).length;
// Invisible format and control characters out, spaces collapsed (the thank-you line's rule, which
// keeps a zero-width joiner inside joined emoji). Every check reads the cleaned text.
const plain = (max: number) =>
  z
    .string()
    .max(max * 8)
    .transform(cleanThanksLine)
    .refine((text) => text.length > 0 && codePoints(text) <= max, {
      message: `1 to ${max} characters.`,
    });

export { hasContactDetails };

const SLUG = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const slug = (max: number) =>
  z.string().trim().toLowerCase().max(max).regex(SLUG, {
    message: 'Lower-case letters, numbers and hyphens inside.',
  });
/** `/b/<slug>` (M7): locked once the business is verified. */
export const businessSlugSchema = slug(40);
/**
 * Location slugs a business can't take: `/b/<business>/people` is the public "I don't see them"
 * search (PR B4), matched before `/b/<business>/<location>`, so a location with it could never open.
 */
export const RESERVED_LOCATION_SLUGS = ['people'] as const;
export const locationSlugSchema = slug(30).refine(
  (value) => !(RESERVED_LOCATION_SLUGS as readonly string[]).includes(value),
  { message: 'That address is kept for TipMe. Try another.' },
);

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const phoneSchema = z
  .string()
  .trim()
  .max(32)
  .regex(/^\+?[\d\s\-()]{7,}$/);
const handleSchema = z
  .string()
  .trim()
  .transform((raw) => raw.replace(/^@/, '').toLowerCase())
  .pipe(z.string().regex(/^[a-z0-9_]{3,30}$/));

export const locationInputSchema = z
  .object({
    name: plain(60),
    slug: locationSlugSchema,
    address: plain(200),
  })
  .strict();
export type LocationInput = z.infer<typeof locationInputSchema>;

/** Anyone signed in may apply (owner's answer Q3); TipMe staff verify before codes go live. */
export const businessApplicationSchema = z
  .object({
    name: plain(80),
    slug: businessSlugSchema,
    contactName: plain(80),
    contactEmail: emailSchema,
    contactPhone: phoneSchema.optional(),
    location: locationInputSchema,
    /** Business sign-up (R13): what the owner is called when they have no page. */
    ownerName: plain(60).optional(),
  })
  .strict();
export type BusinessApplication = z.infer<typeof businessApplicationSchema>;

export const businessUpdateSchema = z
  .object({
    name: plain(80).optional(),
    contactName: plain(80).optional(),
    contactEmail: emailSchema.optional(),
    contactPhone: phoneSchema.nullable().optional(),
    slug: businessSlugSchema.optional(),
  })
  .strict();
export type BusinessUpdate = z.infer<typeof businessUpdateSchema>;

export const locationUpdateSchema = locationInputSchema.partial().strict();
export type LocationUpdate = z.infer<typeof locationUpdateSchema>;

/**
 * Who keeps taking tips once Business Pro has ended (the business_free_limits switch): one open
 * location and staff there, at most Business Free's limit (checked on the server, not here).
 */
export const freeLimitChoiceSchema = z
  .object({
    locationId: z.uuid(),
    memberIds: z
      .array(z.uuid())
      .max(25)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: 'Choose each person once.',
      }),
  })
  .strict();
export type FreeLimitChoiceInput = z.infer<typeof freeLimitChoiceSchema>;

const invitationTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('email'), email: emailSchema }).strict(),
  z.object({ kind: z.literal('link') }).strict(),
  z.object({ kind: z.literal('user'), handle: handleSchema }).strict(),
]);
export type InvitationTargetRequest = z.infer<typeof invitationTargetSchema>;

/** Staff join one location; an owner manages every location, a location manager one. */
export const invitationRequestSchema = z.union([
  z
    .object({
      kind: z.literal('staff'),
      locationId: z.uuid(),
      target: invitationTargetSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('manager'),
      role: z.literal('owner'),
      target: invitationTargetSchema,
      /** The code emailed to the owner who invites; without it, OWNER_INVITE_CODE_NEEDED. */
      emailCode: z
        .string()
        .regex(/^\d{6}$/)
        .optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('manager'),
      role: z.literal('location_manager'),
      locationId: z.uuid(),
      target: invitationTargetSchema,
    })
    .strict(),
]);
export type InvitationRequest = z.infer<typeof invitationRequestSchema>;

/** Asking for the code that inviting an owner needs: it approves inviting this one person. */
export const ownerInviteCodeRequestSchema = z
  .object({ target: invitationTargetSchema })
  .strict();
export type OwnerInviteCodeRequest = z.infer<
  typeof ownerInviteCodeRequestSchema
>;
export interface OwnerInviteCodeSent {
  sent: true;
  /** The inviting owner's own address, partly hidden. */
  to: string;
}

/** 16 base32 characters; only its sha256 is stored. It travels in bodies, never in a URL path. */
export const invitationCodeSchema = z
  .object({ code: z.string().regex(/^[A-Z2-7]{16}$/) })
  .strict();
export type InvitationCode = z.infer<typeof invitationCodeSchema>;

/**
 * Answering an invitation on the Work page (PR B3): with the code from a link or an email, or, for
 * one addressed to this account (its username or proven email), by the invitation's id.
 */
export const invitationAnswerSchema = z.union([
  invitationCodeSchema,
  z.object({ invitationId: z.uuid() }).strict(),
]);
export type InvitationAnswer = z.infer<typeof invitationAnswerSchema>;

/** The invited person stops (or allows again) invitations from one business. */
export const invitationBlockSchema = z
  .object({ blocked: z.boolean() })
  .strict();
export type InvitationBlock = z.infer<typeof invitationBlockSchema>;

/** A manager searching TipMe usernames to invite: a handle prefix. */
export const inviteeQuerySchema = z
  .object({ q: z.string().trim().min(2).max(30) })
  .strict();
export type InviteeQuery = z.infer<typeof inviteeQuerySchema>;

export const memberDisplaySchema = z
  .object({
    shownName: plain(30).optional(),
    showPhoto: z.boolean().optional(),
  })
  .strict();
export type MemberDisplay = z.infer<typeof memberDisplaySchema>;

export const shareAmountsSchema = z.object({ share: z.boolean() }).strict();
export type ShareAmounts = z.infer<typeof shareAmountsSchema>;

export const businessNoteRequestSchema = z
  .object({
    tags: z
      .array(z.enum(TAG_IDS))
      .max(BUSINESS_NOTE_MAX_TAGS)
      .refine((tags) => new Set(tags).size === tags.length, {
        message: 'Each tag once.',
      })
      .default([]),
    body: z
      .string()
      .max(BUSINESS_NOTE_LIMIT * 8)
      .transform((raw) => {
        const cleaned = cleanThanksLine(raw);
        return cleaned === '' ? undefined : cleaned;
      })
      .refine(
        (body) => body === undefined || codePoints(body) <= BUSINESS_NOTE_LIMIT,
        { message: `At most ${BUSINESS_NOTE_LIMIT} characters.` },
      )
      .refine(
        (body) =>
          body === undefined || (!hasLink(body) && !hasContactDetails(body)),
        { message: 'Links, emails and phone numbers can’t be sent.' },
      )
      .optional(),
  })
  .strict()
  .refine((note) => note.tags.length > 0 || note.body !== undefined, {
    message: 'Choose a tag or write a few words.',
    path: ['tags'],
  });
export type BusinessNoteRequest = z.infer<typeof businessNoteRequestSchema>;

export const noteReportSchema = z
  .object({ reason: z.enum(NOTE_REPORT_REASONS) })
  .strict();
export type NoteReport = z.infer<typeof noteReportSchema>;

/** TipMe staff decide a reported note (PR B5): shown to the business again, or never again. */
export const noteReviewSchema = z
  .object({
    outcome: z.enum(NOTE_REVIEW_OUTCOMES),
    reason: z.string().trim().min(10).max(500),
  })
  .strict();
export type NoteReview = z.infer<typeof noteReviewSchema>;

/** An ISO week in Lagos time; the operation refuses a week that does not exist. */
export const insightsQuerySchema = z
  .object({
    locationId: z.uuid(),
    week: z.string().regex(/^\d{4}-W\d{2}$/),
  })
  .strict();
export type InsightsQuery = z.infer<typeof insightsQuerySchema>;

/** Public: one person on a location page. Only verified, not suspended, open locations. */
export interface StaffCard {
  memberId: string;
  handle: string;
  shownName: string;
  avatarPath?: string;
  onShift: boolean;
}
/**
 * Why a place, or a person there, takes no tips right now though the code is good: nothing more is
 * told to the public.
 */
export type NotTakingTips = 'paused_here';
export interface PublicLocation {
  /** `logoPath`: the uploaded logo (`/v1/business-logos/…`); without one, the tile shows the initial. */
  business: { slug: string; name: string; verified: true; logoPath?: string };
  location: {
    slug: string;
    name: string;
    /** Business Pro's own photo of the place, and its opening hours. */
    photoPath?: string;
    hours?: WeekHours;
  };
  /** Business Pro's cover, colour and welcome. */
  look?: PublicLook;
  /** On shift first (by started_at), then everyone else (by shownName). */
  people: StaffCard[];
  /** Nobody can be tipped at this place right now: `people` is empty. */
  notTakingTips?: NotTakingTips;
}
/**
 * Public: the business page (`/b/<business>`, BusinessProfile board Variant A). A verified, not
 * suspended business and its open locations in the order they were added. Never any person.
 */
export interface PublicBusiness {
  business: PublicLocation['business'];
  look?: PublicLook;
  locations: {
    slug: string;
    name: string;
    address: string;
    photoPath?: string;
  }[];
}
export interface PublicStaffTipPage {
  business: PublicLocation['business'];
  location: PublicLocation['location'];
  person: StaffCard;
  /** Release 2 (R2-C2): the split agreed with the business, told before paying. */
  share?: ShareDisclosure;
  /**
   * They can't be tipped here right now, whatever their own page says: `profile.acceptingTips` is
   * false and `share` is left out.
   */
  notTakingTips?: NotTakingTips;
  /** Exactly what the person's own page gives the tip form, its "opens soon" state included. */
  profile: Pick<
    PublicProfile,
    | 'handle'
    | 'displayName'
    | 'tipAmounts'
    | 'acceptingTips'
    | 'plan'
    | 'tippingOpen'
    | 'refundFeeBps'
  >;
}
/**
 * A staff code that no longer names someone working here (they left, the business is paused or
 * the location closed): their own page instead, and the tip is not labelled (M2).
 */
export interface StaffPageRedirect {
  redirectTo: string;
}
/** "I don't see them": a person anywhere at the business, with where they work. */
export interface BusinessPersonMatch extends StaffCard {
  locationSlug: string;
  locationName: string;
}
/**
 * The search's query: the start of a shown name. Under 2 characters is no search and answers an
 * empty list rather than an error (the operation decides), so only its length is bounded here.
 */
export const businessPeopleQuerySchema = z.object({
  q: z.string().trim().max(60).default(''),
});
export type BusinessPeopleQuery = z.infer<typeof businessPeopleQuerySchema>;

/** A username's public card, for a manager inviting by username: never contact details. */
export interface InviteeCard {
  handle: string;
  displayName: string;
  avatarPath?: string;
}

/** Signed-in: what the dashboard needs to show the Business and Work links. */
export interface MyBusinessRoles {
  manages: {
    businessId: string;
    /** The business's address on TipMe: its public page knows a manager by it. */
    slug: string;
    name: string;
    status: BusinessStatus;
    role: ManagerRole;
    locationId?: string;
    /**
     * The logo's public address (`/v1/business-logos/<id>/<n>.webp`) while the business is
     * verified and has one; null otherwise (the account menu shows the initial).
     */
    logoPath: string | null;
  }[];
  works: {
    memberId: string;
    businessName: string;
    locationName: string;
    /** The business's public logo address, as in `manages`; null for none. */
    logoPath: string | null;
  }[];
  /** Open invitations to this account: its proven email or its username, not blocked. */
  invitations: number;
}

export interface BusinessLocationView {
  id: string;
  slug: string;
  name: string;
  address: string;
  closed: boolean;
}
export interface ManagerRow {
  managerId: string;
  role: ManagerRole;
  locationId?: string;
  /** The manager's display name, or their handle, as their own page shows it. */
  name: string;
  you: boolean;
}
/** A manager's own business. */
export interface BusinessDetail {
  id: string;
  slug: string;
  name: string;
  status: BusinessStatus;
  suspendedReason?: string;
  slugLocked: boolean;
  /** The uploaded logo's served address; it is served publicly only once the business is verified. */
  logoPath?: string;
  /** Who TipMe writes to about it. Unmasked for an owner; a location manager's is blank. */
  contact: { name: string; email: string; phone?: string };
  /** When the business was sent to TipMe (business sign-up: "Sent to TipMe" while waiting). */
  appliedAt: string;
  /** A location manager sees only their location. */
  locations: BusinessLocationView[];
  you: {
    role: ManagerRole;
    locationId?: string;
    /**
     * Business sign-up (R19): the business was verified while this manager was on it and they
     * haven't seen the "verified" moment yet. Only with the business_signup switch on.
     */
    celebrate?: true;
  };
  /** Business Pro (plan Task A4): present only with the business_pro switch on. */
  plan?: BusinessPlanName;
  usage?: BusinessUsage;
  /** When Business Pro last ended; absent while it runs or never ran. */
  proLapsedAt?: string;
  /**
   * Only with the business_free_limits and business_pro switches on, for a business that has or had
   * Business Pro.
   */
  freeLimits?: BusinessFreeLimits;
  /** Business Pro's extras (reports and more) are there to see: only with business_pro_extras on. */
  extras?: true;
  /** A new name: owners of a verified business only, with business_pro_extras on. */
  nameChange?: BusinessNameState;
}
/** Business Free or Business Pro. */
export type BusinessPlanName = 'free' | 'pro';
/**
 * Business Free's limits after Business Pro (24 Dec 2026), for owners and managers. A location manager
 * gets only their own location's people in the lists.
 */
export interface BusinessFreeLimits {
  /** The limit is in force now: `pausedMemberIds` and `pausedLocationIds` can't take tips. */
  applies: boolean;
  /**
   * When it starts, or started (ISO 8601). Null while no date is set: Business Pro is on with no end
   * near, or the owners haven't been told yet. A paid month clears it.
   */
  startsAt: string | null;
  /** More staff or open locations than Business Free covers. If false nobody is, or would be, paused. */
  overLimit: boolean;
  staffLimit: number;
  locationLimit: number;
  /** The owners' saved choice decides; false: the oldest location with staff, its earliest members. */
  chosen: boolean;
  /** Who keeps taking tips. Owners on the team at that location do too, and take no seat. */
  locationId: string | null;
  memberIds: string[];
  /** Seats an owner can fill now without using the change. */
  emptySeats: number;
  /** Paused now if `applies`; otherwise who would be when it starts. */
  pausedLocationIds: string[];
  pausedMemberIds: string[];
  /** Whether an owner can move people now, and if not, from when (ISO 8601). */
  canChange: boolean;
  canChangeFrom: string | null;
}
/**
 * What a business uses of its plan's limits (Business Pro, owner 14 Nov 2026). Staff are distinct
 * people at any of its locations plus open staff invitations, never its open owners. `used` may be
 * above `limit`: a business over a limit keeps everyone and only stops adding.
 */
export interface BusinessUsage {
  plan: BusinessPlanName;
  staff: { used: number; limit: number };
  locations: { used: number; limit: number };
}
export interface MemberRow {
  memberId: string;
  profileHandle: string;
  shownName: string;
  showPhoto: boolean;
  onShift: boolean;
  joinedAt: string;
  locationId: string;
}
export interface InvitationRow {
  id: string;
  kind: InvitationKind;
  role?: ManagerRole;
  locationId?: string;
  target: InvitationTarget;
  /** The address the business typed (email invitations only). */
  email?: string;
  /** The username invited (user invitations only). */
  handle?: string;
  state: InvitationState;
  /**
   * An owner's invitation cancelled when owners began to need a code (25 Dec 2026), and not sent again
   * yet. `state` is `revoked`.
   */
  needsCode?: true;
  expiresAt: string;
}
/** The link is shown once (owner's answer Q2): only its hash is kept. */
export interface InvitationCreated {
  id: string;
  link?: string;
}
export interface InvitationPreview {
  businessName: string;
  locationName?: string;
  kind: InvitationKind;
  role?: ManagerRole;
  verified: boolean;
}
/** An invitation to this account by username or proven email, shown on the Work page. */
export interface MyInvitation extends InvitationPreview {
  id: string;
  businessId: string;
  expiresAt: string;
}
/** The Work page's invitations, and the businesses this account stopped inviting it. */
export interface MyInvitations {
  invitations: MyInvitation[];
  blocked: { businessId: string; name: string }[];
}
/** What accepting made: a place on a team, or a manager's seat at a business. */
export type InvitationAccepted =
  | { kind: 'staff'; membership: MyMembership }
  | { kind: 'manager'; businessId: string };
export interface MyMembership {
  memberId: string;
  business: { id: string; name: string; slug: string; status: BusinessStatus };
  location: { id: string; name: string; slug: string };
  shownName: string;
  showPhoto: boolean;
  shareAmounts: boolean;
  onShift: boolean;
  shiftStartedAt?: string;
  /** `/b/<business>/<location>/<handle>` (M2). */
  staffCodePath: string;
  /**
   * Tips to them at this location are paused for now (the business_free_limits switch): no tip and no
   * shift there. Their own page is untouched. Never says why.
   */
  tipsPaused?: true;
}
export interface MemberWeek {
  /** Absent for people who left: they count in the location total only (M6). */
  memberId?: string;
  shownName?: string;
  left: boolean;
  tips: ShownOrHidden;
  notes: Shown;
  tags: Record<BusinessNoteTag, Shown>;
  /** Integer minor units as a string; only with share_amounts, at least 3 tips, and not hidden. */
  amountMinor?: string;
}
/**
 * The business's naira total for the week (owner, 13 Dec 2026, replacing Q5): integer minor units
 * as a string, only with at least 3 tips across the business; `hidden` when it would give one
 * person's amount away by subtraction from the amounts shown. No place has one of its own.
 */
export type TotalShown =
  { totalMinor: string } | { fewerThan: 3 } | { hidden: true };
/**
 * One place's week on the business's week (owner, 13 Dec 2026): its count, and its naira only
 * when it can't give a person or a hidden place away (`placeAmounts`); else "private this week".
 */
export interface PlaceWeekMoney {
  locationId: string;
  tips: Shown;
  amount: { totalMinor: string } | { hidden: true };
}
/** The business's week across the places the manager sees: the net, summed as `amountMinor` is. */
export interface BusinessWeek {
  week: string;
  total: TotalShown;
  /**
   * The naira counts tips up to this moment, a midnight in Lagos: it moves once a day, never with a
   * tip (owner, 28 Dec 2026). null: nothing is counted yet. Before the week's end on a finished
   * week, its last tips were too few to add without giving one away. The tip counts are live.
   */
  countedTo: string | null;
  /**
   * What `total` is made of, day by day, oldest first; empty while there is no total. A day whose
   * tips were too few to say by themselves is in the next one that could be: `from` is then
   * earlier than `date`. Days still waiting are not here.
   */
  days: BusinessDay[];
  places: PlaceWeekMoney[];
}
/** The naira added up at one midnight: the tips of the Lagos days `from` to `date`, YYYY-MM-DD. */
export interface BusinessDay {
  from: string;
  date: string;
  totalMinor: string;
}
export const businessWeekQuerySchema = z
  .object({ week: z.string().regex(/^\d{4}-W\d{2}$/) })
  .strict();
export type BusinessWeekQuery = z.infer<typeof businessWeekQuerySchema>;
export interface LocationInsights {
  week: string;
  locationId: string;
  tips: Shown;
  people: MemberWeek[];
  /**
   * True when no person's row can be shown without giving someone's count away by subtraction:
   * `people` is then empty and only the location total shows.
   */
  peopleHidden?: true;
  /** The 2-hour window with the most tips (3 or more), Lagos time; day 0 is Sunday (as getDay). */
  busiest?: {
    day: 0 | 1 | 2 | 3 | 4 | 5 | 6;
    fromHour: number;
    toHour: number;
  };
  topTag?: { tag: BusinessNoteTag; percent: number };
}
export interface BusinessNoteView {
  /**
   * On the business's list (B7) this is an opaque reference to the note, not the tip's id: tip
   * ids are UUIDv7 and carry the time the tip started. `noteTipOf` resolves it for that business.
   */
  tipId: string;
  shownName: string;
  /** YYYY-MM-DD in Lagos: never a time (M5). */
  date: string;
  tags: BusinessNoteTag[];
  body?: string;
  reported: boolean;
  /** On the member's own list: TipMe removed it after a report (the body is not sent). */
  removed?: boolean;
}
/** The member's own list (PR B5): every membership's notes, current and past, newest first. */
export interface WorkNoteView extends BusinessNoteView {
  memberId: string;
  business: string;
  location: string;
  /** The membership has ended; its notes stay the person's own (spec 8). */
  left: boolean;
  /** Nobody has reported it yet. */
  canReport: boolean;
}
/** Ops: a reported note, read only through a reasoned, audited reveal (PR B5). */
export interface OpsBusinessNote {
  tipId: string;
  business: string;
  location: string;
  shownName: string;
  /** YYYY-MM-DD in Lagos. */
  date: string;
  tags: BusinessNoteTag[];
  body?: string;
  report: {
    reportedAt: string;
    reportedBy: (typeof NOTE_REPORTED_BY)[number];
    reason: (typeof NOTE_REPORT_REASONS)[number];
    outcome?: (typeof NOTE_REVIEW_OUTCOMES)[number];
    reviewedAt?: string;
  };
}
/** Business Pro's prints (board batch 49). `colour` is null until an owner picks one. */
export interface PrintExtras {
  pro: boolean;
  colour: BusinessColour | null;
}
/**
 * The codes a manager may print (PR B8), only once the business is verified (M12). Each `path`
 * already carries `?src=qr`; the web puts its own origin in front. The names are what the printed
 * sign and badge show, so the print view needs nothing else.
 */
export interface BusinessCodes {
  /**
   * `logoPath`: the uploaded logo (`/v1/business-logos/…`), drawn in the sign's tile; without one,
   * the tile shows the initial. Optional: older APIs send none.
   */
  business: {
    name: string;
    slug: string;
    logoPath?: string;
    /** Only with business_pro_extras on: whether the new shapes print, and the owner's colour. */
    extras?: PrintExtras;
  };
  /** Open locations in the manager's scope, by name. */
  location: { locationId: string; slug: string; name: string; path: string }[];
  /** Active members at those locations whose page is live, by location then shown name. */
  staff: {
    memberId: string;
    locationId: string;
    shownName: string;
    path: string;
  }[];
}

/** Ops (masked by default; the full contact needs `private.view` and a reason). */
export interface OpsBusinessRow {
  id: string;
  slug: string;
  name: string;
  status: BusinessStatus;
  createdAt: string;
  contactEmailMasked: string;
  contactPhoneLast4?: string;
  locations: number;
  members: number;
}
export interface OpsBusinessDetail extends OpsBusinessRow {
  // `locations` is the row's count; the list has its own name.
  locationList: BusinessLocationView[];
  /** `managerId` names a seat for `business.owner_remove`; never a contact detail. */
  managers: { managerId: string; userHint: string; role: ManagerRole }[];
  verifiedAt?: string;
  suspendedReason?: string;
  /** Business Pro: the plan it is on, and what it uses of that plan's limits. */
  plan: BusinessPlanName;
  usage: BusinessUsage;
  /** When the last month paid for ends (its grace comes after); null with none covering now or later. */
  paidUntil: string | null;
  /** What it can withdraw in a Lagos day (28 Dec 2026), in kobo: its own limit, or the usual one. */
  withdrawalLimit: {
    dailyMinor: string;
    usualMinor: string;
    /** The most staff can raise it to. */
    mostMinor: string;
    own: boolean;
  };
  /** A new name its owners asked for, waiting for staff. */
  nameChange: OpsBusinessNameChange | null;
  /** Whether the owners uploaded a logo; staff read it through their own route, whatever the status. */
  hasLogo?: boolean;
}
/**
 * PR B2: the Businesses list's filter and search. `q` matches the name or the slug only, never a
 * contact detail, so a search can't be used to confirm someone's email.
 */
export const opsBusinessListQuerySchema = z
  .object({
    status: z.enum(BUSINESS_STATUSES).optional(),
    q: z.string().trim().min(2).max(80).optional(),
  })
  .strict();
export type OpsBusinessListQuery = z.infer<typeof opsBusinessListQuerySchema>;
/**
 * `POST /v1/ops/businesses/:id/daily-limit`: a higher daily limit for one business in kobo, or null
 * for everyone's, with a reason. The bounds are the server's, in the serious action.
 */
export const opsBusinessDailyLimitSchema = opsReasonSchema
  .extend({
    dailyLimitMinor: z
      .string()
      .regex(/^[1-9][0-9]{0,11}$/)
      .nullable(),
  })
  .strict();
export type OpsBusinessDailyLimitRequest = z.infer<
  typeof opsBusinessDailyLimitSchema
>;
/** PR B2: what a `private.view` reveal with a reason shows. Managers without an email say so. */
export interface OpsBusinessContact {
  contactName: string;
  contactEmail: string;
  contactPhone?: string;
  managers: { email?: string; role: ManagerRole }[];
}

/** On a paid tip made at a business: whether the supporter may still write their note (M9). */
export interface TipBusinessNote {
  business: string;
  person: string;
  written: boolean;
  open: boolean;
}

// ---- Release 2 (plan R2-0 Task 27; owner's answers, 6 Nov 2026) ----
// Each part is behind its own flag on top of BUSINESS_ENABLED: BUSINESS_SHARES_ENABLED for the
// share agreement and TEAM_TIPS_ENABLED for team tips. Table cards ride BUSINESS_ENABLED.

/**
 * What the business takes, in basis points of what the person receives after TipMe's fee (Q9):
 * staff keeps / business takes 100/0, 90/10, 80/20, 70/30, 50/50. The cap is 50%. The same list
 * is `SHARE_OPTIONS_BPS` in `@tipme/domain`; a database test checks the two agree.
 */
export const SHARE_OPTIONS_BPS = [0, 1000, 2000, 3000, 5000] as const;
export type ShareBps = (typeof SHARE_OPTIONS_BPS)[number];
export const shareBpsSchema = z.literal([...SHARE_OPTIONS_BPS]);
export const SHARE_PROPOSED_BY = ['business', 'member'] as const;
export const SHARE_REPORT_REASONS = [
  'pressure',
  'wrong_share',
  'other',
] as const;
export type ShareReportReason = (typeof SHARE_REPORT_REASONS)[number];
export const SHARE_REPORT_LIMIT = 280;

/** A business proposes a split to one staff member (an owner, or the manager of their location). */
export const shareProposalSchema = z
  .object({ memberId: z.uuid(), businessBps: shareBpsSchema })
  .strict();
export type ShareProposal = z.infer<typeof shareProposalSchema>;
/** The staff member answers a proposal with another option from the list (M14). */
export const shareCounterSchema = z
  .object({ businessBps: shareBpsSchema })
  .strict();
export type ShareCounter = z.infer<typeof shareCounterSchema>;
/** A staff member reports their business to TipMe. Never shown to the business. */
export const shareReportSchema = z
  .object({
    reason: z.enum(SHARE_REPORT_REASONS),
    body: plain(SHARE_REPORT_LIMIT).optional(),
  })
  .strict();
export type ShareReport = z.infer<typeof shareReportSchema>;

/**
 * The member's side of an agreement. `proposed` waits for their answer; `scheduled` is accepted
 * and starts on `startsOn`; `in_force` applies now; `ended` stopped (left, or replaced).
 */
export type ShareAgreementState =
  'proposed' | 'scheduled' | 'in_force' | 'ended';
export interface ShareAgreementView {
  agreementId: string;
  memberId: string;
  businessName: string;
  /** 100 minus the business's percent: what the person keeps of what they receive. */
  youKeepPercent: number;
  /** YYYY-MM-DD, the Lagos date the split starts. */
  startsOn: string;
  state: ShareAgreementState;
  proposedBy: (typeof SHARE_PROPOSED_BY)[number];
}

/**
 * The business's side. A declined proposal, and one left unanswered until it lapsed, both read
 * `no_change`: nothing in this shape tells them apart (spec 11, M14).
 */
export interface BusinessShareRow {
  agreementId?: string;
  memberId: string;
  shownName: string;
  state: 'in_force' | 'pending' | 'no_change';
  /** The business's percent: the one in force, or the one pending. */
  businessPercent?: number;
  startsOn?: string;
  /**
   * Who proposed a pending change (R2-C1): `member` is the staff member's suggested split, which
   * the business accepts or declines. Set only while `pending`.
   */
  proposedBy?: (typeof SHARE_PROPOSED_BY)[number];
}

/** What the supporter is told before paying, and on the receipt. Percentages only, never naira. */
export interface ShareDisclosure {
  personKeepsPercent: number;
  businessPercent: number;
  businessName: string;
}

/** Tip the whole team at a location (R2-D): split equally among the people on shift (M17). */
export const teamTipQuoteRequestSchema = z
  .object({
    locationId: z.uuid(),
    amountMinor: z.string().regex(/^\d{1,12}$/),
    currency: z.literal('NGN'),
  })
  .strict();
export type TeamTipQuoteRequest = z.infer<typeof teamTipQuoteRequestSchema>;
export interface TeamTipQuote {
  quoteId: string;
  business: { slug: string; name: string };
  location: { slug: string; name: string };
  currency: string;
  tipMinor: string;
  platformFeeMinor: string;
  providerFeeMinor: string;
  recipientNetMinor: string;
  payerTotalMinor: string;
  expiresAt: string;
  feePolicyVersion: string;
  /** People on shift now. The split itself is fixed when the tip is made. */
  people: number;
}

/** Table cards that name the server for a shift (R2-E, M18). */
export const TABLE_CARD_CODE = /^[a-z2-7]{10}$/;
export const tableCardCreateSchema = z.object({ label: plain(20) }).strict();
export type TableCardCreate = z.infer<typeof tableCardCreateSchema>;
export const tableCardAssignSchema = z.object({ memberId: z.uuid() }).strict();
export type TableCardAssign = z.infer<typeof tableCardAssignSchema>;
export interface TableCardRow {
  cardId: string;
  locationId: string;
  label: string;
  /** `/b/<business>/<location>/t/<code>`. */
  path: string;
  retired: boolean;
  assigned?: { memberId: string; shownName: string; since: string };
}

/** A business's own balance (R2-B): what TipMe owes it from shares. Owners only. */
export interface BusinessBalance {
  businessId: string;
  currency: string;
  /** May be negative after a reversal (Q8); withdrawals then stop. */
  balanceMinor: string;
  canWithdraw: boolean;
  /**
   * Option B: shares already in the balance whose money is still on its way to the business's own
   * account (it moves once each tip's money is available with our payment partner).
   */
  onTheWayMinor: string;
  /** Refunded tips' shares the business had already withdrawn, taken from its next shares. */
  heldBackMinor: string;
  /** The smallest withdrawal a business can make, unless it takes everything it can. */
  minWithdrawalMinor: string;
  /** Whether the business's own payout account with our payment partner is set up. */
  payoutAccount: BusinessPayoutAccountState;
}

/** `not_needed` with the pretend partner; `needed` until set up; then `setting_up` or `ready`. */
export type BusinessPayoutAccountState =
  'not_needed' | 'needed' | 'setting_up' | 'ready';

/** Setting up the business's payout account: done, or the partner's page to finish it on. */
export interface BusinessPayoutAccountStart {
  payoutAccount: BusinessPayoutAccountState;
  /** Our payment partner's hosted page for the business's registered name, when it asks. */
  onboardingUrl?: string;
}

/** Option B, the staff member's own view: what they have shared with a business they work at. */
export interface MySharedTips {
  memberId: string;
  businessName: string;
  /** This Lagos month's shares of their paid tips there, and how many tips. */
  monthMinor: string;
  monthTips: number;
  totalMinor: string;
}
