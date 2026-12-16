import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter } from '../layout.js';

// Giving phase 2, slice 2: TipMe changed how an organisation's gifts reach it. The words mirror
// `GIVING_ROUTE_COPY.notices` (@tipme/contracts, which this package doesn't depend on); the database
// and mail tests hold them equal. Never the payment partner's name, and nothing implying a licence,
// approval or protection.

const titleOf = (name: string, route: 'direct' | 'collect') =>
  route === 'direct'
    ? `${name} now receives gifts into its own account with our payment partner`
    : `${name} now receives gifts through TipMe`;

const BODY =
  'New gifts go this way from now. Gifts already started finish the way they began.';

/** The organisation's owner hears of a switch (`giving_route.switch`). One per switch. */
export const givingRouteSwitched = defineMailType({
  id: 'giving_route_switched',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      organisationName: z.string().min(1).max(80),
      route: z.enum(['direct', 'collect']),
    })
    .strict(),
  sample: { organisationName: 'Grace Assembly', route: 'direct' as const },
  render: (data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: titleOf(data.organisationName, data.route),
        preheader: 'Open your Giving page to see how gifts reach you.',
        heading: 'How gifts reach you has changed',
        blocks: [
          { kind: 'text', text: titleOf(data.organisationName, data.route) },
          { kind: 'text', text: BODY },
          {
            kind: 'button',
            label: 'Open your Giving page',
            href: mailLink(ctx, '/dashboard/giving', 'giving_route_switched'),
          },
        ],
        reason:
          'You get this email because you own an organisation on TipMe Giving.',
      },
      ctx,
    ),
});
