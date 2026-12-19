import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';

/**
 * You collect (plan Task 13, ruling P12, spec §10 "Verified"): our payment partner matched the
 * recipient's name with their bank's, and the account can receive. Sent once, when the bank details
 * are verified. It names no bank, number or name. Its words are COLLECT_COPY.verified (@tipme/contracts;
 * this package doesn't depend on it, apps/web/test/money-words-screens.test.mjs keeps them equal):
 * not the old wording, which read as money already going to the bank (flow fixes #10).
 */
export const collectVerified = defineMailType({
  id: 'collect_verified',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object({ firstName: z.string().min(1).max(80) }).strict(),
  sample: { firstName: 'Ada' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: 'Your bank account is verified',
        heading: `${data.firstName}, you're all set`,
        preheader:
          'Your tips are arriving, and you can withdraw them once they’re ready.',
        blocks: [
          {
            kind: 'text',
            text: 'You’re all set. Your tips are arriving, and you can withdraw them once they’re ready.',
          },
          {
            kind: 'button',
            label: 'Go to your dashboard',
            href: mailLink(ctx, '/dashboard', 'collect_verified'),
          },
          {
            kind: 'quiet',
            text: 'If you didn’t add this bank account, contact support@usetipme.xyz now.',
          },
        ],
        reason:
          'You get this email when the bank account on your TipMe account is verified.',
      },
      ctx,
    ),
});
