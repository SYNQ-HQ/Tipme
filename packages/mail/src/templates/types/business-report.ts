import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';
import { monthName } from './monthly-recap.js';

/**
 * "Your November report is ready", to a business's owners on the 1st (Business Pro; ADR-0027). Counts
 * only: never an amount, a place or a person. Its own setting, `business_reports`, turns it off.
 */
export const businessReportReady = defineMailType({
  id: 'business_report_ready',
  category: 'engagement',
  sender: 'reports',
  preference: 'business_reports',
  schema: z
    .object({
      businessId: z.uuid(),
      businessName: z.string().min(1).max(80),
      month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      /** Null for one or two: the business is never told which. */
      tips: z.number().int().min(3).nullable(),
      busiest: z.string().min(1).max(60).nullable(),
      praisedFor: z.string().min(1).max(40).nullable(),
    })
    .strict(),
  sample: {
    businessId: '00000000-0000-4000-8000-000000000001',
    businessName: 'Mama Put',
    month: '2026-11',
    tips: 182 as number | null,
    busiest: 'Friday, 19:00 to 22:00' as string | null,
    praisedFor: 'Friendly' as string | null,
  },
  render: (data, ctx) => {
    const month = monthName(data.month).split(' ')[0] ?? '';
    return letter(
      {
        tone: 'purple',
        subject: `Your ${month} report is ready`,
        heading: `Your ${month} report is ready`,
        preheader: 'See how the month went.',
        blocks: [
          {
            kind: 'text',
            text: `${data.businessName}, ${monthName(data.month)}.`,
          },
          {
            kind: 'facts',
            rows: [
              {
                label: 'Tips',
                value:
                  data.tips === null
                    ? 'Fewer than 3'
                    : data.tips.toLocaleString('en-NG'),
              },
              ...(data.busiest
                ? [{ label: 'Busiest', value: data.busiest }]
                : []),
              ...(data.praisedFor
                ? [{ label: 'Most praised for', value: data.praisedFor }]
                : []),
            ],
          },
          {
            kind: 'button',
            label: 'Open the report',
            href: mailLink(
              ctx,
              `/dashboard/business?business=${data.businessId}#reports`,
              'business_report_ready',
            ),
          },
        ],
        reason:
          'You get this on the 1st because your business has Business Pro. Turn it off in the business’s Reports.',
      },
      ctx,
    );
  },
});
