import { z } from 'zod';
import { defineMailType } from '../define.js';
import { letter } from '../layout.js';

/**
 * Public API step 6a (review of #542, I2): every live key made or rolled from the dashboard tells the
 * account's address, so a key made from a stolen session is seen. It names the key by its name and last
 * four: never the key.
 */
export const developerLiveKeyMade = defineMailType({
  id: 'developer_live_key_made',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z
    .object({
      name: z.string().min(1).max(60),
      last4: z.string().regex(/^[0-9A-Za-z]{4}$/),
      how: z.enum(['made', 'rolled']),
    })
    .strict(),
  sample: { name: 'Shop server', last4: 'h3Kd', how: 'made' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'A new live API key was made on your account',
        heading: 'A new live API key',
        preheader: 'If it wasn’t you, revoke it now.',
        blocks: [
          {
            kind: 'text',
            text:
              data.how === 'made'
                ? `A live API key “${data.name}”, ending ${data.last4}, was made on your TipMe account.`
                : `A live API key “${data.name}” was rolled on your TipMe account. The new key ends ${data.last4}.`,
          },
          {
            kind: 'text',
            text: 'If this wasn’t you, revoke it now under Developers, API keys, and contact support@usetipme.xyz straight away.',
          },
        ],
        reason:
          'You get this email each time a live API key is made or rolled on your TipMe account.',
      },
      ctx,
    ),
});
