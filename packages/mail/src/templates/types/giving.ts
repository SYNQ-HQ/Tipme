import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { lagosMinute, weekDays } from '../dates.js';
import { letter } from '../layout.js';
import { naira } from '../money.js';

// TipMe Giving's emails (plan 2026-11-26-tipme-giving-phase1). Never the payment partner's name,
// and nothing implying a wallet, a licence, approval or protection (Global Constraints).

/**
 * How an invitation names the role it offers, by role. The database queues these words, so the
 * email can only ever say one of them.
 */
export const GIVING_ROLE_WORDS = {
  hq_admin: 'an HQ admin',
  branch_admin: 'a branch admin',
  finance: 'a Finance admin',
  viewer: 'a Viewer',
} as const;

const ROLE_WORDS = Object.values(GIVING_ROLE_WORDS) as [
  (typeof GIVING_ROLE_WORDS)[keyof typeof GIVING_ROLE_WORDS],
  ...(typeof GIVING_ROLE_WORDS)[keyof typeof GIVING_ROLE_WORDS][],
];

/**
 * An organisation invites someone to help run it on TipMe Giving (Task 4, spec §3). The one-time
 * code travels only in the link's fragment (`/dashboard/giving#join=`), so it never reaches a
 * server log; the link is untracked, so no redirect carries it either, and the stored snapshot
 * redacts it.
 */
export const givingAdminInvitation = defineMailType({
  id: 'giving_admin_invitation',
  category: 'account',
  sender: 'notifications',
  preference: null,
  tracking: false,
  schema: z
    .object({
      organisationName: z.string().min(1).max(80),
      roleWords: z.enum(ROLE_WORDS),
      link: z.string().regex(/^\/dashboard\/giving#join=[A-Z2-7]{16}$/),
      // INVITATION_DAYS (@tipme/domain, which this package doesn't depend on), queued with the mail.
      validDays: z.number().int().min(1).max(30),
    })
    .strict(),
  sample: {
    organisationName: 'Grace Assembly',
    roleWords: 'an HQ admin' as const,
    link: '/dashboard/giving#join=SAMPLEC2DEFGHJKM',
    validDays: 7,
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        poster: { tag: data.organisationName, lead: 'card' },
        subject: `${data.organisationName} invites you to help run its giving on TipMe`,
        // Fixed and data-free, like every other type's preview line.
        preheader: 'Accept or decline after signing in to TipMe.',
        heading: 'You’re invited to help run an organisation’s giving',
        blocks: [
          {
            kind: 'text',
            text: `${data.organisationName} would like you to be ${data.roleWords} for its giving page on TipMe. You would use your own TipMe account.`,
          },
          {
            kind: 'button',
            label: 'See the invitation',
            href: mailLink(ctx, data.link, 'giving_admin_invitation', true),
          },
          {
            kind: 'text',
            text: `This link works once, for ${data.validDays} ${data.validDays === 1 ? 'day' : 'days'}. Sign in with this email address to accept or decline. If you weren’t expecting it, you can ignore this email.`,
          },
        ],
        reason:
          'You get this email because an organisation on TipMe invited this address.',
      },
      ctx,
    ),
});

/**
 * TipMe staff decided on an organisation's verification (Task 5, spec §6.6), to its owner: verified,
 * or more is needed, with what staff asked the organisation for (never the audit's reason). The field
 * isn't called `note`: no mail type takes a field by that name (templates.test.mjs), so a
 * supporter's message can never be mailed by mistake; this one is staff's own words.
 */
export const givingVerificationOutcome = defineMailType({
  id: 'giving_verification_outcome',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      organisationName: z.string().min(1).max(80),
      outcome: z.enum(['verified', 'more_needed']),
      staffRequest: z.string().min(1).max(500).nullable(),
    })
    .strict()
    .refine(
      (data) =>
        (data.outcome === 'more_needed') === (data.staffRequest !== null),
      {
        message: 'What staff ask for goes with more_needed, and only with it.',
        path: ['staffRequest'],
      },
    ),
  sample: {
    organisationName: 'Grace Assembly',
    outcome: 'more_needed' as const,
    staffRequest:
      'The certificate photo is blurred. Please send a clearer copy.',
  },
  render: (data, ctx) =>
    letter(
      data.outcome === 'verified'
        ? {
            tone: 'purple',
            subject: `${data.organisationName} is verified on TipMe Giving`,
            preheader: 'Your giving page can take gifts now.',
            heading: 'Your organisation is verified',
            blocks: [
              {
                kind: 'text',
                text: `TipMe has checked ${data.organisationName}’s details. Its giving page now shows the Verified badge and can take gifts.`,
              },
              {
                kind: 'button',
                label: 'Open your dashboard',
                href: mailLink(
                  ctx,
                  '/dashboard/giving',
                  'giving_verification_outcome',
                ),
              },
            ],
            reason:
              'You get this email because you own an organisation on TipMe Giving.',
          }
        : {
            tone: 'ink',
            subject: `TipMe needs a little more from ${data.organisationName}`,
            preheader: 'Add what TipMe asked for and send it again.',
            heading: 'TipMe needs a little more',
            blocks: [
              {
                kind: 'text',
                text: `TipMe checked what you sent for ${data.organisationName} and needs a little more before its page can take gifts:`,
              },
              { kind: 'quiet', text: data.staffRequest ?? '' },
              {
                kind: 'button',
                label: 'Open your dashboard',
                href: mailLink(
                  ctx,
                  '/dashboard/giving',
                  'giving_verification_outcome',
                ),
              },
              {
                kind: 'text',
                text: 'Add it from your dashboard, then send your verification again.',
              },
            ],
            reason:
              'You get this email because you own an organisation on TipMe Giving.',
          },
      ctx,
    ),
});

