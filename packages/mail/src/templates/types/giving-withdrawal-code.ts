import { z } from 'zod';
import { naira } from '../money.js';
import { codeMailAbout } from './sign-in-code.js';

/**
 * The code an owner or an allowed HQ admin types to confirm an organisation's withdrawal. It names
 * the amount, so someone asked to read out a code can tell what it would do.
 */
export const givingWithdrawalCode = codeMailAbout({
  id: 'giving_withdrawal_code',
  subject: 'Confirm your organisation’s withdrawal',
  heading: 'Confirm the withdrawal',
  schema: z
    .object({
      code: z.string().regex(/^\d{6}$/),
      // Optional: an email queued before 28 Dec 2026 has the code alone.
      amountMinor: z
        .string()
        .regex(/^\d{1,15}$/)
        .optional(),
      organisation: z.string().trim().min(1).max(200).optional(),
    })
    .strict(),
  sample: {
    code: '482915',
    amountMinor: '5000000',
    organisation: 'Grace Chapel',
  },
  intro: ({ amountMinor, organisation }) =>
    `Enter this code to confirm a withdrawal${amountMinor ? ` of ${naira(amountMinor)}` : ''} from ${organisation ? `${organisation}’s` : 'your organisation’s'} TipMe balance.`,
  reason: () =>
    'You get this email because someone asked to withdraw money for an organisation you manage on TipMe. If it wasn’t you, don’t share this code, and contact support@usetipme.xyz straight away.',
});
