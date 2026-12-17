import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { letter, type Span } from '../layout.js';

const handle = z.string().min(1).max(64);
const plain = (text: string): Span[] => [{ text, bold: false }];
const bold = (text: string): Span[] => [{ text, bold: true }];

/**
 * Staff started a reset of the person's page; nothing happens until they confirm here (design §8.1).
 * The token rides in the fragment, so it never reaches a server log, and is redacted in the stored
 * snapshot.
 */
export const accountResetConfirm = defineMailType({
  id: 'account_reset_confirm',
  category: 'security',
  waiting: true,
  sender: 'security',
  preference: null,
  schema: z
    .object({
      token: z.string().min(16).max(128),
      handle,
      paymentSetup: z.enum(['clear', 'keep']),
    })
    .strict(),
  sample: {
    token: 'sample-token-sample-token-sample-token-0004',
    handle: 'sample_handle',
    paymentSetup: 'clear',
  },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Confirm resetting your TipMe page',
        heading: 'Confirm resetting your page',
        tag: 'safety',
        preheader: 'Nothing changes until you confirm.',
        blocks: [
          {
            kind: 'text',
            text: `Our support team started a reset of your page @${data.handle}, as you asked. Nothing changes until you confirm.`,
          },
          { kind: 'rich', spans: bold('This will clear:') },
          {
            kind: 'bullets',
            items: [
              plain('your name, bio, photo and cover'),
              plain('your links'),
              plain('your page style and designs'),
              plain('your tip amounts and thank-you message'),
              plain(
                'your campaigns, monthly recaps and the supporters who chose to be recognised',
              ),
              ...(data.paymentSetup === 'clear'
                ? [
                    plain(
                      'your bank details and your link to our payment partner',
                    ),
                  ]
                : []),
            ],
          },
          { kind: 'rich', spans: bold('This keeps:') },
          {
            kind: 'bullets',
            items: [
              plain('your sign-in'),
              plain('your email'),
              plain(
                `your username @${data.handle} (you can change it once for free while you set up)`,
              ),
              plain('your Pro'),
              plain('your business roles'),
              plain('all your tips, withdrawals and statements'),
              ...(data.paymentSetup === 'keep'
                ? [
                    plain(
                      'your bank details and payment setup, because money has already been paid through them. You can change your bank details as usual from your settings.',
                    ),
                  ]
                : []),
            ],
          },
          {
            kind: 'alarm',
            title: "This can't be undone.",
            text: "Once you confirm, what's listed above is gone for good.",
          },
          {
            kind: 'button',
            label: 'Review and confirm',
            href: mailLink(
              ctx,
              `/account/reset#r=${data.token}`,
              'account_reset',
              true,
            ),
          },
          {
            kind: 'quiet',
            text: "The link works for 24 hours. If you didn't ask for this, ignore this email and reply to tell us.",
          },
        ],
        reason:
          'You get this email because our support team started a reset of your TipMe page.',
      },
      ctx,
    ),
});

/** Sent once the reset has happened (design §8.2). It does not say the page can't receive tips. */
export const accountResetDone = defineMailType({
  id: 'account_reset_done',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z.object({ handle }).strict(),
  sample: { handle: 'sample_handle' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Your TipMe page was reset',
        heading: 'Your page was reset',
        tag: 'safety',
        preheader: 'It is ready to set up again.',
        blocks: [
          {
            kind: 'text',
            text: `Your page @${data.handle} is ready to set up again. Until you finish, it shows as not set up yet. Your tips, withdrawals and statements are all still there.`,
          },
          {
            kind: 'button',
            label: 'Set up your page',
            href: mailLink(ctx, '/dashboard', 'account_reset_setup'),
          },
          {
            kind: 'alarm',
            title: "Didn't do this?",
            text: 'Reply to this email straight away.',
          },
        ],
        reason:
          'You get this email because your TipMe page was reset by our support team at your request.',
      },
      ctx,
    ),
});