/**
 * The giver's receipt (Task 12, spec §6.1, §6.6), only when they left an email (sealed at rest, so
 * the worker opens it when it sends). No amount in the subject: an inbox preview is read over
 * shoulders. The link carries the gift's status token in its fragment, so it never reaches a server
 * log; it is untracked (no redirect carries it either) and the stored snapshot redacts it. Nothing
 * about the giver rides along: no name, no note, no email. "Paid via TipMe for {Organisation}" is
 * `GIVING_COPY.paidVia` (@tipme/contracts, which this package doesn't depend on); the integration
 * test in apps/api checks the two stay the same words.
 */
export const giftReceipt = defineMailType({
  id: 'gift_receipt',
  category: 'transactional',
  sender: 'receipts',
  preference: null,
  tracking: false,
  schema: z
    .object({
      organisationName: z.string().min(1).max(80),
      branch: z.string().min(1).max(80).nullable(),
      category: z.string().min(1).max(80),
      /** Kobo, an integer string. */
      amount: z.string().regex(/^\d{1,15}$/),
      reference: z.string().min(1).max(60),
      /** When the gift was made, an ISO time; the letter prints it in Lagos time. */
      time: z.iso.datetime(),
      receiptPath: z
        .string()
        .regex(/^\/gift\/[0-9a-f-]{36}#t=[A-Za-z0-9_-]{20,128}$/),
    })
    .strict(),
  sample: {
    organisationName: 'Grace Assembly',
    branch: 'Ikeja' as string | null,
    category: 'Offering',
    amount: '1000000',
    reference: 'GIFT-7K2M9Q',
    time: '2026-11-22T10:32:00.000Z',
    receiptPath:
      '/gift/0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90#t=Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FycGx5',
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: 'Your gift receipt',
        // Fixed and data-free, like every other type's preview line.
        preheader: 'Thank you for giving. Your receipt is inside.',
        heading: 'Thank you for your gift',
        blocks: [
          { kind: 'text', text: `Paid via TipMe for ${data.organisationName}` },
          {
            kind: 'facts',
            rows: [
              { label: 'Organisation', value: data.organisationName },
              ...(data.branch ? [{ label: 'Branch', value: data.branch }] : []),
              { label: 'Category', value: data.category },
              { label: 'Amount', value: naira(data.amount) },
              { label: 'Date', value: lagosMinute(data.time) },
              { label: 'Reference', value: data.reference },
            ],
          },
          {
            kind: 'button',
            label: 'See your receipt',
            href: mailLink(ctx, data.receiptPath, 'gift_receipt', true),
          },
          {
            kind: 'quiet',
            text: 'Keep this email. Anyone with the link can see this receipt.',
          },
        ],
        reason:
          'You get this email because you asked for a receipt for a gift.',
      },
      ctx,
    ),
});

/**
 * To an organisation's owner when its first gift arrives (Task 12, spec §6.6; Task 18 queues it).
 * Names no giver and no amount: who gave and how much stay in the dashboard, behind sign-in.
 */
export const givingFirstGift = defineMailType({
  id: 'giving_first_gift',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object({ organisationName: z.string().min(1).max(80) }).strict(),
  sample: { organisationName: 'Grace Assembly' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: `${data.organisationName} received its first gift on TipMe`,
        preheader: 'See it on your dashboard.',
        heading: 'Your first gift has arrived',
        blocks: [
          {
            kind: 'text',
            text: `${data.organisationName} has received its first gift through TipMe Giving. Your dashboard shows it, with everything about the gift that its giver chose to share.`,
          },
          {
            kind: 'button',
            label: 'Open your dashboard',
            href: mailLink(ctx, '/dashboard/giving', 'giving_first_gift'),
          },
        ],
        reason:
          'You get this email because you own an organisation on TipMe Giving.',
      },
      ctx,
    ),
});

