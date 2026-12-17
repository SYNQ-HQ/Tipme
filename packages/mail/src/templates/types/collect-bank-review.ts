import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';

/**
 * TipMe's own bank-name check (spec 2026-12-09 §3.5): the name on the recipient's bank account only
 * partly matches their legal name, or couldn't be read, so staff check it by hand and their
 * withdrawals wait. It names no bank, number, name or partner.
 */
export const collectBankReview = defineMailType({
  id: 'collect_bank_review',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object({ firstName: z.string().min(1).max(80) }).strict(),
  sample: { firstName: 'Ada' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'We’re checking your bank details',
        heading: `${data.firstName}, we’re checking your bank details`,
        preheader: 'Withdrawals wait until we’re done.',
        blocks: [
          {
            kind: 'text',
            text: 'We’re checking your bank details by hand. Withdrawals wait until we’re done. We’ll tell you when it’s done.',
          },
          {
            kind: 'button',
            label: 'Go to your dashboard',
            href: mailLink(ctx, '/dashboard', 'collect_bank_review'),
          },
          {
            kind: 'quiet',
            text: 'If you didn’t add these bank details, contact support@usetipme.xyz now.',
          },
        ],
        reason:
          'You get this email when we check the bank details on your TipMe account by hand.',
      },
      ctx,
    ),
});
