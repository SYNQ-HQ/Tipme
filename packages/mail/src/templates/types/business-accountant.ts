import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';
import { monthName } from './monthly-recap.js';
import { codeMail } from './sign-in-code.js';

/**
 * "The November report is ready", to a business's accountant on the 1st (ADR-0028). They have no
 * account, so the link says whose it is, and a code is asked for before it shows anything. The
 * business's name is never in the subject, and no figure is in the email at all.
 */
export const accountantReportReady = defineMailType({
  id: 'accountant_report_ready',
  category: 'engagement',
  sender: 'reports',
  preference: null,
  schema: z
    .object({
      linkId: z.uuid(),
      businessName: z.string().min(1).max(80),
      month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    })
    .strict(),
  sample: {
    linkId: '00000000-0000-4000-8000-000000000001',
    businessName: 'Mama Put',
    month: '2026-11',
  },
  render: (data, ctx) => {
    const title = `The ${monthName(data.month).split(' ')[0]} report is ready`;
    return letter(
      {
        tone: 'purple',
        subject: title,
        heading: title,
        preheader: `${data.businessName} shares it with you.`,
        blocks: [
          {
            kind: 'text',
            text: `${data.businessName} shares its monthly TipMe report with you.`,
          },
          {
            kind: 'button',
            label: 'Open it',
            href: mailLink(
              ctx,
              `/report/${data.linkId}`,
              'accountant_report_ready',
            ),
          },
          {
            kind: 'quiet',
            text: 'We’ll send a code to this email to check it’s you.',
          },
        ],
        reason: `You get this because ${data.businessName} added you as their accountant.`,
        settings: 'Stop these emails',
      },
      ctx,
    );
  },
});

/** The code that opens a business's reports for its accountant. */
export const businessAccountantCode = codeMail({
  id: 'business_accountant_code',
  subject: 'Your code to open the reports',
  heading: 'Open the reports',
  intro: 'Type this code on the page where you asked for it.',
  reason:
    'You get this email because someone opened a link to a business’s TipMe reports that was sent to you. If it wasn’t you, you can ignore it, and don’t share this code.',
});
