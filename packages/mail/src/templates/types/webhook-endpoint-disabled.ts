import { z } from 'zod';
import { defineMailType } from '../define.js';
import { letter } from '../layout.js';

/**
 * Developer webhooks (public API step 5; spec "Webhooks", Retries): an endpoint failed every delivery
 * for three days, so TipMe turned it off. Sent once per spell. It names the endpoint's host and mode
 * only: never the path, the secret or anything from the receiver's answers.
 */
export const webhookEndpointDisabled = defineMailType({
  id: 'webhook_endpoint_disabled',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      host: z.string().min(1).max(253),
      mode: z.enum(['test', 'live']),
    })
    .strict(),
  sample: { host: 'hooks.example.com', mode: 'live' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'We turned off a webhook endpoint',
        heading: 'We turned off a webhook endpoint',
        preheader: 'It failed every delivery for three days.',
        blocks: [
          {
            kind: 'text',
            text: `Your ${data.mode} webhook endpoint at ${data.host} failed every delivery for three days, so we stopped sending to it.`,
          },
          {
            kind: 'text',
            text: 'Fix the endpoint, then turn it back on where you manage your webhooks. Events from while it was off can be read with the events API.',
          },
        ],
        reason:
          'You get this email when a webhook endpoint on your TipMe account stops working.',
      },
      ctx,
    ),
});
