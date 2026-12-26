import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';
import { naira } from '../money.js';

/*
 * Business Pro (owner, 14 Nov and 22 Dec 2026; plan Task B4): account mail to a business's owners
 * that can't be turned off, as it is about something the business pays for. The business's name and
 * amounts are only inside the email, never in a subject or preview line, and the payment partner is
 * never named.
 */

// A Lagos date written out, as lagosDateWords makes it: "9 December 2026".
const date = z.string().regex(/^\d{1,2} [A-Z][a-z]+ \d{4}$/);
const kobo = z.string().regex(/^[1-9][0-9]{0,11}$/);
const count = z.number().int().min(0);
const business = {
  businessId: z.uuid(),
  businessName: z.string().min(1).max(80),
};
const SAMPLE = {
  businessId: '0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90',
  businessName: 'The Yellow Chilli',
};
const REASON =
  'You get this email because you own a business on TipMe Business Pro.';

const button = (
  ctx: Parameters<typeof mailLink>[0],
  businessId: string,
  label: string,
  tag: string,
) => ({
  kind: 'button' as const,
  label,
  href: mailLink(ctx, `/dashboard/business?business=${businessId}#plan`, tag),
});

const staffWords = (n: number) => `${n} staff`;
const locationWords = (n: number) =>
  `${n} ${n === 1 ? 'location' : 'locations'}`;

/*
 * Business Free's limits after Business Pro (owner, 24 Dec 2026): given only with the
 * business_free_limits switch on and a business over them. Left out, every word is as it was.
 */
const freeLimits = z
  .object({
    /** The day only some can take tips from; null once it has started. */
    startsOn: date.nullable(),
    staffLimit: count,
    locationLimit: count,
  })
  .strict()
  .optional();
type FreeLimits = NonNullable<z.infer<typeof freeLimits>>;

const whoTakesTips = (businessName: string, limits: FreeLimits) => {
  const some = `only ${staffWords(limits.staffLimit)} at ${locationWords(limits.locationLimit)} can take tips at ${businessName}`;
  return [
    {
      kind: 'text' as const,
      text: limits.startsOn
        ? `From ${limits.startsOn}, ${some}. Choose who in your dashboard before then. If you don’t, it will be the people who joined first at your oldest location with staff.`
        : `From today, ${some}. See who in your dashboard.`,
    },
    {
      kind: 'text' as const,
      text: 'Nobody is removed. Everyone’s own TipMe page keeps taking tips, and nobody loses money they have received.',
    },
  ];
};

/** TipMe's own receipt for a month, to the owner who paid. */
export const businessProReceipt = defineMailType({
  id: 'business_pro_receipt',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      ...business,
      amountMinor: kobo,
      paidBy: z.enum(['card', 'bank_transfer', 'balance', 'saved_card']),
      startsOn: date,
      endsOn: date,
      /** The purchase's short reference, to quote to support. */
      purchaseRef: z.string().regex(/^[0-9a-f]{8}$/),
    })
    .strict(),
  sample: {
    ...SAMPLE,
    amountMinor: '500000',
    paidBy: 'card' as 'card' | 'bank_transfer' | 'balance' | 'saved_card',
    startsOn: '22 December 2026',
    endsOn: '22 January 2027',
    purchaseRef: 'c0de1234',
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: 'Your Business Pro receipt',
        heading: 'Thank you for Business Pro',
        preheader: 'The payment is confirmed. Your receipt is inside.',
        blocks: [
          {
            kind: 'facts',
            rows: [
              { label: 'Business', value: data.businessName },
              { label: 'Plan', value: 'TipMe Business Pro, one month' },
              { label: 'Period', value: `${data.startsOn} to ${data.endsOn}` },
              { label: 'Amount', value: naira(data.amountMinor) },
              { label: 'Reference', value: data.purchaseRef },
            ],
          },
          {
            kind: 'text',
            text:
              data.paidBy === 'balance'
                ? 'Paid from the business’s TipMe balance.'
                : 'Paid through our payment partner.',
          },
          {
            kind: 'quiet',
            text:
              data.paidBy === 'saved_card'
                ? 'Keep this email as your receipt. Business Pro renewed automatically on the saved card. To stop it, open the plan and turn off auto-renew.'
                : 'Keep this email as your receipt. Business Pro doesn’t renew by itself unless an owner turned on auto-renew: we’ll remind you before the month ends.',
          },
          button(ctx, data.businessId, 'See the plan', 'business_pro_plan'),
        ],
        reason: 'You get this email because you paid for TipMe Business Pro.',
      },
      ctx,
    ),
});

