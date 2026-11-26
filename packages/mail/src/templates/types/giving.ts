import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';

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
