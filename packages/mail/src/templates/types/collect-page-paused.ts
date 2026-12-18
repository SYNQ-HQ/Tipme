import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';

/**
 * You collect (S4, owner 18 Dec 2026): the recipient's page has paused new tips (the holding cap,
 * by amount or days) because no bank account is verified. Sent once when it pauses (`paused`), then
 * once a week while it stays paused (`still_paused`), and never after verification. The words are
 * the dashboard to-do's; like the collect reminders, it names no amount, date or partner.
 */
export const collectPagePaused = defineMailType({
  id: 'collect_page_paused',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      firstName: z.string().min(1).max(80),
      kind: z.enum(['paused', 'still_paused']),
    })
    .strict(),
  sample: { firstName: 'Ada', kind: 'paused' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject:
          data.kind === 'paused'
            ? 'Your page has paused tips'
            : 'Your page still has paused tips',
        heading: `${data.firstName}, add your bank account`,
        preheader: 'Add your bank account to start taking tips again.',
        blocks: [
          {
            kind: 'text',
            text: 'Your page has paused tips. Add your bank account to start taking tips again.',
          },
          {
            kind: 'button',
            label: 'Add bank account',
            href: mailLink(ctx, '/dashboard/withdraw', 'collect_page_paused'),
          },
          { kind: 'quiet', text: 'Use a bank account in your own name.' },
        ],
        reason:
          'You get this email while your TipMe page has paused tips until you add your bank account.',
      },
      ctx,
    ),
});
