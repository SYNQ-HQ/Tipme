import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';

/**
 * TipMe's own bank-name check (spec 2026-12-09 §3.4): staff couldn't match the recipient's bank
 * account to their legal name, so it was removed and they add one in their name. Sent once per
 * decision. It names no bank, number, name or partner.
 */
export const collectBankRefused = defineMailType({
  id: 'collect_bank_refused',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object({ firstName: z.string().min(1).max(80) }).strict(),
  sample: { firstName: 'Ada' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Add a bank account in your name',
        heading: `${data.firstName}, add a bank account in your name`,
        preheader: 'Add an account in your name to withdraw.',
        blocks: [
          {
            kind: 'text',
            text: 'We couldn’t match this bank account to your name, so we removed it. Add an account in your name to withdraw.',
          },
          {
            kind: 'button',
            label: 'Add bank account',
            href: mailLink(ctx, '/dashboard/withdraw', 'collect_bank_refused'),
          },
          {
            kind: 'quiet',
            text: 'If you have a question about this, contact support@usetipme.xyz.',
          },
        ],
        reason:
          'You get this email when we remove the bank account on your TipMe account.',
      },
      ctx,
    ),
});
