import { z } from 'zod';
import { lagosMinute } from '../dates.js';
import { defineMailType } from '../define.js';
import { letter } from '../layout.js';
import { codeMail } from './sign-in-code.js';

// The withdrawal PIN (ADR-0017). None of these ever carries the PIN itself.

const WASNT_YOU =
  'Sign in and end your other sessions in Settings, then contact support@usetipme.xyz straight away.';

/** The code a person types before a PIN is set or replaced. */
export const withdrawalPinCode = codeMail({
  id: 'withdrawal_pin_code',
  subject: 'Confirm your TipMe withdrawal PIN',
  heading: 'Set your withdrawal PIN',
  intro: 'Enter this code to set the PIN you use when you withdraw.',
  reason:
    'You get this email because someone asked to set the withdrawal PIN on your TipMe account. If it wasn’t you, don’t share this code, and contact support@usetipme.xyz straight away.',
});

/** Told every time a PIN is set or replaced. */
export const withdrawalPinChanged = defineMailType({
  id: 'withdrawal_pin_changed',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z.discriminatedUnion('how', [
    z.object({ how: z.literal('set') }).strict(),
    z
      .object({
        how: z.literal('reset'),
        /** When withdrawals open again, an ISO time; the letter prints it in Lagos time. */
        withdrawalsFrom: z.iso.datetime(),
      })
      .strict(),
  ]),
  sample: { how: 'reset', withdrawalsFrom: '2026-12-25T14:10:00.000Z' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject:
          data.how === 'set'
            ? 'Your TipMe withdrawal PIN is set'
            : 'Your TipMe withdrawal PIN was changed',
        heading:
          data.how === 'set'
            ? 'Your withdrawal PIN is set'
            : 'Your withdrawal PIN was changed',
        tag: 'safety',
        blocks: [
          {
            kind: 'text',
            text:
              data.how === 'set'
                ? 'You’ll enter it each time you withdraw. Don’t share it: TipMe staff will never ask for it.'
                : 'A new PIN was set, so withdrawals wait 24 hours. This protects your money if someone else changed it.',
          },
          ...(data.how === 'reset'
            ? [
                {
                  kind: 'facts' as const,
                  rows: [
                    {
                      label: 'Withdrawals open',
                      value: lagosMinute(data.withdrawalsFrom),
                    },
                  ],
                },
              ]
            : []),
          { kind: 'alarm', title: 'Wasn’t you?', text: WASNT_YOU },
        ],
        reason:
          'You get this email each time the withdrawal PIN on your TipMe account is set or changed.',
      },
      ctx,
    ),
});

/** Five wrong tries: withdrawals are locked until a new PIN is set. */
export const withdrawalPinLocked = defineMailType({
  id: 'withdrawal_pin_locked',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z.object({}).strict(),
  sample: {},
  render: (_data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Your TipMe withdrawals are locked',
        heading: 'Withdrawals are locked',
        tag: 'safety',
        blocks: [
          {
            kind: 'text',
            text: 'The wrong PIN was entered 5 times. Your balance is safe. Set a new PIN to withdraw again. Withdrawals open 24 hours after that.',
          },
          { kind: 'alarm', title: 'Wasn’t you?', text: WASNT_YOU },
        ],
        reason:
          'You get this email when the wrong withdrawal PIN is entered 5 times on your TipMe account.',
      },
      ctx,
    ),
});