/** 7 days before a month ends, once, to every owner, unless it renews by itself. */
export const businessProReminder = defineMailType({
  id: 'business_pro_reminder',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      ...business,
      endsOn: date,
      graceEndsOn: date,
      /** The server's current price for a new month; absent if none is set. */
      priceMinor: kobo.optional(),
      freeLimits,
    })
    .strict(),
  sample: {
    ...SAMPLE,
    endsOn: '22 January 2027',
    graceEndsOn: '25 January 2027',
    priceMinor: '500000' as string | undefined,
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: 'Your Business Pro month ends soon',
        heading: 'Business Pro ends soon',
        preheader: 'Renew to keep adding staff and locations.',
        blocks: [
          {
            kind: 'text',
            text: `Business Pro for ${data.businessName} ends on ${data.endsOn}. Renew to keep it, with no gap.`,
          },
          ...(data.priceMinor
            ? [
                {
                  kind: 'text' as const,
                  text: `A new month is ${naira(data.priceMinor)}, paid by card or bank transfer through our payment partner.`,
                },
              ]
            : []),
          {
            kind: 'quiet',
            text: `If you don’t renew, the business keeps Business Pro until ${data.graceEndsOn}, then moves to Business Free. Nothing is deleted, and nobody is removed.`,
          },
          ...(data.freeLimits
            ? whoTakesTips(data.businessName, data.freeLimits)
            : []),
          button(
            ctx,
            data.businessId,
            'Renew Business Pro',
            'renew_business_pro',
          ),
        ],
        reason: REASON,
      },
      ctx,
    ),
});

/** The saved card was refused: nothing was taken, and it isn't tried again for this month. */
export const businessProRenewalFailed = defineMailType({
  id: 'business_pro_renewal_failed',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({ ...business, endsOn: date, graceEndsOn: date, freeLimits })
    .strict(),
  sample: {
    ...SAMPLE,
    endsOn: '22 January 2027',
    graceEndsOn: '25 January 2027',
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Your Business Pro didn’t renew',
        heading: 'Business Pro didn’t renew',
        preheader: 'The saved card didn’t go through. Renew to keep it.',
        blocks: [
          {
            kind: 'text',
            text: `We tried to renew Business Pro for ${data.businessName} on the saved card, but the payment didn’t go through. The month ends on ${data.endsOn}.`,
          },
          {
            kind: 'quiet',
            text: `Any owner can renew by card or bank transfer. If nobody does, the business keeps Business Pro until ${data.graceEndsOn}, then moves to Business Free. Nothing is deleted. We won’t try the card again for this month.`,
          },
          ...(data.freeLimits
            ? whoTakesTips(data.businessName, data.freeLimits)
            : []),
          button(
            ctx,
            data.businessId,
            'Renew Business Pro',
            'renew_business_pro',
          ),
        ],
        reason: REASON,
      },
      ctx,
    ),
});

