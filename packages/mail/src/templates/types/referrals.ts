import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { dayLong, dayShort } from '../dates.js';
import { letter } from '../layout.js';

// Referral notifications (Task 3). The words live here, not in @tipme/contracts: this package
// does not depend on it. They follow the same referral word rules as the in-app notices (the
// plan's Global Constraints), and nobody sees an amount, an email address or a flag. An ordinary
// referrer never sees a name; a BRM sees a handle or a business name only.

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const firstName = z.string().min(1).max(80);
const SEE_REFERRALS = 'See your referrals';
const NO_NAME = 'Someone (no username yet)';

const seeReferrals = (
  ctx: Parameters<typeof mailLink>[0],
  id: string,
): { kind: 'button'; label: string; href: string } => ({
  kind: 'button',
  label: SEE_REFERRALS,
  href: mailLink(ctx, '/dashboard/referrals', id),
});

/**
 * Someone made a Business Relationship Manager (BRM). Account mail: it is about their own role,
 * so there is no switch. The link shows as plain text (no `ml`): it is theirs to copy.
 */
export const referralBrmMade = defineMailType({
  id: 'referral_brm_made',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      firstName,
      code: z
        .string()
        .regex(/^[A-Z0-9-]{4,20}$/)
        .nullable(),
      startsOn: DAY.nullable(),
    })
    .strict(),
  sample: {
    firstName: 'Ada',
    code: 'ADA2345' as string | null,
    startsOn: null as string | null,
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: 'You’re now a TipMe Business Relationship Manager',
        heading: `${data.firstName}, you’re a Business Relationship Manager`,
        preheader: 'Your Referrals page is ready.',
        blocks: [
          {
            kind: 'text',
            text: `${data.startsOn ? `From ${dayShort(data.startsOn)}, everyone` : 'Everyone'} you bring in with your link shows on your Referrals page.`,
          },
          ...(data.code
            ? [
                {
                  kind: 'text' as const,
                  text: `Your link: ${ctx.webOrigin}/r/${data.code}`,
                },
              ]
            : []),
          seeReferrals(ctx, 'referral_brm_made'),
        ],
        reason:
          'You get this email because your Business Relationship Manager role on TipMe was set up.',
      },
      ctx,
    ),
});

/** A BRM's role ends (or has ended). Account mail, no switch. */
export const referralBrmEnded = defineMailType({
  id: 'referral_brm_ended',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object({ firstName, endsOn: DAY, ended: z.boolean() }).strict(),
  sample: { firstName: 'Ada', endsOn: '2026-12-15', ended: false },
  render: (data, ctx) => {
    const title = data.ended
      ? 'Your BRM role has ended'
      : `Your BRM role ends on ${dayShort(data.endsOn)}`;
    return letter(
      {
        tone: 'purple',
        subject: title,
        heading: title,
        preheader: 'Your link still works.',
        blocks: [
          {
            kind: 'text',
            text: `${data.firstName}, your link still works, and your Referrals page still shows your counts.`,
          },
          seeReferrals(ctx, 'referral_brm_ended'),
        ],
        reason:
          'You get this email because your Business Relationship Manager role on TipMe changed.',
      },
      ctx,
    );
  },
});

const count = z.number().int().min(0);
// First tip (owner, 18 Dec 2026): optional, so a summary queued before it shipped still renders.
const counts = z.object({
  signedUp: count,
  pageLive: count,
  firstTip: count.optional(),
  qualified: count,
});

const STAGE_WORDS = {
  signed_up: 'signed up',
  page_live: 'page live',
  first_tip: 'first tip',
  qualified: 'qualified',
} as const;
const stage = z.enum(['signed_up', 'page_live', 'first_tip', 'qualified']);

type Counts = z.infer<typeof counts>;
const countsLine = (c: Counts) =>
  `${c.signedUp} signed up, ${c.pageLive} page live, ${c.firstTip ?? 0} first tip, ${c.qualified} qualified`;

/**
 * The daily summary: yesterday's counts and the running totals, at most one a day. Engagement
 * mail with its own switch. `people` is present only for a BRM and holds a handle or a business
 * name, never an email address.
 */
export const referralSummary = defineMailType({
  id: 'referral_summary',
  category: 'engagement',
  sender: 'notifications',
  preference: 'referral_summary',
  schema: z
    .object({
      day: DAY,
      today: counts.strict(),
      totals: counts.strict(),
      people: z
        .array(
          z
            .object({
              name: z.string().min(1).max(80).nullable(),
              kind: z.enum(['person', 'business']),
              stages: z.array(stage).min(1).max(4),
            })
            .strict(),
        )
        .max(20)
        .optional(),
      more: count.optional(),
    })
    .strict(),
  sample: {
    day: '2026-12-10',
    today: { signedUp: 2, pageLive: 1, firstTip: 1, qualified: 0 },
    totals: { signedUp: 14, pageLive: 9, firstTip: 6, qualified: 4 },
    people: [
      {
        name: 'ada_okafor',
        kind: 'person' as const,
        stages: ['signed_up' as const, 'page_live' as const],
      },
    ] as {
      name: string | null;
      kind: 'person' | 'business';
      stages: ('signed_up' | 'page_live' | 'first_tip' | 'qualified')[];
    }[],
    more: 0,
  },
  render: (data, ctx) => {
    const people = data.people ?? [];
    const who = (p: (typeof people)[number]) =>
      p.name === null ? NO_NAME : p.kind === 'person' ? `@${p.name}` : p.name;
    return letter(
      {
        tone: 'purple',
        subject: `Your referrals on ${dayLong(data.day)}`,
        heading: 'Your referrals',
        preheader: `${countsLine(data.today)} on ${dayLong(data.day)}.`,
        blocks: [
          { kind: 'text', text: `${dayLong(data.day)}.` },
          {
            kind: 'stats',
            items: [
              { value: String(data.today.signedUp), label: 'signed up' },
              { value: String(data.today.pageLive), label: 'page live' },
              { value: String(data.today.firstTip ?? 0), label: 'first tip' },
              { value: String(data.today.qualified), label: 'qualified' },
            ],
          },
          { kind: 'quiet', text: `In total: ${countsLine(data.totals)}.` },
          ...(people.length
            ? [
                {
                  kind: 'bullets' as const,
                  items: [
                    ...people.map((p) => [
                      {
                        text: `${who(p)}: ${p.stages.map((s) => STAGE_WORDS[s]).join(', ')}`,
                        bold: false,
                      },
                    ]),
                    ...((data.more ?? 0) > 0
                      ? [[{ text: `and ${data.more} more`, bold: false }]]
                      : []),
                  ],
                },
              ]
            : []),
          seeReferrals(ctx, 'referral_summary'),
        ],
        reason:
          'You get this email on days your referrals moved, because the daily referral summary is on in your settings.',
      },
      ctx,
    );
  },
});
