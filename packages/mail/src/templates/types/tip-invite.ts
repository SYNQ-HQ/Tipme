import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';
import { naira } from '../money.js';

/**
 * To someone without an account who made an invite and asked to be told once (owner, 28 Dec 2026): the
 * person they invited has a page. The address is deleted from the invite as this is queued, and from the
 * queue once it is sent, so the last line is true. No money was taken, and it says so.
 */
export const tipInviteReady = defineMailType({
  id: 'tip_invite_ready',
  category: 'account',
  sender: 'notifications',
  preference: null,
  tracking: false,
  schema: z
    .object({
      /** The invited person's name as the supporter wrote it, short enough for a button. */
      name: z.string().min(1).max(60),
      /** Kobo, an integer string in whole naira. */
      amount: z.string().regex(/^[1-9]\d*00$/),
      handle: z.string().regex(/^[a-z0-9_]{3,30}$/),
    })
    .strict(),
  sample: { name: 'Tola', amount: '500000', handle: 'tola' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: `${data.name}’s page is ready`,
        preheader: 'You asked us to tell you once.',
        heading: `${data.name} is on TipMe now`,
        blocks: [
          {
            kind: 'text',
            text: `You said you’d like to tip them ${naira(data.amount)}. You can do it from their page.`,
          },
          {
            kind: 'button',
            label: `Go to ${data.name}’s page`,
            href: mailLink(
              ctx,
              `/@${data.handle}?amount=${data.amount.slice(0, -2)}`,
              'tip_invite_ready',
            ),
          },
          {
            kind: 'quiet',
            text: 'Changed your mind? You don’t need to do anything. Nothing was charged.',
          },
        ],
        reason:
          'We sent this once because you asked us to, and we’ve deleted your email from this invite.',
      },
      ctx,
    ),
});
