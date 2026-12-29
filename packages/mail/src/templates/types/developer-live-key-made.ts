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
      // Step 8, fix round 1 (I-1): an app's client secret made or rolled, or the owner's own app
      // given live access (`last4` is then the client id's last four).
      how: z.enum([
        'made',
        'rolled',
        'app_secret_made',
        'app_secret_rolled',
        'app_live_access',
        // Fix round 2: an app's live webhook address added or changed (`host` is its host only).
        'app_webhook_live',
        // The account's own live webhook added, moved or given a new secret (`host` is its host only).
        'webhook_made',
        'webhook_moved',
        'webhook_rolled',
      ]),
      host: z
        .string()
        .regex(/^[a-z0-9.-]{1,253}$/i)
        .optional(),
    })
    .strict(),
  sample: { name: 'Shop server', last4: 'h3Kd', how: 'made' },
  render: (data, ctx) => {
    const app = data.how.startsWith('app_');
    const webhook = data.how.startsWith('webhook_');
    const host = data.host ?? 'a new address';
    const words: Record<typeof data.how, string> = {
      made: `A live API key “${data.name}”, ending ${data.last4}, was made on your TipMe account.`,
      rolled: `A live API key “${data.name}” was rolled on your TipMe account. The new key ends ${data.last4}.`,
      app_secret_made: `A client secret for your app “${data.name}”, ending ${data.last4}, was made on your TipMe account. It works for live connections.`,
      app_secret_rolled: `The client secret for your app “${data.name}” was rolled on your TipMe account. The new secret ends ${data.last4}.`,
      app_live_access: `Your app “${data.name}” was given access to your live account on TipMe.`,
      app_webhook_live: `The live webhook address for your app “${data.name}” was set to ${data.host ?? 'a new address'} on your TipMe account. Your connected accounts’ live events now go there.`,
      webhook_made: `A live webhook to ${host} was added on your TipMe account. Your live events now go there.`,
      webhook_moved: `A live webhook on your TipMe account was changed to ${host}. Your live events now go there.`,
      webhook_rolled: `The signing secret of your live webhook to ${host} was rolled on your TipMe account. The new secret ends ${data.last4}.`,
    };
    return letter(
      {
        tone: 'ink',
        subject:
          data.how === 'app_live_access'
            ? 'An app was given live access to your account'
            : data.how === 'app_webhook_live'
              ? 'A live webhook address was set on your app'
              : webhook
                ? 'A live webhook changed on your account'
                : app
                  ? 'A live app secret was made on your account'
                  : 'A new live API key was made on your account',
        heading:
          data.how === 'app_live_access'
            ? 'Live access for your app'
            : data.how === 'app_webhook_live'
              ? 'A new live webhook address'
              : webhook
                ? 'A live webhook changed'
                : app
                  ? 'A new app secret'
                  : 'A new live API key',
        preheader: webhook
          ? 'If it wasn’t you, delete it now.'
          : 'If it wasn’t you, revoke it now.',
        blocks: [
          { kind: 'text', text: words[data.how] as string },
          {
            kind: 'text',
            text: webhook
              ? 'If this wasn’t you, delete it now under Developers, Webhooks, and contact support@usetipme.xyz straight away.'
              : app
                ? data.how === 'app_webhook_live'
                  ? 'If this wasn’t you, change the address back or delete the app now under Developers, Apps, and contact support@usetipme.xyz straight away.'
                  : 'If this wasn’t you, roll the secret or delete the app now under Developers, Apps, revoke the connection under Settings, Connected apps, and contact support@usetipme.xyz straight away.'
                : 'If this wasn’t you, revoke it now under Developers, API keys, and contact support@usetipme.xyz straight away.',
          },
        ],
        reason: webhook
          ? 'You get this email each time a live webhook is added, its address changes or its secret is rolled on your TipMe account.'
          : app
            ? 'You get this email each time an app secret is made or rolled, an app’s live webhook address is set, or your own app gets live access, on your TipMe account.'
            : 'You get this email each time a live API key is made or rolled on your TipMe account.',
      },
      ctx,
    );
  },
});
