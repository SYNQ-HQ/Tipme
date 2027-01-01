import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';

/** The bell's words (BUSINESS_NAME_NOTICES and BUSINESS_NAME_REFUSALS in @tipme/contracts). */
const WHY = {
  other_business: 'It looks like another business’s name.',
  not_yours: 'It doesn’t look like your business’s name.',
  not_allowed: 'It has words we can’t show.',
};

/**
 * What staff decided about a business's new name (ADR-0030), to each of its owners. It answers something
 * they asked for, so it can't be turned off. The name itself is never in the subject or the preview line.
 */
export const businessNameDecided = defineMailType({
  id: 'business_name_decided',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      businessId: z.uuid(),
      newName: z.string().min(1).max(80),
      /** Which of our reasons it was refused for; null when it was approved. */
      refusal: z
        .enum(['other_business', 'not_yours', 'not_allowed'])
        .nullable(),
      /** Its bank was checked against the old name, so it is added again before money leaves. */
      bankAgain: z.boolean(),
    })
    .strict(),
  sample: {
    businessId: '0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90',
    newName: 'Mama Put Kitchen',
    refusal: null,
    bankAgain: false,
  },
  render: (data, ctx) =>
    letter(
      {
        tone: data.refusal ? 'ink' : 'purple',
        subject: data.refusal
          ? 'Your new business name wasn’t approved'
          : 'Your business has its new name',
        heading: data.refusal
          ? `“${data.newName}” wasn’t approved`
          : `Your business is now called ${data.newName}`,
        preheader: data.refusal
          ? 'See why, and try another.'
          : 'Customers see it now.',
        blocks: [
          {
            kind: 'text',
            text: data.refusal
              ? `${WHY[data.refusal]} This didn’t use one of your 3 changes.`
              : `Customers see it now. Your address and printed codes still work.${data.bankAgain ? ' Add your bank account again before you withdraw, so we can check it.' : ''}`,
          },
          {
            kind: 'button',
            label: data.refusal ? 'Try another name' : 'Open your business',
            href: mailLink(
              ctx,
              `/dashboard/business?business=${data.businessId}#details`,
              'business_name_decided',
            ),
          },
        ],
        reason: 'You get this email because you own this business on TipMe.',
      },
      ctx,
    ),
});
