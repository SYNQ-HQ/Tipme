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
  schema: z.object({ ...business, endsOn: date, graceEndsOn: date }).strict(),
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

const staffWords = (n: number) => `${n} staff`;
const locationWords = (n: number) =>
  `${n} ${n === 1 ? 'location' : 'locations'}`;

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
    const over =
      data.staff > data.staffLimit || data.locations > data.locationLimit
        ? `${data.businessName} has ${staffWords(data.staff)} and ${locationWords(data.locations)}. Nobody is removed and every code still works, but nobody new can be added while it is over Business Free’s ${staffWords(data.staffLimit)} and ${locationWords(data.locationLimit)}.`
        : `Business Free has room for ${staffWords(data.staffLimit)} and ${locationWords(data.locationLimit)}.`;
    return letter(
      {
        tone: 'ink',
        subject: 'Your business is on Business Free now',
        heading: 'Business Pro has ended',
        preheader: 'Nothing is deleted, and tips carry on as before.',
        blocks: [
          {
            kind: 'text',
            text: `Business Pro for ${data.businessName} has ended, so it is on Business Free now. Tips carry on as before.`,
          },
          { kind: 'text', text: over },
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
