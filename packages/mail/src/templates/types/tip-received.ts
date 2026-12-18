import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter, type Block } from '../layout.js';
import { naira } from '../money.js';

const minor = z.string().regex(/^\d+$/);

export const tipReceived = defineMailType({
  id: 'tip_received',
  category: 'transactional',
  sender: 'notifications',
  preference: 'notify_tip_emails',
  schema: z
    .object({
      firstName: z.string().min(1).max(80),
      netMinor: minor,
      supporterLabel: z.string().max(80).nullable(),
      pretendPayment: z.boolean(),
      // Optional: mail queued before these existed has neither.
      /** The tip has a note the recipient can read. Its words never come here. */
      hasNote: z.boolean().optional(),
      /** The policy's withdrawal minimum, passed by the trigger, never typed here. */
      minWithdrawalMinor: minor.optional(),
      /**
       * A You collect recipient with no bank saved: the email asks for the bank account, with a
       * button to Withdraw, where it is added. Sent only when true.
       */
      addBank: z.boolean().optional(),
    })
    .strict(),
  sample: {
    firstName: 'Ada',
    netMinor: '450000',
    supporterLabel: 'Tobi',
    pretendPayment: false,
    hasNote: true,
    minWithdrawalMinor: '200000',
  },
  render: (data, ctx) => {
    const tips = mailLink(ctx, '/dashboard/tips', 'see_tips');
    // Same link key as the reminder's, so both count as the one add-bank step.
    const addBank = mailLink(ctx, '/dashboard/withdraw', 'add_bank_details');
    const note = `${data.supporterLabel ?? 'Your supporter'} left you a note.`;
    const blocks: Block[] = [
      ...(data.addBank
        ? [
            {
              kind: 'text' as const,
              text: 'Add your bank account to withdraw it.',
            },
            {
              kind: 'button' as const,
              label: 'Add bank account',
              href: addBank,
            },
            // The note stays readable: a quiet way to it beside the one button.
            ...(data.hasNote
              ? [
                  {
                    kind: 'signature' as const,
                    title: 'Read it on TipMe',
                    text: note,
                    href: tips,
                  },
                ]
              : []),
            // The words of COLLECT_COPY.balanceNote (@tipme/contracts; this package doesn't depend
            // on it, apps/web/test/bank-one-step.test.mjs keeps them equal). The tip is kept for
            // them, not in a balance they can withdraw from yet.
            {
              kind: 'quiet' as const,
              text: 'Kept for you until you add your bank account.',
            },
          ]
        : [
            ...(data.hasNote ? [{ kind: 'text' as const, text: note }] : []),
            {
              kind: 'button' as const,
              label: data.hasNote ? 'Read it on TipMe' : 'See your tips',
              href: tips,
            },
            {
              kind: 'quiet' as const,
              text: `It is in your balance now.${data.minWithdrawalMinor ? ` You can withdraw from ${naira(data.minWithdrawalMinor)}.` : ''}`,
            },
          ]),
      ...(data.pretendPayment
        ? [
            {
              kind: 'quiet' as const,
              text: 'Pretend payment: no real money moved.',
            },
          ]
        : []),
    ];
    return letter(
      {
        tone: 'purple',
        // The amount is the one private detail a subject carries (owner, 5 Nov 2026).
        subject: `You got a ${naira(data.netMinor)} tip on TipMe`,
        heading: `${data.firstName}, you got a tip.`,
        // Names nobody: the preview shows on lock screens.
        // Says what the body says: with no bank the tip is kept, not in a balance.
        preheader: data.addBank
          ? 'Confirmed by our payment partner. Kept for you until you add your bank account.'
          : 'Confirmed by our payment partner. It is in your balance now.',
        slab: {
          amount: naira(data.netMinor),
          line: `From ${data.supporterLabel ?? 'Anonymous'}. Confirmed by our payment partner.`,
        },
        blocks,
        reason: 'You get this email when someone tips you on TipMe.',
      },
      ctx,
    );
  },
});
