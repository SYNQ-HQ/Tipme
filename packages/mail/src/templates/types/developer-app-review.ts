import { z } from 'zod';
import { defineMailType } from '../define.js';
import { letter } from '../layout.js';

const WORDS = {
  approved: {
    subject: (app: string) => `TipMe reviewed ${app}`,
    heading: 'Your app is reviewed',
    text: (app: string) =>
      `TipMe reviewed ${app}. Any TipMe account can now connect it, live and in test mode.`,
  },
  rejected: {
    subject: (app: string) => `TipMe didn’t accept ${app} yet`,
    heading: 'Not accepted yet',
    text: (app: string) =>
      `TipMe looked at ${app} and didn’t accept it yet. Change what the reason below asks, then send it for review again.`,
  },
  changes_approved: {
    subject: (app: string) => `Your changes to ${app} are live`,
    heading: 'Your changes are live',
    text: (app: string) =>
      `TipMe accepted your changes to ${app}. They work for everyone now.`,
  },
  changes_rejected: {
    subject: (app: string) => `TipMe didn’t accept your changes to ${app}`,
    heading: 'Changes not accepted',
    text: (app: string) =>
      `TipMe didn’t accept your changes to ${app}. The reviewed version keeps working.`,
  },
  suspended: {
    subject: (app: string) => `TipMe stopped ${app}`,
    heading: 'Your app is stopped',
    text: (app: string) =>
      `TipMe stopped ${app}. It can’t reach any TipMe account until it is restored.`,
  },
  restored: {
    subject: (app: string) => `TipMe restored ${app}`,
    heading: 'Your app works again',
    text: (app: string) =>
      `TipMe restored ${app}. Accounts that were connected when it stopped are connected again.`,
  },
} as const;

/**
 * Public API step 8 (Task 10): staff decided on one of the account's OAuth apps. Plain words, and
 * staff's reason word for word when there is one. Never a secret, a client id or anyone's details.
 */
export const developerAppReview = defineMailType({
  id: 'developer_app_review',
  category: 'account',
  sender: 'notifications',
  preference: null,
  schema: z
    .object({
      appName: z.string().min(1).max(40),
      decision: z.enum([
        'approved',
        'rejected',
        'changes_approved',
        'changes_rejected',
        'suspended',
        'restored',
      ]),
      reason: z.string().min(1).max(500).nullable(),
    })
    .strict(),
  sample: {
    appName: 'Example Books',
    decision: 'rejected',
    reason: 'The privacy policy link doesn’t open.',
  },
  render: (data, ctx) => {
    const words = WORDS[data.decision];
    return letter(
      {
        tone: 'ink',
        subject: words.subject(data.appName),
        heading: words.heading,
        preheader: words.text(data.appName),
        blocks: [
          { kind: 'text', text: words.text(data.appName) },
          ...(data.reason
            ? [
                {
                  kind: 'text' as const,
                  text: `TipMe’s reason: ${data.reason}`,
                },
              ]
            : []),
          {
            kind: 'text',
            text: 'See your app under Developers, Apps. Questions: support@usetipme.xyz.',
          },
        ],
        reason:
          'You get this email when TipMe reviews, stops or restores an app on your account.',
      },
      ctx,
    );
  },
});
