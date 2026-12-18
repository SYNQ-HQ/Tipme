import { z } from 'zod';
import { defineMailType } from '../define.js';
import { letter } from '../layout.js';

/**
 * Public API step 6a (spec "Keys": a secret key sent from a browser is refused "and the owner is
 * emailed, because it has probably leaked"; owner, 18 Dec 2026). At most one a day per key. It names
 * the key by its name, mode and last four: never the key, nor where the call came from.
 */
export const apiKeyUsedInBrowser = defineMailType({
  id: 'api_key_used_in_browser',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z
    .object({
      name: z.string().min(1).max(60),
      mode: z.enum(['test', 'live']),
      last4: z.string().regex(/^[0-9A-Za-z]{4}$/),
    })
    .strict(),
  sample: { name: 'Shop server', mode: 'live', last4: 'h3Kd' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'A secret API key was used from a web browser',
        heading: 'Your secret key may have leaked',
        preheader: 'We refused the call. Roll or revoke the key.',
        blocks: [
          {
            kind: 'text',
            text: `Your ${data.mode} secret key “${data.name}”, ending ${data.last4}, was sent from a web browser. We refused the call: secret keys work only from servers.`,
          },
          {
            kind: 'text',
            text: 'If the key is in a web page or an app, anyone can copy it. Roll or revoke it now under Developers, API keys, and use a publishable key in the browser.',
          },
        ],
        reason:
          'You get this email when one of your TipMe secret API keys is used from a web browser. We send it at most once a day for each key.',
      },
      ctx,
    ),
});
