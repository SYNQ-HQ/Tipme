import { z } from 'zod';
import { defineMailType } from '../define.js';
import { letter } from '../layout.js';

/**
 * Public API step 10 (decision 3): TipMe staff revoked one of the owner's API keys. Always sent, with
 * the staff member's words. Names the key by its name, mode and last four, never the key.
 */
export const apiKeyRevokedByStaff = defineMailType({
  id: 'api_key_revoked_by_staff',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z
    .object({
      name: z.string().min(1).max(60),
      mode: z.enum(['test', 'live']),
      last4: z.string().regex(/^[0-9A-Za-z]{4}$/),
      reason: z.string().min(1).max(500),
    })
    .strict(),
  sample: {
    name: 'Shop server',
    mode: 'live',
    last4: 'h3Kd',
    reason: 'The key was in a screenshot posted on a public forum.',
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'TipMe revoked one of your API keys',
        heading: 'One of your API keys was revoked',
        preheader:
          'It stopped working at once. Make a new key under Developers.',
        blocks: [
          {
            kind: 'text',
            text: `TipMe staff revoked your ${data.mode} key “${data.name}”, ending ${data.last4}. It stopped working at once.`,
          },
          { kind: 'text', text: `Why: ${data.reason}` },
          {
            kind: 'text',
            text: 'A revoked key can’t be turned back on. Make a new key under Developers, API keys, and reply to this email if something looks wrong.',
          },
        ],
        reason:
          'You get this email when TipMe staff revoke one of your API keys.',
      },
      ctx,
    ),
});
