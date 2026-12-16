import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';

/**
 * Partner event gaps (spec 2026-12-11): the payment partner rejected the person's payout bank
 * account, so they add another. Sent once per bank, whichever path learnt it. It says what the in-app
 * notice says (PAYOUT_BANK_REJECTED_NOTICE) and names no bank, number, name or partner.
 */
export const payoutBankRejected = defineMailType({
  id: 'payout_bank_rejected',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object({ firstName: z.string().min(1).max(80) }).strict(),
  sample: { firstName: 'Ada' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Your bank account wasn’t accepted',
        heading: `${data.firstName}, your bank account wasn’t accepted`,
        preheader: 'Add another account to withdraw.',
        blocks: [
          {
            kind: 'text',
            text: 'Our payment partner can’t pay to this account. Please add another.',
          },
          {
            kind: 'button',
            label: 'Add another account',
            href: mailLink(
              ctx,
              '/dashboard/settings#get-paid',
              'payout_bank_rejected',
            ),
          },
          {
            kind: 'quiet',
            text: 'If you have a question about this, contact support@usetipme.xyz.',
          },
        ],
        reason:
          'You get this email when the bank account on your TipMe account can’t be paid to.',
      },
      ctx,
    ),
});
