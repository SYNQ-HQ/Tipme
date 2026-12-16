import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';
import { naira } from '../money.js';

// Giving phase 2, slice 3b: an organisation's withdrawal was paid or failed. The words mirror
// `GIVING_SETTLEMENT_COPY.withdrawalNotices` (@tipme/contracts, which this package doesn't depend
// on). Never the payment partner's name, and nothing implying a licence or approval.

const minor = z.string().regex(/^\d+$/);

const paidSchema = z
  .object({
    organisationName: z.string().min(1).max(80),
    amountMinor: minor,
    // Absent when the bank row can't be read: the mail then says nothing about digits.
    last4: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),
    organisationId: z.string().uuid().optional(),
  })
  .strict();

const failedSchema = z
  .object({
    organisationName: z.string().min(1).max(80),
    amountMinor: minor,
    organisationId: z.string().uuid().optional(),
  })
  .strict();

const settlementPath = (organisationId: string | undefined) =>
  organisationId
    ? `/dashboard/giving/settlement?org=${encodeURIComponent(organisationId)}`
    : '/dashboard/giving/settlement';

const REASON =
  'You get this email for each withdrawal from an organisation you manage on TipMe Giving.';

/** The owner, and the admin who asked, hear a withdrawal was paid. */
export const givingWithdrawalPaid = defineMailType({
  id: 'giving_withdrawal_paid',
  category: 'transactional',
  sender: 'payments',
  preference: null,
  schema: paidSchema,
  sample: {
    organisationName: 'Grace Assembly',
    amountMinor: '10000000',
    last4: '1234',
    organisationId: '01a18300-0000-7000-8000-00000000c0f1',
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        poster: { amount: naira(data.amountMinor) },
        // The bank's last digits belong in the body, not the subject.
        subject: 'Your organisation’s TipMe withdrawal is on its way',
        heading: 'Your withdrawal is on its way',
        preheader: 'Open TipMe to see your payouts.',
        blocks: [
          {
            kind: 'text',
            text: `${naira(data.amountMinor)} is on its way to your bank${data.last4 ? ` ending ${data.last4}` : ''}. ${data.organisationName}’s withdrawal was confirmed by our payment partner.`,
          },
          {
            kind: 'button',
            label: 'See your payouts',
            href: mailLink(
              ctx,
              settlementPath(data.organisationId),
              'giving_withdrawal_paid',
            ),
          },
        ],
        reason: REASON,
      },
      ctx,
    ),
});

/** The same two people hear a withdrawal didn't go through. */
export const givingWithdrawalFailed = defineMailType({
  id: 'giving_withdrawal_failed',
  category: 'transactional',
  sender: 'payments',
  preference: null,
  schema: failedSchema,
  sample: {
    organisationName: 'Grace Assembly',
    amountMinor: '10000000',
    organisationId: '01a18300-0000-7000-8000-00000000c0f1',
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        poster: { amount: naira(data.amountMinor) },
        subject: `A withdrawal of ${naira(data.amountMinor)} didn’t go through`,
        heading: 'A withdrawal didn’t go through',
        preheader: 'The money is back in the organisation’s balance.',
        blocks: [
          {
            kind: 'text',
            text: `A withdrawal of ${naira(data.amountMinor)} didn’t go through. It’s back in ${data.organisationName}’s balance. You can try again.`,
          },
          {
            kind: 'button',
            label: 'See your payouts',
            href: mailLink(
              ctx,
              settlementPath(data.organisationId),
              'giving_withdrawal_failed',
            ),
          },
        ],
        reason: REASON,
      },
      ctx,
    ),
});
