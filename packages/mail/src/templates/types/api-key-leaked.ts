import { z } from 'zod';
import { defineMailType } from '../define.js';
import { letter } from '../layout.js';

/**
 * Public API step 10: GitHub found one of the owner's TipMe secret keys in public. A live key was
 * revoked the moment GitHub told us; a test key keeps working (no real money) and the owner is asked
 * to roll it. Names the key by its name, mode and last four, never the key; the address is the public
 * one GitHub sent.
 */
export const apiKeyLeaked = defineMailType({
  id: 'api_key_leaked',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z
    .object({
      name: z.string().min(1).max(60),
      mode: z.enum(['test', 'live']),
      last4: z.string().regex(/^[0-9A-Za-z]{4}$/),
      revoked: z.boolean(),
      url: z
        .string()
        .max(2048)
        .regex(/^https:\/\//)
        .nullable(),
    })
    .strict(),
  sample: {
    name: 'Shop server',
    mode: 'live',
    last4: 'h3Kd',
    revoked: true,
    url: 'https://github.com/example-dev/shop/blob/main/.env',
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: data.revoked
          ? 'Your secret API key was found in public, so we revoked it'
          : 'Your test secret API key was found in public',
        heading: data.revoked
          ? 'We revoked a key that leaked'
          : 'Roll a test key that leaked',
        preheader: data.revoked
          ? 'It stopped working at once. Make a new key under Developers.'
          : 'It still works. Roll it under Developers.',
        blocks: [
          {
            kind: 'text',
            text: `GitHub told us your ${data.mode} secret key “${data.name}”, ending ${data.last4}, is in a public place${data.url ? `: ${data.url}` : ''}.`,
          },
          {
            kind: 'text',
            text: data.revoked
              ? 'We revoked it at once, so nobody can use it. Make a new key under Developers, API keys, put it in your server’s settings, and take the old one out of the code.'
              : 'A test key never touches real money, so it still works. Roll it under Developers, API keys, and take it out of the code.',
          },
        ],
        reason:
          'You get this email when one of your TipMe secret API keys is found in public.',
      },
      ctx,
    ),
});