// ---- Giving Pro (Task 13, spec §7, §7.1): to the organisation's owner only ----

// A Lagos date written out, as lagosDateWords makes it: "9 December 2026".
const date = z.string().regex(/^\d{1,2} [A-Z][a-z]+ \d{4}$/);
const organisation = {
  organisationName: z.string().min(1).max(80),
  /** Which organisation the plan link opens (an owner may run several). */
  organisationId: z.uuid(),
};
const PRO_REASON =
  'You get this email because you own an organisation on TipMe Giving Pro.';
const planPath = (organisationId: string) =>
  `/dashboard/giving?org=${organisationId}#plan`;
const SAMPLE_ORG = {
  organisationName: 'Grace Assembly',
  organisationId: '0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90',
};

/** 7 days and 1 day before a Giving Pro month ends (spec §7.1). No amount in the subject. */
export const givingProReminder = defineMailType({
  id: 'giving_pro_reminder',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      ...organisation,
      daysLeft: z.union([z.literal(7), z.literal(1)]),
      endDate: date,
      graceEndDate: date,
      /** The server's current Giving Pro price, in kobo; absent if none is set. */
      priceMinor: z
        .string()
        .regex(/^[1-9][0-9]{0,11}$/)
        .optional(),
    })
    .strict(),
  sample: {
    ...SAMPLE_ORG,
    daysLeft: 7 as 7 | 1,
    endDate: '9 December 2026',
    graceEndDate: '23 December 2026',
    priceMinor: '700000' as string | undefined,
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject:
          data.daysLeft === 1
            ? `${data.organisationName}’s Giving Pro month ends tomorrow`
            : `${data.organisationName}’s Giving Pro month ends soon`,
        heading:
          data.daysLeft === 1
            ? 'Giving Pro ends tomorrow'
            : 'Giving Pro ends in a week',
        preheader: 'Renew to keep everything working as it is.',
        blocks: [
          {
            kind: 'text',
            text: `${data.organisationName}’s Giving Pro month ends on ${data.endDate}${data.daysLeft === 1 ? ', tomorrow' : ''}. Renew to keep its branches, admins and reports as they are.`,
          },
          ...(data.priceMinor
            ? [
                {
                  kind: 'text' as const,
                  text: `A new month is ${naira(data.priceMinor)}, paid by card or bank transfer through our payment partner. It is never taken from gifts.`,
                },
              ]
            : []),
          {
            kind: 'quiet',
            text: `If you don’t renew, Giving Pro keeps working until ${data.graceEndDate}, then the organisation moves to Giving Free. Nothing is deleted, and givers can always give.`,
          },
          {
            kind: 'button',
            label: 'Renew Giving Pro',
            href: mailLink(
              ctx,
              planPath(data.organisationId),
              'renew_giving_pro',
            ),
          },
        ],
        reason: PRO_REASON,
      },
      ctx,
    ),
});

/** The month has ended and its grace begun (spec §7.1). */
export const givingProGraceStarted = defineMailType({
  id: 'giving_pro_grace_started',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object({ ...organisation, graceEndDate: date }).strict(),
  sample: { ...SAMPLE_ORG, graceEndDate: '23 December 2026' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: `${data.organisationName}’s Giving Pro month has ended`,
        heading: 'Your Giving Pro month has ended',
        preheader: 'Renew during the grace period to keep Giving Pro.',
        blocks: [
          {
            kind: 'text',
            text: `${data.organisationName} keeps Giving Pro until ${data.graceEndDate}. Renew before then to keep it, with no gap.`,
          },
          {
            kind: 'quiet',
            text: 'After that it moves to Giving Free. Nothing is deleted, givers can always give, and renewing brings everything back.',
          },
          {
            kind: 'button',
            label: 'Renew Giving Pro',
            href: mailLink(
              ctx,
              planPath(data.organisationId),
              'renew_giving_pro',
            ),
          },
        ],
        reason: PRO_REASON,
      },
      ctx,
    ),
});

/** The grace has ended: the organisation is on Giving Free (spec §7.1). */
export const givingProEnded = defineMailType({
  id: 'giving_pro_ended',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object(organisation).strict(),
  sample: SAMPLE_ORG,
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: `${data.organisationName} is on Giving Free now`,
        heading: 'Your organisation is on Giving Free',
        preheader: 'Nothing is deleted.',
        blocks: [
          {
            kind: 'text',
            text: `${data.organisationName}’s Giving Pro month and its grace period have ended, so it now has Giving Free’s features.`,
          },
          {
            kind: 'quiet',
            text: 'Nothing is deleted, and every link and QR code still works. Going back to Giving Pro restores everything as it was.',
          },
          {
            kind: 'button',
            label: 'Go back to Giving Pro',
            href: mailLink(
              ctx,
              planPath(data.organisationId),
              'back_to_giving_pro',
            ),
          },
        ],
        reason: `You get this email because you own an organisation that was on TipMe Giving Pro until today.`,
      },
      ctx,
    ),
});

