import { z } from 'zod';
import { dayMonth } from '../dates.js';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';
import { naira } from '../money.js';

/**
 * Staff offered someone on an older account a move to You collect (board batch 50, owner 1 Jan 2027).
 * Sent once, when a second person approves it. Someone whose page nobody can tip today reads that, not
 * that their supporters are sent elsewhere.
 */
export const collectMoveOffer = defineMailType({
  id: 'collect_move_offer',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z.object({ takingTips: z.boolean(), lastDay: z.iso.date() }).strict(),
  sample: { takingTips: true, lastDay: '2027-01-15' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: data.takingTips
          ? 'Make it easier to tip you'
          : 'Start taking tips on your page',
        heading: 'Let supporters pay right on your page',
        preheader: 'Supporters can pay right on your page.',
        blocks: [
          {
            kind: 'text',
            text: data.takingTips
              ? 'Today your supporters are sent to another site to pay you. Now they can pay on your TipMe page instead, and your page won’t stop when your account needs more details.'
              : 'Nobody can tip you on your page right now. Add your bank account and supporters can pay there, and your page won’t stop when your account needs more details.',
          },
          {
            kind: 'text',
            text: 'Your page, link, QR code and fee stay the same.',
          },
          {
            kind: 'button',
            label: 'See how',
            href: mailLink(ctx, '/dashboard/collecting', 'collect_move_offer'),
          },
          {
            kind: 'quiet',
            text: `You can set it up until ${dayMonth(data.lastDay)}.`,
          },
        ],
        reason: 'You get this because you have a TipMe page.',
      },
      ctx,
    ),
});

/**
 * They moved and their bank is verified. It goes in place of `collect_verified`, so one thing happening
 * is one email. The wait and the amount are the settings in force.
 */
export const collectMoveDone = defineMailType({
  id: 'collect_move_done',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      allowanceMinor: z.string().regex(/^[0-9]{1,12}$/),
      waitHours: z.int().min(0).max(1000),
    })
    .strict(),
  sample: { allowanceMinor: '5000000', waitHours: 24 },
  render: (data, ctx) => {
    const wait = `${data.waitHours} ${data.waitHours === 1 ? 'hour' : 'hours'} after they’re received`;
    const first = BigInt(data.allowanceMinor) > 0n;
    return letter(
      {
        tone: 'purple',
        subject: 'New tips are now collected by TipMe',
        heading: 'You’re all set',
        preheader: 'Here’s what that means for withdrawing.',
        blocks: [
          {
            kind: 'text',
            text: `New tips are collected by TipMe. ${
              data.waitHours === 0
                ? 'Tips arrive straight away.'
                : first
                  ? `The first ${naira(data.allowanceMinor)} arrives straight away. After that, tips arrive ${wait}.`
                  : `Tips arrive ${wait}.`
            }`,
          },
          {
            kind: 'button',
            label: 'Go to Home',
            href: mailLink(ctx, '/dashboard', 'collect_move_done'),
          },
          {
            kind: 'quiet',
            text: 'If this wasn’t you, write to support@usetipme.xyz straight away.',
          },
        ],
        reason:
          'You get this email because you moved how your tips are collected.',
      },
      ctx,
    );
  },
});