/** The month and its grace are over: the business is on Business Free, and keeps everyone. */
export const businessProEnded = defineMailType({
  id: 'business_pro_ended',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      ...business,
      /** How many staff and open locations the business has now. */
      staff: count,
      locations: count,
      /** Business Free's limits. */
      staffLimit: count,
      locationLimit: count,
      freeLimits,
    })
    .strict(),
  sample: {
    ...SAMPLE,
    staff: 8,
    locations: 2,
    staffLimit: 3,
    locationLimit: 1,
  },
  render: (data, ctx) => {
    const limits = data.freeLimits;
    const over =
      data.staff > data.staffLimit || data.locations > data.locationLimit
        ? `${data.businessName} has ${staffWords(data.staff)} and ${locationWords(data.locations)}. Nobody is removed and every code still works, but nobody new can be added while it is over Business Free’s ${staffWords(data.staffLimit)} and ${locationWords(data.locationLimit)}.`
        : `Business Free has room for ${staffWords(data.staffLimit)} and ${locationWords(data.locationLimit)}.`;
    return letter(
      {
        tone: 'ink',
        subject: 'Your business is on Business Free now',
        heading: 'Business Pro has ended',
        preheader: limits
          ? 'Nothing is deleted. See who can take tips.'
          : 'Nothing is deleted, and tips carry on as before.',
        blocks: [
          {
            kind: 'text',
            text: `Business Pro for ${data.businessName} has ended, so it is on Business Free now.${limits ? '' : ' Tips carry on as before.'}`,
          },
          ...(limits
            ? whoTakesTips(data.businessName, limits)
            : [{ kind: 'text' as const, text: over }]),
          {
            kind: 'quiet',
            text: 'Nothing is deleted, and it all comes back when an owner renews.',
          },
          button(
            ctx,
            data.businessId,
            'Go back to Business Pro',
            'back_to_business_pro',
          ),
        ],
        reason:
          'You get this email because you own a business that was on TipMe Business Pro until today.',
      },
      ctx,
    );
  },
});

/** A new price, to owners of a business that renews by itself, before it is charged. */
export const businessProPriceNotice = defineMailType({
  id: 'business_pro_price_notice',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      ...business,
      fromMinor: kobo,
      toMinor: kobo,
      /** The next automatic charge: a day before the paid months end. */
      renewsOn: date,
    })
    .strict(),
  sample: {
    ...SAMPLE,
    fromMinor: '500000',
    toMinor: '650000',
    renewsOn: '21 January 2027',
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'The price of Business Pro is changing',
        heading: 'A new price for Business Pro',
        preheader: 'It starts with your next renewal.',
        blocks: [
          {
            kind: 'text',
            text: `A month of Business Pro was ${naira(data.fromMinor)} and is now ${naira(data.toMinor)}. The time ${data.businessName} has already paid for doesn’t change.`,
          },
          {
            kind: 'text',
            text: `The saved card is next charged on ${data.renewsOn}, at ${naira(data.toMinor)}.`,
          },
          {
            kind: 'quiet',
            text: 'If you’d rather not renew, open the plan and turn off auto-renew before then.',
          },
          button(ctx, data.businessId, 'See the plan', 'business_pro_plan'),
        ],
        reason: REASON,
      },
      ctx,
    ),
});

/**
 * To owners of a business whose Business Pro had already ended when Business Free's limits were
 * switched on, or ended with no notice (a refund): 7 days before the limits start.
 */
export const businessFreeLimitStarting = defineMailType({
  id: 'business_free_limit_starting',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      ...business,
      startsOn: date,
      staffLimit: count,
      locationLimit: count,
    })
    .strict(),
  sample: {
    ...SAMPLE,
    startsOn: '5 January 2027',
    staffLimit: 3,
    locationLimit: 1,
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Choose who takes tips at your business',
        heading: 'Choose who takes tips',
        preheader: 'Not everyone can take tips there for much longer.',
        blocks: [
          {
            kind: 'text',
            text: `Business Pro for ${data.businessName} has ended, so it is on Business Free.`,
          },
          ...whoTakesTips(data.businessName, data),
          {
            kind: 'quiet',
            text: 'Everyone can take tips there again as soon as an owner renews.',
          },
          button(
            ctx,
            data.businessId,
            'Choose who takes tips',
            'choose_who_takes_tips',
          ),
        ],
        reason:
          'You get this email because you own a business that was on TipMe Business Pro.',
      },
      ctx,
    ),
});