const PAID_BY_WORDS = {
  card: 'card through our payment partner',
  bank_transfer: 'bank transfer through our payment partner',
} as const;

/** TipMe's own receipt for a Giving Pro month, to the owner who paid. No amount in the subject. */
export const givingProReceipt = defineMailType({
  id: 'giving_pro_receipt',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      ...organisation,
      amountMinor: z.string().regex(/^[1-9][0-9]{0,11}$/),
      // Never the TipMe balance or gifts (§9a); no saved card until auto-renew (G-R23).
      paidBy: z.enum(['card', 'bank_transfer']),
      startDate: date,
      endDate: date,
      /** The purchase's short reference, to quote to support. */
      purchaseRef: z.string().regex(/^[0-9a-f]{8}$/),
    })
    .strict(),
  sample: {
    ...SAMPLE_ORG,
    amountMinor: '700000',
    paidBy: 'card' as 'card' | 'bank_transfer',
    startDate: '9 November 2026',
    endDate: '9 December 2026',
    purchaseRef: 'abcdef12',
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: `Your Giving Pro receipt for ${data.organisationName}`,
        heading: 'Thank you for Giving Pro',
        preheader: 'Your receipt is inside.',
        blocks: [
          {
            kind: 'facts',
            rows: [
              { label: 'Organisation', value: data.organisationName },
              { label: 'Amount', value: naira(data.amountMinor) },
              { label: 'Paid by', value: PAID_BY_WORDS[data.paidBy] },
              {
                label: 'Giving Pro',
                value: `${data.startDate} to ${data.endDate}`,
              },
              { label: 'Reference', value: data.purchaseRef },
            ],
          },
          {
            kind: 'button',
            label: 'See your plan',
            href: mailLink(
              ctx,
              planPath(data.organisationId),
              'giving_pro_plan',
            ),
          },
        ],
        reason: PRO_REASON,
      },
      ctx,
    ),
});

/**
 * The weekly summary (Task 15, spec §6.6): Monday 07:00 Lagos, for a Giving Pro organisation that
 * turned it on, to its owner only. Last week's confirmed total, count and top category. There is no
 * field for a giver: the email can never name one. Sent only for a week with gifts.
 */
export const givingWeeklySummary = defineMailType({
  id: 'giving_weekly_summary',
  category: 'account',
  sender: 'reports',
  // The organisation's own "weekly summary" setting turns it off, not a profile preference.
  preference: null,
  schema: z
    .object({
      ...organisation,
      isoWeek: z.string().regex(/^\d{4}-W\d{2}$/),
      totalMinor: z.string().regex(/^[1-9][0-9]{0,14}$/),
      giftCount: z.number().int().min(1),
      /** The category with the most given; null only for a broken row. */
      topCategory: z.string().min(1).max(80).nullable(),
    })
    .strict(),
  sample: {
    ...SAMPLE_ORG,
    isoWeek: '2026-W47',
    totalMinor: '2000000',
    giftCount: 3,
    topCategory: 'Offering' as string | null,
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        poster: { amount: naira(data.totalMinor) },
        subject: `${data.organisationName}’s week of giving`,
        heading: 'Last week’s giving',
        preheader: 'Your weekly summary from TipMe Giving.',
        blocks: [
          {
            kind: 'text',
            text: `${data.organisationName}, ${weekDays(data.isoWeek)}.`,
          },
          {
            kind: 'stats',
            items: [
              { value: naira(data.totalMinor), label: 'given' },
              {
                value: String(data.giftCount),
                label: data.giftCount === 1 ? 'gift' : 'gifts',
              },
            ],
          },
          ...(data.topCategory
            ? [
                {
                  kind: 'text' as const,
                  text: `Most was given to ${data.topCategory}.`,
                },
              ]
            : []),
          {
            kind: 'quiet',
            text: 'Confirmed gifts only. Reports in PDF and Excel are on your dashboard.',
          },
          {
            kind: 'button',
            label: 'Open your dashboard',
            href: mailLink(
              ctx,
              `/dashboard/giving?org=${data.organisationId}`,
              'giving_weekly_summary',
            ),
          },
        ],
        reason:
          'You get this email every Monday after a week with gifts, because the weekly summary is on in your organisation’s settings on TipMe Giving Pro.',
      },
      ctx,
    ),
});