// To the person: before their tips at one place pause (or that they won't after all), when they are
// paused and when they are back. Never why: the
// business's plan is the business's own.
const place = {
  businessName: z.string().min(1).max(80),
  locationName: z.string().min(1).max(60),
};
const PLACE_SAMPLE = {
  businessName: 'The Yellow Chilli',
  locationName: 'Victoria Island',
};
const WORK_REASON =
  'You get this email because you are on this business’s team on TipMe.';

export const businessTipsPausing = defineMailType({
  id: 'business_tips_pausing',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object({ ...place, startsOn: date }).strict(),
  sample: { ...PLACE_SAMPLE, startsOn: '5 January 2027' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Your tips at a business will pause soon',
        heading: 'Your tips there will pause soon',
        preheader: 'Your own TipMe page will still take tips.',
        blocks: [
          {
            kind: 'text',
            text: `From ${data.startsOn}, tips to you at ${data.businessName}, ${data.locationName} will be paused. Your code there works until then, and you’re still on the team.`,
          },
          {
            kind: 'text',
            text: 'Your own TipMe page takes tips as always, and money you have received is still yours.',
          },
          {
            kind: 'quiet',
            text: 'We’ll email you if this changes. Questions? Ask the business.',
          },
          {
            kind: 'button',
            label: 'Open your work page',
            href: mailLink(ctx, '/dashboard/work', 'tips_pausing'),
          },
        ],
        reason: WORK_REASON,
      },
      ctx,
    ),
});

export const businessTipsNotPausing = defineMailType({
  id: 'business_tips_not_pausing',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object(place).strict(),
  sample: PLACE_SAMPLE,
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: 'Your tips at a business carry on',
        heading: 'Your tips there carry on',
        preheader: 'The pause we told you about is off.',
        blocks: [
          {
            kind: 'text',
            text: `Tips to you at ${data.businessName}, ${data.locationName} won’t be paused after all. Your code there keeps working.`,
          },
          {
            kind: 'button',
            label: 'Open your work page',
            href: mailLink(ctx, '/dashboard/work', 'tips_not_pausing'),
          },
        ],
        reason: WORK_REASON,
      },
      ctx,
    ),
});

export const businessTipsPaused = defineMailType({
  id: 'business_tips_paused',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object(place).strict(),
  sample: PLACE_SAMPLE,
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Your tips at a business are paused',
        heading: 'Your tips there are paused',
        preheader: 'Your own TipMe page still takes tips.',
        blocks: [
          {
            kind: 'text',
            text: `Tips to you at ${data.businessName}, ${data.locationName} are paused for now, so your code there doesn’t take tips. You’re still on the team.`,
          },
          {
            kind: 'text',
            text: 'Your own TipMe page takes tips as always, and money you have received is still yours.',
          },
          {
            kind: 'quiet',
            text: 'We’ll email you when tips there are back. Questions? Ask the business.',
          },
          {
            kind: 'button',
            label: 'Open your work page',
            href: mailLink(ctx, '/dashboard/work', 'tips_paused'),
          },
        ],
        reason: WORK_REASON,
      },
      ctx,
    ),
});

export const businessTipsResumed = defineMailType({
  id: 'business_tips_resumed',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object(place).strict(),
  sample: PLACE_SAMPLE,
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: 'You can take tips at a business again',
        heading: 'Your tips there are back',
        preheader: 'Your code there takes tips again.',
        blocks: [
          {
            kind: 'text',
            text: `Tips to you at ${data.businessName}, ${data.locationName} are back on. Your code there works again, and you can start a shift.`,
          },
          {
            kind: 'button',
            label: 'Open your work page',
            href: mailLink(ctx, '/dashboard/work', 'tips_resumed'),
          },
        ],
        reason: WORK_REASON,
      },
      ctx,
    ),
});
